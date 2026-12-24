import { t, applyStatic, setUI, UI } from "./i18n.js";
import { envelope, speechRegions, packRegions, buildLines, autoParts, plain } from "./split.js";

const $ = (id) => document.getElementById(id);
const PAD = 0.3;
const SR = 16000;
const isPhone = /iPhone|Android.+Mobile/.test(navigator.userAgent);

const S = { file: null, key: "", pcm: null, env: null, lines: [], dur: 0, lang: "en" };
const video = $("video");

// ---------------------------------------------------------------- 画面のことば
function applyUI() {
  applyStatic();
  $("uiLang").textContent = t("switchTo");
  $("status").textContent = t(...lastStatus);
  if (S.lines.length) showLines();
}
$("uiLang").addEventListener("click", () => { setUI(UI === "ja" ? "en" : "ja"); applyUI(); });

// ---------------------------------------------------------------- 1. ファイル
const drop = $("drop");
$("file").addEventListener("change", (e) => e.target.files[0] && openFile(e.target.files[0]));
drop.addEventListener("dragover", (e) => { e.preventDefault(); drop.classList.add("over"); });
drop.addEventListener("dragleave", () => drop.classList.remove("over"));
drop.addEventListener("drop", (e) => {
  e.preventDefault(); drop.classList.remove("over");
  if (e.dataTransfer.files[0]) openFile(e.dataTransfer.files[0]);
});

async function openFile(file) {
  S.file = file;
  S.key = `jibun:${file.name}:${file.size}`;
  video.src = URL.createObjectURL(file);
  video.style.display = "block";
  await new Promise((r) => (video.readyState >= 1 ? r() : video.addEventListener("loadedmetadata", r, { once: true })));
  S.dur = video.duration;
  S.hasVideo = video.videoWidth > 0;
  video.classList.toggle("audio", !S.hasVideo);
  status("stReading");
  $("sec2").hidden = false;
  try {
    S.pcm = await decode16k(file);
  } catch (e) {
    status("stBadFormat");
    return;
  }
  S.env = envelope(S.pcm, SR);
  const saved = JSON.parse(localStorage.getItem(S.key) || "null");
  if (saved && saved.lines && saved.lines.length) {
    S.lines = saved.lines;
    if (saved.lang) setLang(saved.lang);
    status("stResumed");
    showLines();
  } else {
    status("stFirst");
  }
}

async function decode16k(file) {
  const buf = await file.arrayBuffer();
  const ac = new (window.AudioContext || window.webkitAudioContext)();
  const audio = await ac.decodeAudioData(buf);
  ac.close && ac.close();
  const off = new OfflineAudioContext(1, Math.ceil(audio.duration * SR), SR);
  const src = off.createBufferSource();
  src.buffer = audio; src.connect(off.destination); src.start();
  const r = await off.startRendering();
  return r.getChannelData(0);
}

// ---------------------------------------------------------------- 2. 文字にする
const savedModel = localStorage.getItem("jibun:model");
const defModel = savedModel || (isPhone ? "onnx-community/whisper-base_timestamped" : "onnx-community/whisper-small_timestamped");
document.querySelectorAll('input[name="model"]').forEach((r) => {
  r.checked = r.value === defModel;
  r.addEventListener("change", () => localStorage.setItem("jibun:model", r.value));
});

const langOf = () => document.querySelector('input[name="lang"]:checked').value;
function setLang(v) {
  document.querySelectorAll('input[name="lang"]').forEach((r) => (r.checked = r.value === v));
  S.lang = v;
}
setLang(localStorage.getItem("jibun:lang") || "en");
document.querySelectorAll('input[name="lang"]').forEach((r) =>
  r.addEventListener("change", () => { S.lang = r.value; localStorage.setItem("jibun:lang", r.value); }));

