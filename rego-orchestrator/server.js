import express from "express";
import cors from "cors";
import os from "os";
import fs from "fs";
import path from "path";
import { execSync } from "child_process";
import { Readable } from "stream";
import { finished } from "stream/promises";

const app = express();
app.use(cors());
app.use(express.json());

const MODELS_DIR = process.env.MODELS_DIR || "/models";
const LLM_URL = process.env.LLM_URL || "http://rego-llm:8080";
const HF_TOKEN = process.env.HF_TOKEN || "";

const downloads = new Map();

function getGpus() {
  try {
    const out = execSync(
      "nvidia-smi --query-gpu=index,name,memory.total,memory.free,memory.used --format=csv,noheader,nounits",
      { encoding: "utf8" }
    ).trim();
    if (!out) return [];
    return out.split("\n").map((line) => {
      const [index, name, totalMiB, freeMiB, usedMiB] = line.split(",").map((s) => s.trim());
      return { index: Number(index), name, totalMiB: Number(totalMiB), freeMiB: Number(freeMiB), usedMiB: Number(usedMiB) };
    });
  } catch {
    return [];
  }
}

function getDiskFreeGB(dir) {
  try {
    const stat = fs.statfsSync(dir);
    return Number(((stat.bavail * stat.bsize) / 1024 ** 3).toFixed(2));
  } catch {
    return null;
  }
}

function calcFit(fileSizeBytes, gpus) {
  const requiredMiB = Math.ceil(fileSizeBytes / 1024 ** 2) + 750;
  const freeRamMiB = Math.floor(os.freemem() / 1024 ** 2);
  const singleFitGpu = gpus.find((g) => g.freeMiB >= requiredMiB);
  const totalFreeVramMiB = gpus.reduce((sum, g) => sum + g.freeMiB, 0);

  if (singleFitGpu) return { status: "green", label: "Optimal Fit", recommendedGpu: singleFitGpu.index, requiredMiB };
  if (gpus.length > 1 && totalFreeVramMiB >= requiredMiB) return { status: "blue", label: "Multi-GPU Split", requiredMiB };
  if (totalFreeVramMiB + freeRamMiB >= requiredMiB) return { status: "yellow", label: "GPU + RAM Offload", requiredMiB };
  return { status: "red", label: "Too Large", requiredMiB };
}

function getRecommendations(gpus) {
  const maxSingleGB = gpus.length ? Math.max(...gpus.map((g) => g.totalMiB)) / 1024 : 0;
  const totalVramGB = gpus.reduce((sum, g) => sum + g.totalMiB, 0) / 1024;
  if (maxSingleGB >= 24) return { tier: "Workstation (24GB+)", suggestedModels: ["Qwen/Qwen2.5-32B-Instruct-GGUF"], multiGpuCapable: gpus.length > 1, totalVramGB: Number(totalVramGB.toFixed(1)) };
  if (maxSingleGB >= 8) return { tier: "Mid-Range (8GB-16GB)", suggestedModels: ["Qwen/Qwen2.5-7B-Instruct-GGUF", "bartowski/Meta-Llama-3.1-8B-Instruct-GGUF"], multiGpuCapable: gpus.length > 1, totalVramGB: Number(totalVramGB.toFixed(1)) };
  return { tier: "Compact GPU (<=4GB)", suggestedModels: ["Qwen/Qwen2.5-3B-Instruct-GGUF", "bartowski/Llama-3.2-3B-Instruct-GGUF", "bartowski/gemma-2-2b-it-GGUF"], multiGpuCapable: gpus.length > 1, totalVramGB: Number(totalVramGB.toFixed(1)) };
}

app.get("/api/system/profile", (req, res) => {
  const gpus = getGpus();
  res.json({
    gpus,
    cpuCores: os.cpus().length,
    ram: { totalGB: Number((os.totalmem() / 1024 ** 3).toFixed(2)), freeGB: Number((os.freemem() / 1024 ** 3).toFixed(2)) },
    disk: { modelsDir: MODELS_DIR, freeGB: getDiskFreeGB(MODELS_DIR) },
    recommendation: getRecommendations(gpus),
  });
});

