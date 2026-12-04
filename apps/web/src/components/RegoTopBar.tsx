import React, { useEffect, useState } from "react";

const API = "http://localhost:8082/api";

export function RegoTopBar() {
  const [theme, setTheme] = useState<"dark" | "light">(() =>
    (localStorage.getItem("rego-theme") as "dark" | "light") || "dark"
  );
  const [profile, setProfile] = useState<any>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);

  // HF Search & Model Manager state
  const [query, setQuery] = useState("Qwen2.5-3B");
  const [repos, setRepos] = useState<any[]>([]);
  const [selectedRepo, setSelectedRepo] = useState<string | null>(null);
  const [repoFiles, setRepoFiles] = useState<any[]>([]);
  const [localModels, setLocalModels] = useState<any[]>([]);
  const [downloads, setDownloads] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark");
    localStorage.setItem("rego-theme", theme);
  }, [theme]);

  useEffect(() => {
    const fetchProfile = () =>
      fetch(`${API}/system/profile`)
        .then((r) => r.json())
        .then(setProfile)
        .catch(() => {});
    fetchProfile();
    const id = setInterval(fetchProfile, 5000);
    return () => clearInterval(id);
  }, []);

  const refreshLocal = () => {
    fetch(`${API}/models`).then((r) => r.json()).then(setLocalModels).catch(() => {});
    fetch(`${API}/models/downloads`).then((r) => r.json()).then(setDownloads).catch(() => {});
  };

  useEffect(() => {
    if (!drawerOpen) return;
    refreshLocal();
    const id = setInterval(refreshLocal, 2000);
    return () => clearInterval(id);
  }, [drawerOpen]);

  const searchHF = async () => {
    setLoading(true);
    setSelectedRepo(null);
    setRepoFiles([]);
    try {
      const r = await fetch(`${API}/hf/search?q=${encodeURIComponent(query)}`);
      setRepos(await r.json());
    } finally {
      setLoading(false);
    }
  };

  const inspectRepo = async (repoId: string) => {
    setSelectedRepo(repoId);
    setLoading(true);
    try {
      const r = await fetch(`${API}/hf/files?repo=${encodeURIComponent(repoId)}`);
      const data = await r.json();
      setRepoFiles(data.files || []);
    } finally {
      setLoading(false);
    }
  };

  const downloadFile = async (repo: string, file: string) => {
    await fetch(`${API}/models/download`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ repo, file }),
    });
    refreshLocal();
  };

  const modelAction = async (action: "load" | "unload", model: string) => {
    await fetch(`${API}/models/${action}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model }),
    });
  };

  const gpu = profile?.gpus?.[0];
  const fitColors: Record<string, string> = {
    green: "bg-emerald-600/20 text-emerald-400 border-emerald-500/40",
    blue: "bg-blue-600/20 text-blue-400 border-blue-500/40",
    yellow: "bg-amber-600/20 text-amber-400 border-amber-500/40",
    red: "bg-red-600/20 text-red-400 border-red-500/40",
  };

  return (
    <>
      <div className="sticky top-0 z-50 flex h-11 w-full items-center justify-between border-b border-zinc-200 dark:border-zinc-800 bg-white/90 dark:bg-zinc-950/90 px-4 text-xs backdrop-blur">
        <div className="flex items-center gap-3">
          <span className="font-bold tracking-wider text-zinc-900 dark:text-white">REGO</span>
          <button
            onClick={() => setDrawerOpen(true)}
            className="rounded-md border border-zinc-300 dark:border-zinc-700 bg-zinc-100 dark:bg-zinc-900 px-2.5 py-1 font-medium text-zinc-800 dark:text-zinc-200 hover:bg-zinc-200 dark:hover:bg-zinc-800"
          >
            Models & HF Store
          </button>
        </div>

        <div className="flex items-center gap-3">
          {gpu ? (
            <div className="hidden sm:flex items-center gap-2 rounded-full border border-zinc-300 dark:border-zinc-800 bg-zinc-100 dark:bg-zinc-900 px-3 py-1 text-zinc-700 dark:text-zinc-300">
              <span className="h-2 w-2 rounded-full bg-emerald-500" />
              <span>{gpu.name}</span>
              <span className="text-zinc-500">|</span>
              <span>
                {(gpu.usedMiB / 1024).toFixed(1)} / {(gpu.totalMiB / 1024).toFixed(1)} GB VRAM
              </span>
            </div>
          ) : (
            <span className="text-zinc-500">Scanning GPU...</span>
          )}

          <button
            onClick={() => setTheme((t) => (t === "dark" ? "light" : "dark"))}
            className="rounded-full border border-zinc-300 dark:border-zinc-700 bg-zinc-100 dark:bg-zinc-900 px-3 py-1 font-medium text-zinc-800 dark:text-zinc-200 hover:bg-zinc-200 dark:hover:bg-zinc-800"
          >
            {theme === "dark" ? "☀ Light" : "🌙 Dark"}
          </button>
        </div>
      </div>

      {drawerOpen && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-sm">
          <div className="flex h-full w-full max-w-xl flex-col bg-white dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100 border-l border-zinc-200 dark:border-zinc-800 p-4 overflow-y-auto">
            <div className="flex items-center justify-between border-b border-zinc-200 dark:border-zinc-800 pb-3">
              <h2 className="text-sm font-semibold">Rego Model Manager (Hugging Face)</h2>
              <button onClick={() => setDrawerOpen(false)} className="text-zinc-400 hover:text-white">✕</button>
            </div>

            {profile?.recommendation && (
              <div className="mt-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 p-3 text-xs">
                <div className="font-semibold">Hardware Tier: {profile.recommendation.tier}</div>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  {profile.recommendation.suggestedModels.map((m: string) => (
                    <button
                      key={m}
                      onClick={() => inspectRepo(m)}
                      className="rounded bg-zinc-200 dark:bg-zinc-800 px-2 py-0.5 hover:bg-zinc-300 dark:hover:bg-zinc-700"
                    >
                      {m}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="mt-4 flex gap-2">
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && searchHF()}
                placeholder="Search Hugging Face GGUF models..."
                className="flex-1 rounded-md border border-zinc-300 dark:border-zinc-700 bg-transparent px-3 py-1.5 text-xs"
              />
              <button
                onClick={searchHF}
                className="rounded-md bg-zinc-900 dark:bg-white px-3 py-1.5 text-xs font-medium text-white dark:text-black"
              >
                Search
              </button>
            </div>

            {loading && <div className="mt-3 text-xs text-zinc-400">Loading...</div>}

            {selectedRepo && repoFiles.length > 0 && (
              <div className="mt-4 space-y-2">
                <div className="text-xs font-semibold">{selectedRepo}</div>
                {repoFiles.map((f) => (
                  <div key={f.file} className="flex items-center justify-between rounded border border-zinc-200 dark:border-zinc-800 p-2 text-xs">
                    <div>
                      <div className="font-medium">{f.file}</div>
                      <div className="mt-1 flex items-center gap-2">
                        <span className="text-zinc-400">{f.sizeGB} GB</span>
                        <span className={`rounded border px-1.5 py-0.5 text-[10px] ${fitColors[f.fit.status] || ""}`}>
                          {f.fit.label}
                        </span>
                      </div>
                    </div>
                    <button
                      onClick={() => downloadFile(selectedRepo, f.file)}
                      className="rounded bg-emerald-600 px-2.5 py-1 text-white hover:bg-emerald-500"
                    >
                      Download
                    </button>
                  </div>
                ))}
              </div>
            )}

            {!selectedRepo && repos.length > 0 && (
              <div className="mt-4 space-y-1.5">
                {repos.map((r) => (
                  <button
                    key={r.id}
                    onClick={() => inspectRepo(r.id)}
                    className="flex w-full items-center justify-between rounded border border-zinc-200 dark:border-zinc-800 p-2 text-left text-xs hover:bg-zinc-100 dark:hover:bg-zinc-900"
                  >
                    <span className="font-medium">{r.id}</span>
                    <span className="text-zinc-400">↓ {r.downloads}</span>
                  </button>
                ))}
              </div>
            )}

            {downloads.length > 0 && (
              <div className="mt-5 border-t border-zinc-200 dark:border-zinc-800 pt-3">
                <div className="text-xs font-semibold mb-2">Downloads</div>
                {downloads.map((d) => (
                  <div key={d.id} className="mb-2 text-xs">
                    <div className="flex justify-between">
                      <span>{d.file}</span>
                      <span>{d.status === "completed" ? "Done" : `${d.progress}%`}</span>
                    </div>
                    <div className="mt-1 h-1.5 w-full rounded bg-zinc-800">
                      <div className="h-1.5 rounded bg-emerald-500" style={{ width: `${d.progress}%` }} />
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="mt-5 border-t border-zinc-200 dark:border-zinc-800 pt-3">
              <div className="text-xs font-semibold mb-2">Local Models (/models)</div>
              {localModels.length === 0 ? (
                <div className="text-xs text-zinc-500">No GGUF models downloaded yet.</div>
              ) : (
                localModels.map((m) => (
                  <div key={m.id} className="mb-2 flex items-center justify-between rounded border border-zinc-200 dark:border-zinc-800 p-2 text-xs">
                    <span>{m.id} ({m.sizeGB} GB)</span>
                    <div className="flex gap-1.5">
                      <button onClick={() => modelAction("load", m.id)} className="rounded bg-blue-600 px-2 py-0.5 text-white">Load</button>
                      <button onClick={() => modelAction("unload", m.id)} className="rounded bg-zinc-700 px-2 py-0.5 text-white">Unload</button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