let worker = null;
$("run").addEventListener("click", () => {
  if (!S.pcm) return;
  const model = document.querySelector('input[name="model"]:checked').value;
  const lang = langOf();
  const packs = packRegions(speechRegions(S.env)).map((p) => ({
    start: p.start,
    pcm: S.pcm.slice(Math.floor(p.start * SR), Math.min(S.pcm.length, Math.ceil(p.end * SR))),
  }));
  if (!packs.length) { status("stNoVoice"); return; }
  worker = worker || new Worker("worker.js", { type: "module" });
  $("run").disabled = true;
  $("bar").style.display = "block";
  setBar(0);
  status("stPrep");
  worker.onmessage = (e) => {
    const m = e.data;
    if (m.type === "download") {
      setBar(m.loaded / m.total * 0.5);
      status("stDl", Math.round(m.loaded / 1e6), Math.round(m.total / 1e6));
    } else if (m.type === "progress") {
      setBar(0.5 + 0.5 * m.done / m.total);
      status("stRec", m.done, m.total);
    } else if (m.type === "done") {
      S.lines = buildLines(m.words, S.env, lang);
      S.lang = lang;
      save(); showLines();
      $("run").disabled = false; setBar(1);
      status("stDone", S.lines.length);
    } else if (m.type === "error") {
      $("run").disabled = false;
      status("stErr", m.message);
    }
  };
  worker.postMessage({ model, packs, lang }, packs.map((p) => p.pcm.buffer));
});

let lastStatus = ["stFirst"];
function status(...a) { lastStatus = a; $("status").textContent = t(...a); }
function setBar(f) { $("bar").firstElementChild.style.width = `${Math.round(f * 100)}%`; }
function save() {
  try { localStorage.setItem(S.key, JSON.stringify({ lines: S.lines, lang: S.lang })); }
  catch { status("stSaveFail"); }
}

