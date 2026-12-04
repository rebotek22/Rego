---
name: rego-media
description: Generate local images and videos using Rego's headless ComfyUI service (rego-media).
---

# Rego Media Generation Skill

When the user asks to generate an image or video locally:
1. Send a POST request to `http://rego-media:8188/prompt` with the ComfyUI workflow JSON and the user's positive/negative prompt.
2. Poll `http://rego-media:8188/history/<prompt_id>` until generation completes.
3. Return the generated media filename and display it inline from `/comfyui/output/<filename>`.
