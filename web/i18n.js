// 画面のことば（日本語／英語）。聞き取る「ことば」(S.lang) とは別。
// はじめは端末の言語で決め、右上のボタンで切り替える（localStorage "jibun:ui"）。
const D = {
  ja: {
    title: "じぶんのばん — 自分のセリフだけ練習",
    desc: "会話の動画から、自分のセリフだけを取り出して練習。動画はこの端末の中だけで処理します。",
    h1: "じぶんの<span>ばん</span>",
    lead: "会話の動画から、<b>自分のセリフだけ</b>を取り出して練習します。英語の発表会や、劇・お遊戯会のセリフ練習に。",
    s1: "動画か録音をえらぶ",
    drop: "<strong>ここをタップ、またはファイルをドラッグ</strong>mp4・mov・m4a・mp3 など",
    privacy: "🔒 動画はこの端末の中だけで処理します。どこにも送りません。",
    s2: "セリフを文字にする",
    langLabel: "ことば", en: "英語", ja: "日本語",
    fast: "はやい <small>80MB</small>", careful: "ていねい <small>260MB</small>",
    run: "文字にする",
    s3: "自分のセリフをタップ",
    s3note: "オレンジになったセリフが練習の対象です。▶で聞く、✎で文字を直す（/ を入れるとそこで分けて練習）、⤒で上の行とつなげる、🖼で絵をつけます（字が読めない子に。押した行は自分のセリフになります）。",
    s4: "練習する",
    goA: "ひとつずつ<small>きいてね → おてほん → じぶんのばん</small>",
    goB: "通しで<small>自分のところだけ音が消える</small>",
    footer: 'じぶんのばん · サーバーなし・登録なし・無料<br><small class="by">つくった人 <a href="https://storyfirst.jp/" target="_blank" rel="noopener">ストーリーファースト®</a></small>',
    prev: "まえ", again: "もう一回", next: "つぎ", close: "おわる",
    switchTo: "English",
    cue: "きいてね", model: "おてほん", you: "じぶんの ばん！", done: "できた！",
    me: "じぶん", play: "聞く", edit: "文字を直す", merge: "上の行とつなげる", pic: "絵をつける",
    editPrompt: "セリフの文字を直してください。\n区切って練習したいところに / を入れると、そこで分けます。",
    stReading: "音を読みこんでいます…",
    stBadFormat: "この形式の音を読みこめませんでした。mp4 か m4a で試してください。",
    stResumed: "前回の続きを読みこみました。文字にし直すときは「文字にする」を押してください。",
    stFirst: "はじめての時だけ、聞き取りのデータをダウンロードします（2回目からはすぐ）。",
    stNoVoice: "声が見つかりませんでした。",
    stPrep: "聞き取りの準備をしています…",
    stDl: (a, b) => `聞き取りのデータをダウンロード中… ${a} / ${b} MB（はじめての時だけ）`,
    stRec: (a, b) => `聞き取り中… ${a} / ${b}`,
    stDone: (n) => `${n} 個のセリフになりました。`,
    stErr: (m) => "聞き取りでエラーが出ました: " + m,
    stSaveFail: "保存できませんでした（絵が大きすぎるかもしれません）。",
  },
  en: {
    title: "My Turn — practice only your lines",
    desc: "Practice only your own lines from a dialogue video. The video is processed on this device only.",
    h1: "My <span>Turn</span>",
    lead: "Practice <b>only your own lines</b> from a dialogue video. For English shows, school plays and recitals.",
    s1: "Choose a video or recording",
    drop: "<strong>Tap here, or drag a file in</strong>mp4, mov, m4a, mp3 and more",
    privacy: "🔒 Your video is processed on this device only. Nothing is uploaded.",
    s2: "Turn the lines into text",
    langLabel: "Language", en: "English", ja: "Japanese",
    fast: "Fast <small>80MB</small>", careful: "Accurate <small>260MB</small>",
    run: "Transcribe",
    s3: "Tap your own lines",
    s3note: "Orange lines are the ones you practice. ▶ listen, ✎ fix the text (type / to split the line there), ⤒ join with the line above, 🖼 add a picture (for kids who can't read yet — the line becomes yours).",
    s4: "Practice",
    goA: "One by one<small>listen → model → your turn</small>",
    goB: "Run-through<small>only your lines go silent</small>",
    footer: 'My Turn (じぶんのばん) · No server, no sign-up, free<br><small class="by">Made by <a href="https://storyfirst.jp/" target="_blank" rel="noopener">ストーリーファースト®</a></small>',
    prev: "Back", again: "Again", next: "Next", close: "Close",
    switchTo: "日本語",
    cue: "Listen", model: "Model", you: "Your turn!", done: "Done!",
    me: "Me", play: "Listen", edit: "Fix the text", merge: "Join with the line above", pic: "Add a picture",
    editPrompt: "Fix the text of this line.\nType / where you want to split it for practice.",
    stReading: "Reading the audio…",
    stBadFormat: "Couldn't read this audio format. Please try mp4 or m4a.",
    stResumed: "Loaded where you left off. To transcribe again, press “Transcribe”.",
    stFirst: "The first time only, the speech data is downloaded (instant after that).",
    stNoVoice: "No voices were found.",
    stPrep: "Getting ready to transcribe…",
    stDl: (a, b) => `Downloading speech data… ${a} / ${b} MB (first time only)`,
    stRec: (a, b) => `Transcribing… ${a} / ${b}`,
    stDone: (n) => `Found ${n} lines.`,
    stErr: (m) => "Transcription error: " + m,
    stSaveFail: "Couldn't save (the picture may be too large).",
  },
};

export let UI = localStorage.getItem("jibun:ui") || ((navigator.language || "").toLowerCase().startsWith("ja") ? "ja" : "en");

export function t(key, ...args) {
  const v = D[UI][key] ?? D.ja[key];
  return typeof v === "function" ? v(...args) : v;
}

/** data-i18n（中身）・data-i18n-label（aria-label）の付いた要素を、いまのことばで書き直す */
export function applyStatic() {
  document.documentElement.lang = UI;
  document.title = t("title");
  document.querySelector('meta[name="description"]').content = t("desc");
  document.querySelectorAll("[data-i18n]").forEach((el) => (el.innerHTML = t(el.dataset.i18n)));
  document.querySelectorAll("[data-i18n-label]").forEach((el) => el.setAttribute("aria-label", t(el.dataset.i18nLabel)));
}

export function setUI(v) {
  UI = v;
  localStorage.setItem("jibun:ui", v);
  applyStatic();
}
