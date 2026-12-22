// 音声認識（この端末の中だけで動く。音声はどこにも送らない）
import { pipeline, env } from "https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1";

env.allowLocalModels = false;
let asr = null, loaded = null;

self.onmessage = async (e) => {
  const { model, packs, lang } = e.data;
  try {
    if (!asr || loaded !== model) {
      const files = {};
      // WebGPU と q8 の組み合わせは文字がでたらめになるので、WASM だけを使う
      asr = await pipeline("automatic-speech-recognition", model, {
        dtype: "q8",
        device: "wasm",
        progress_callback: (p) => {
          if (p.status === "progress" && p.total) {
            files[p.file] = [p.loaded, p.total];
            let a = 0, b = 0;
            for (const [x, y] of Object.values(files)) { a += x; b += y; }
            self.postMessage({ type: "download", loaded: a, total: b });
          }
        },
      });
      loaded = model;
    }
    const words = [];
    for (let i = 0; i < packs.length; i++) {
      const p = packs[i];
      const r = await asr(p.pcm, { return_timestamps: "word", language: lang || "en", task: "transcribe" });
      for (const c of r.chunks || []) {
        const t = c.text.trim();
        if (!t) continue;
        const s = c.timestamp[0], en = c.timestamp[1] ?? s + 0.2;
        words.push({ w: t, start: +(p.start + s).toFixed(2), end: +(p.start + en).toFixed(2) });
      }
      self.postMessage({ type: "progress", done: i + 1, total: packs.length });
    }
    self.postMessage({ type: "done", words });
  } catch (err) {
    self.postMessage({ type: "error", message: String(err && err.message || err) });
  }
};
