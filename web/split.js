// セリフの区切り・長いセリフの分け方（ブラウザでも Node でも動く）
export const HOP = 0.02;          // 音の大きさを測る間隔(秒)
export const LINE_GAP = 0.45;     // これ以上の無音でセリフを区切る(秒)
export const SPLIT_MIN_WORDS = 6; // これ以上の長さのセリフは前半/後半に分ける
export const SPLIT_MAX_QUIET = 0.35;

// この言葉で前半を終わらせない(後ろにつながる言葉)
const NO_END = new Set(("a an the my our your his her their its this these those some any to of for with from at in on by " +
  "than as and but or so if because that which who when where i we you he she they it can could will " +
  "would should must do does did is are was were am be been have has had not very really more most " +
  "all every each different same many lot").split(" "));
// この言葉の前は切りやすい(まとまりの始まり)
const GOOD_START = new Set(("but and so because that which who when where if than to with for in on at onto into inside " +
  "from by of i we you they he she it").split(" "));

const PRONOUN = new Set("i we you they he she it".split(" "));

const bare = (w) => w.toLowerCase().replace(/[^a-z0-9']/g, "");

/** PCM(Float32, mono) → HOP 秒ごとの音の大きさ(RMS) */
export function envelope(pcm, sr) {
  const n = Math.round(sr * HOP), out = new Float32Array(Math.ceil(pcm.length / n));
  for (let i = 0, k = 0; i < pcm.length; i += n, k++) {
    let s = 0, m = Math.min(n, pcm.length - i);
    for (let j = 0; j < m; j++) s += pcm[i + j] * pcm[i + j];
    out[k] = Math.sqrt(s / m);
  }
  return out;
}

function quantile(arr, q) {
  const a = Array.from(arr).sort((x, y) => x - y);
  return a[Math.min(a.length - 1, Math.floor(q * a.length))] || 0;
}

/** 声のある区間 [{start,end}] */
export function speechRegions(env) {
  const loud = quantile(env, 0.95) || 1e-6;
  const th = loud * 0.08;
  const minGap = Math.round(LINE_GAP / HOP);
  const regs = [];
  let cur = null, quiet = 0;
  for (let i = 0; i < env.length; i++) {
    if (env[i] > th) {
      if (!cur) cur = { s: i, e: i };
      cur.e = i; quiet = 0;
    } else if (cur && ++quiet >= minGap) {
      regs.push(cur); cur = null; quiet = 0;
    }
  }
  if (cur) regs.push(cur);
  return regs.map((r) => ({ start: r.s * HOP, end: (r.e + 1) * HOP }));
}

/**
 * 音声認識の単語 [{w,start,end}] を、声のある区間ごとのセリフにまとめる。
 * 単語の時刻にはすき間がないことが多いので、区切りは実際の無音で決める。
 */
export const joinWords = (ws, lang) => ws.map((w) => w.w).join(lang === "ja" ? "" : " ");

export function buildLines(words, env, lang = "en") {
  const regs = speechRegions(env);
  const lines = regs.map((r) => ({ start: r.start, end: r.end, words: [] }));
  for (const w of words) {
    const mid = (w.start + w.end) / 2;
    let best = -1, bd = Infinity;
    regs.forEach((r, i) => {
      const d = mid < r.start ? r.start - mid : mid > r.end ? mid - r.end : 0;
      if (d < bd) { bd = d; best = i; }
    });
    if (best >= 0 && bd < 1.0) lines[best].words.push(w);
  }
  const out = [];
  for (const l of lines.filter((x) => x.words.length)) {
    const prev = out[out.length - 1];
    // カンマで終わって間が短い行は、同じ人のセリフの続きとしてつなげる
    if (prev && /[,、]$/.test(prev.words[prev.words.length - 1].w) && l.start - prev.end < 1.0) {
      prev.end = l.end; prev.words = prev.words.concat(l.words);
    } else out.push({ ...l });
  }
  return out.map((l) => ({ start: +l.start.toFixed(2), end: +l.end.toFixed(2),
                           text: joinWords(l.words, lang), words: l.words, mine: false }));
}

/** 長いセリフを、声がいちばん小さくなる言葉の切れ目で2つに分ける。分けないときは [] */
export function autoParts(line, env, lang = "en") {
  if (line.parts) return line.parts;
  const manual = manualParts(line, env, lang);
  if (manual) return manual;
  if (lang === "ja") return autoPartsJa(line, env);
  const ws = line.words || [];
  if (ws.length < SPLIT_MIN_WORDS) return [];
  const i0 = Math.floor(line.start / HOP), i1 = Math.min(env.length, Math.ceil(line.end / HOP));
  let peak = 1e-9;
  for (let i = i0; i < i1; i++) peak = Math.max(peak, env[i]);
  let best = null;
  for (let k = 2; k < ws.length - 1; k++) {
    const b = (ws[k - 1].end + ws[k].start) / 2;
    const a0 = Math.max(i0, Math.floor((b - 0.12) / HOP)), a1 = Math.min(i1, Math.ceil((b + 0.12) / HOP));
    if (a0 >= a1) continue;
    let j = a0;
    for (let q = a0; q < a1; q++) if (env[q] < env[j]) j = q;
    const quiet = env[j] / peak;
    const punct = /[,.!?;:]$/.test(ws[k - 1].w);
    const glue = NO_END.has(bare(ws[k - 1].w));
    const opener = GOOD_START.has(bare(ws[k].w));
    const pron = PRONOUN.has(bare(ws[k].w));
    const minPart = ws.length >= 7 ? 3 : 2;  // 2語だけの後半(it would)は練習しにくい
    if (k < minPart || ws.length - k < minPart) continue;
    const score = quiet * 3 + Math.abs(k - ws.length / 2) / ws.length
      - (punct ? 1.0 : 0) - (opener ? (pron ? 0.3 : 0.6) : 0) + (glue ? 2 : 0);
    if (!best || score < best.score) best = { score, k, cut: j * HOP + HOP / 2, quiet };
  }
  if (!best || best.quiet > SPLIT_MAX_QUIET) return [];
  const join = (xs) => joinWords(xs, "en");
  return [
    { text: join(ws.slice(0, best.k)), start: line.start, end: best.cut },
    { text: join(ws.slice(best.k)), start: best.cut, end: line.end },
  ];
}

/**
 * 声のある区間を 25 秒以内のかたまりにまとめる。
 * 長い音声を一度に認識させると途中が抜けることがあるので、かたまりごとに認識させる。
 */
export function packRegions(regs, maxLen = 25) {
  const packs = [];
  let cur = null;
  for (const r of regs) {
    if (cur && r.end - cur.start <= maxLen) { cur.end = r.end; }
    else { if (cur) packs.push(cur); cur = { start: r.start, end: r.end }; }
  }
  if (cur) packs.push(cur);
  return packs.map((p) => ({ start: Math.max(0, p.start - 0.2), end: p.end + 0.2 }));
}

/** 表示用：区切りの「/」を取り除く */
export const plain = (t, lang = "en") => t.replace(/\s*\/\s*/g, lang === "ja" ? "" : " ").trim();

function quietestNear(env, t, lo, hi, win = 0.3) {
  const a = Math.max(Math.floor(lo / HOP), Math.floor((t - win) / HOP));
  const b = Math.min(Math.ceil(hi / HOP), Math.ceil((t + win) / HOP), env.length);
  let j = Math.round(t / HOP);
  for (let q = a; q < b; q++) if (env[q] < env[j] || j < a || j >= b) j = q;
  return j * HOP + HOP / 2;
}

/** 文字に「/」を入れたところで分ける。時刻は文字数の割合で見当をつけ、近くのいちばん静かなところに合わせる */
export function manualParts(line, env, lang = "en") {
  if (!line.text.includes("/")) return null;
  const segs = line.text.split("/").map((x) => x.trim()).filter(Boolean);
  if (segs.length < 2) return null;
  const len = (x) => x.replace(/\s+/g, "").length;
  const total = segs.reduce((n, x) => n + len(x), 0);
  const cuts = [];
  let acc = 0, lo = line.start + 0.2;
  for (let i = 0; i < segs.length - 1; i++) {
    acc += len(segs[i]);
    const guess = line.start + (line.end - line.start) * acc / total;
    const c = quietestNear(env, guess, lo, line.end - 0.2);
    cuts.push(c); lo = c + 0.2;
  }
  return segs.map((text, i) => ({ text, start: i ? cuts[i - 1] : line.start, end: i < cuts.length ? cuts[i] : line.end }));
}

// 日本語：この言葉のあとは切りやすい
const JA_PARTICLE = new Set("は が を に で も と へ や から まで より ので けど て って ば".split(" "));
const JA_PUNCT = /[、。！？!?,.]$/;

/** 日本語の長いセリフを、「、」「。」や「は・が・を」のあとの、静かなところで2つに分ける */
function autoPartsJa(line, env) {
  const ws = line.words || [];
  const chars = ws.map((w) => w.w.replace(/[、。！？!?,.\s]/g, "").length);
  const total = chars.reduce((a, b) => a + b, 0);
  if (total < 8) return [];
  const i0 = Math.floor(line.start / HOP), i1 = Math.min(env.length, Math.ceil(line.end / HOP));
  let peak = 1e-9;
  for (let i = i0; i < i1; i++) peak = Math.max(peak, env[i]);
  let best = null, before = 0;
  for (let k = 1; k < ws.length; k++) {
    before += chars[k - 1];
    const prev = ws[k - 1].w;
    const punct = JA_PUNCT.test(prev);
    const particle = JA_PARTICLE.has(prev.replace(/[、。！？!?,.]/g, ""));
    if (!punct && !particle) continue;            // 言葉の途中では切らない
    const need = punct ? 3 : 4;                   // 「。」のあとなら短くても分ける
    if (before < need || total - before < need) continue;
    const b = (ws[k - 1].end + ws[k].start) / 2;
    const a0 = Math.max(i0, Math.floor((b - 0.15) / HOP)), a1 = Math.min(i1, Math.ceil((b + 0.15) / HOP));
    if (a0 >= a1) continue;
    let j = a0;
    for (let q = a0; q < a1; q++) if (env[q] < env[j]) j = q;
    const quiet = env[j] / peak;
    const score = quiet * 3 + Math.abs(before / total - 0.5) - (punct ? 1.0 : 0);
    if (!best || score < best.score) best = { score, k, cut: j * HOP + HOP / 2, quiet };
  }
  if (!best || best.quiet > SPLIT_MAX_QUIET) return [];
  return [
    { text: joinWords(ws.slice(0, best.k), "ja"), start: line.start, end: best.cut },
    { text: joinWords(ws.slice(best.k), "ja"), start: best.cut, end: line.end },
  ];
}