// ---------------------------------------------------------------- 3. セリフ一覧
const fmt = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}`;

function showLines() {
  $("sec3").hidden = false;
  const ul = $("lines");
  ul.innerHTML = "";
  S.lines.forEach((l, i) => {
    const li = document.createElement("li");
    li.className = l.mine ? "mine" : "";
    li.innerHTML = `<span class="tm">${fmt(l.start)}</span><span class="who">${t("me")}</span>
      <span class="t"></span><img class="pic${l.pic ? " has" : ""}" alt="">
      <span class="acts">
        <button data-a="play" title="${t("play")}">▶</button>
        <button data-a="edit" title="${t("edit")}">✎</button>
        ${i ? `<button data-a="merge" title="${t("merge")}">⤒</button>` : ""}
        <button data-a="pic" class="only-mine" title="${t("pic")}">🖼</button>
      </span>`;
    li.querySelector(".t").textContent = l.text.replace(/\s*\/\s*/g, " ／ ");
    if (l.pic) li.querySelector(".pic").src = l.pic;
    li.addEventListener("click", (e) => {
      const a = e.target.closest("button")?.dataset.a;
      if (!a) { l.mine = !l.mine; save(); showLines(); return; }
      e.stopPropagation();
      if (a === "play") { const [s, en] = ranges()[i]; playRange(s, en, { cancel: false }); }
      if (a === "edit") editLine(i);
      if (a === "merge") mergeUp(i);
      if (a === "pic") { if (!l.mine) { l.mine = true; save(); showLines(); } pickPic(i); }
    });
    ul.appendChild(li);
  });
  $("sec4").hidden = !S.lines.some((l) => l.mine);
}

function editLine(i) {
  const l = S.lines[i];
  const tx = prompt(t("editPrompt"), l.text);
  if (tx == null || !tx.trim()) return;
  const flat = plain(tx.trim(), S.lang);
  if (S.lang === "ja") {
    if (!l.words || flat !== plain(l.text, "ja")) l.words = null; // 文字を変えたら自動の分け方は使わない
  } else {
    const toks = flat.split(/\s+/);
    if (l.words && l.words.length === toks.length) toks.forEach((w, k) => (l.words[k].w = w));
    else l.words = null; // 単語の数が変わったら、自動で前半/後半に分けない
  }
  l.text = tx.trim(); delete l.parts;
  save(); showLines();
}

function mergeUp(i) {
  const a = S.lines[i - 1], b = S.lines[i];
  a.end = b.end; a.text = S.lang === "ja" ? a.text + b.text : `${a.text} ${b.text}`;
  a.words = a.words && b.words ? a.words.concat(b.words) : null;
  a.mine = a.mine || b.mine; a.pic = a.pic || b.pic;
  S.lines.splice(i, 1);
  save(); showLines();
}

let picFor = -1;
function pickPic(i) { picFor = i; $("picFile").value = ""; $("picFile").click(); }
$("picFile").addEventListener("change", async (e) => {
  const f = e.target.files[0]; if (!f || picFor < 0) return;
  const img = await createImageBitmap(f);
  const k = Math.min(1, 900 / Math.max(img.width, img.height));
  const c = document.createElement("canvas");
  c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
  S.lines[picFor].pic = c.toDataURL("image/jpeg", 0.8);
  save(); showLines();
});

/** 各セリフの音の範囲。前後に余白を足すが、隣のセリフには食い込まない */
function ranges() {
  const L = S.lines;
  return L.map((l, i) => {
    let s = Math.max(0, l.start - PAD), e = l.end + PAD;
    if (i) s = Math.max(s, (L[i - 1].end + l.start) / 2);
    e = i + 1 < L.length ? Math.min(e, (l.end + L[i + 1].start) / 2) : Math.min(e, S.dur);
    return [s, e];
  });
}

// ---------------------------------------------------------------- 再生
function seek(t) {
  return new Promise((r) => {
    if (Math.abs(video.currentTime - t) < 0.01) return r();
    video.addEventListener("seeked", r, { once: true });
    video.currentTime = t;
  });
}
async function playRange(s, e, tok) {
  video.pause(); video.muted = false;
  await seek(s);
  if (tok.cancel) return false;
  await video.play().catch(() => {});
  return new Promise((res) => {
    const tick = () => {
      if (tok.cancel) { video.pause(); return res(false); }
      if (video.currentTime >= e || video.ended) { video.pause(); return res(true); }
      requestAnimationFrame(tick);
    };
    tick();
  });
}
function waitFor(sec, tok, onTick) {
  return new Promise((res) => {
    const t0 = performance.now();
    const tick = () => {
      if (tok.cancel) return res(false);
      const f = (performance.now() - t0) / 1000 / sec;
      onTick(Math.min(1, f));
      if (f >= 1) return res(true);
      requestAnimationFrame(tick);
    };
    tick();
  });
}
const waitTime = (d) => d * 1.4 + 1.5;

// ---------------------------------------------------------------- 4. 練習
const stage = $("stage");
const home = video.parentNode, homeNext = video.nextSibling;
let tok = { cancel: true };
let steps = [], cur = 0, mode = "";

function buildSteps() {
  const rg = ranges(), out = [];
  const mine = S.lines.map((l, i) => (l.mine ? i : -1)).filter((i) => i >= 0);
  mine.forEach((i, k) => {
    const n = k + 1, l = S.lines[i], [s, e] = rg[i];
    if (i > 0) out.push({ n, kind: "cue", s: rg[i - 1][0], e: rg[i - 1][1], text: plain(S.lines[i - 1].text, S.lang), pic: l.pic });
    const parts = autoParts(l, S.env, S.lang);
    parts.forEach((p, j) => {
      const ps = j === 0 ? s : p.start, pe = j === parts.length - 1 ? e : p.end;
      out.push({ n, kind: "model", s: ps, e: pe, text: p.text, pic: l.pic });
      out.push({ n, kind: "you", d: waitTime(pe - ps), text: p.text, pic: l.pic });
    });
    const whole = plain(l.text, S.lang);
    out.push({ n, kind: "model", s, e, text: whole, pic: l.pic });
    out.push({ n, kind: "you", d: waitTime(e - s), text: whole, pic: l.pic });
  });
  return { out, total: mine.length };
}

function paint(kind, n, total, text, pic) {
  stage.className = kind + (!pic && !S.hasVideo ? " big" : "");
  $("sTag").textContent = t(kind);
  $("sNum").textContent = n;
  $("sCount").textContent = total ? `${n} / ${total}` : "";
  $("sSay").textContent = text || "";
  const view = $("sView");
  let img = view.querySelector("img");
  if (!img) { img = new Image(); img.alt = ""; view.appendChild(img); }
  if (S.hasVideo && video.parentNode !== view) view.insertBefore(video, img);
  img.style.display = pic ? "" : "none";
  if (pic && img.src !== pic) img.src = pic;
  video.style.display = !pic && S.hasVideo ? "block" : "none";
}

function openStage(m) {
  mode = m;
  stage.dataset.mode = m;   // 通しのときは待ち時間のバーを出さない
  video.controls = false;
  stage.style.display = "flex";
  document.body.style.overflow = "hidden";
}
function closeStage() {
  tok.cancel = true; video.pause(); video.muted = false;
  stage.style.display = "none";
  document.body.style.overflow = "";
  video.controls = true;
  video.style.display = "block";
  home.insertBefore(video, homeNext);
}

async function runPractice(from) {
  tok.cancel = true; tok = { cancel: false }; const my = tok;
  const { out, total } = buildSteps();
  steps = out;
  for (cur = from; cur < steps.length; cur++) {
    const st = steps[cur];
    paint(st.kind, st.n, total, st.text, st.pic);
    $("sWait").style.width = "100%";
    const ok = st.kind === "you"
      ? await waitFor(st.d, my, (f) => ($("sWait").style.width = `${(1 - f) * 100}%`))
      : await playRange(st.s, st.e, my);
    if (!ok) return;
  }
  if (!my.cancel) { stage.className = "you big"; $("sTag").textContent = t("done"); $("sSay").textContent = "🎉"; }
}

async function runMuted(fromTime) {
  tok.cancel = true; tok = { cancel: false }; const my = tok;
  const rg = ranges();
  const mineIdx = S.lines.map((l, i) => (l.mine ? i : -1)).filter((i) => i >= 0);
  paint("cue", "", 0, "", null);
  await seek(fromTime); await video.play().catch(() => {});
  const tick = () => {
    if (my.cancel) { video.pause(); video.muted = false; return; }
    const t = video.currentTime;
    const i = rg.findIndex(([s, e]) => t >= s && t < e);
    const k = i >= 0 ? mineIdx.indexOf(i) : -1;
    if (k >= 0) {
      video.muted = true;
      paint("you", k + 1, mineIdx.length, plain(S.lines[i].text, S.lang), S.lines[i].pic);
    } else {
      video.muted = false;
      paint("cue", "", 0, i >= 0 ? plain(S.lines[i].text, S.lang) : "", null);
      $("sNum").textContent = "";
    }
    if (video.ended) { stage.className = "you big"; $("sTag").textContent = t("done"); $("sSay").textContent = "🎉"; return; }
    requestAnimationFrame(tick);
  };
  tick();
}

// 練習中も、自分のセリフのところで動画が無音のまま進むように(絵があるときは video を隠す)
$("goPractice").addEventListener("click", () => { openStage("practice"); runPractice(0); });
$("goMuted").addEventListener("click", () => { openStage("muted"); runMuted(0); });
$("cClose").addEventListener("click", closeStage);

function groupStart(n) { return steps.findIndex((s) => s.n === n); }
$("cAgain").addEventListener("click", () => {
  if (mode === "practice") runPractice(Math.max(0, groupStart(steps[cur]?.n ?? 1)));
  else runMuted(0);
});
$("cNext").addEventListener("click", () => {
  if (mode === "practice") {
    const n = (steps[cur]?.n ?? 0) + 1, j = groupStart(n);
    if (j >= 0) runPractice(j);
  } else {
    const t = video.currentTime, nx = ranges().find(([s]) => s > t + 0.05);
    if (nx) runMuted(nx[0]);
  }
});
$("cPrev").addEventListener("click", () => {
  if (mode === "practice") {
    const n = Math.max(1, (steps[cur]?.n ?? 1) - 1);
    runPractice(Math.max(0, groupStart(n)));
  } else {
    const t = video.currentTime, pv = ranges().filter(([s]) => s < t - 1).pop();
    runMuted(pv ? pv[0] : 0);
  }
});
document.addEventListener("keydown", (e) => {
  if (stage.style.display !== "flex") return;
  if (e.key === "Escape") closeStage();
  if (e.key === "ArrowRight") $("cNext").click();
  if (e.key === "ArrowLeft") $("cPrev").click();
});

applyUI();