app.get("/api/hf/search", async (req, res) => {
  try {
    const q = encodeURIComponent(req.query.q || "Qwen2.5-3B");
    const r = await fetch(`https://huggingface.co/api/models?search=${q}&filter=gguf&sort=downloads&direction=-1&limit=12`);
    const data = await r.json();
    res.json(data.map((m) => ({ id: m.id, downloads: m.downloads, likes: m.likes })));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get("/api/hf/files", async (req, res) => {
  try {
    const repo = req.query.repo;
    if (!repo) return res.status(400).json({ error: "repo query param required" });
    const gpus = getGpus();
    const r = await fetch(`https://huggingface.co/api/models/${repo}/tree/main`);
    const files = await r.json();
    const ggufs = (Array.isArray(files) ? files : [])
      .filter((f) => f.path?.endsWith(".gguf"))
      .map((f) => ({
        file: f.path,
        sizeBytes: f.size,
        sizeGB: Number((f.size / 1024 ** 3).toFixed(2)),
        fit: calcFit(f.size, gpus),
      }));
    res.json({ repo, files: ggufs });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/models/download", async (req, res) => {
  const { repo, file } = req.body;
  if (!repo || !file) return res.status(400).json({ error: "repo and file required" });

  const id = `${repo}/${file}`;
  const destPath = path.join(MODELS_DIR, path.basename(file));
  const url = `https://huggingface.co/${repo}/resolve/main/${file}`;
  const headers = HF_TOKEN ? { Authorization: `Bearer ${HF_TOKEN}` } : {};

  downloads.set(id, { id, file: path.basename(file), status: "downloading", downloadedBytes: 0, totalBytes: 0, progress: 0 });
  res.json({ started: true, id, destPath });

  try {
    const response = await fetch(url, { headers });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const totalBytes = Number(response.headers.get("content-length") || 0);
    let downloadedBytes = 0;

    const fileStream = fs.createWriteStream(destPath);
    const reader = Readable.fromWeb(response.body);
    reader.on("data", (chunk) => {
      downloadedBytes += chunk.length;
      const progress = totalBytes ? Number(((downloadedBytes / totalBytes) * 100).toFixed(1)) : 0;
      downloads.set(id, { id, file: path.basename(file), status: "downloading", downloadedBytes, totalBytes, progress });
    });

    await finished(reader.pipe(fileStream));
    downloads.set(id, { id, file: path.basename(file), status: "completed", downloadedBytes, totalBytes, progress: 100 });
  } catch (err) {
    downloads.set(id, { id, file: path.basename(file), status: "error", error: err.message });
  }
});

app.get("/api/models/downloads", (req, res) => {
  res.json(Array.from(downloads.values()));
});

app.get("/api/models", (req, res) => {
  try {
    const files = fs.readdirSync(MODELS_DIR).filter((f) => f.endsWith(".gguf"));
    res.json(files.map((f) => ({
      id: f,
      sizeGB: Number((fs.statSync(path.join(MODELS_DIR, f)).size / 1024 ** 3).toFixed(2)),
    })));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/models/load", async (req, res) => {
  try {
    const { model } = req.body;
    const r = await fetch(`${LLM_URL}/models/load`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model }),
    });
    res.status(r.status).json(await r.json());
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/models/unload", async (req, res) => {
  try {
    const { model } = req.body;
    const r = await fetch(`${LLM_URL}/models/unload`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model }),
    });
    res.status(r.status).json(await r.json());
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.listen(8082, () => console.log("Rego Orchestrator running on port 8082"));

// Day 5: Single-GPU VRAM Auto-Swapper (unloads active LLMs before ComfyUI renders)
app.post("/api/media/prepare", async (req, res) => {
  const gpus = getGpus();
  if (gpus.length <= 1) {
    try {
      const files = fs.readdirSync(MODELS_DIR).filter((f) => f.endsWith(".gguf"));
      for (const model of files) {
        await fetch(`${LLM_URL}/models/unload`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ model }),
        }).catch(() => {});
      }
      return res.json({ swapped: true, message: "Unloaded LLMs to free VRAM for ComfyUI." });
    } catch (err) {
      return res.status(500).json({ error: err.message });
    }
  }
  res.json({ swapped: false, message: "Multi-GPU detected; no swap needed." });
});
