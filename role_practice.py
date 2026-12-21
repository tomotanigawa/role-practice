#!/usr/bin/env python3
"""会話の録音から「自分の役だけ」を練習する動画を作る。

  transcribe  録音 → 台本(script.json)。秒数と単語の区切りは自動、話し手は手で入れる
  build       台本 → 練習動画2本
                practice.mp4 : 自分のセリフだけ「合図 → お手本 → 自分の番」をくり返す
                muted.mp4    : 会話を最初から流し、自分のセリフだけ無音

必要なもの: ffmpeg, Pillow, (transcribe のみ) mlx-whisper
"""
import argparse, json, os, shutil, subprocess, sys, tempfile
from PIL import Image, ImageDraw, ImageFont

W, H = 1920, 1080
PAD = 0.3            # セリフの前後に足す余白(秒)
SPLIT_MIN_WORDS = 6  # これより長いセリフは声の切れ目で前半/後半に分ける
SPLIT_MAX_QUIET = 0.35  # 切れ目の音の大きさがピークのこの割合より大きければ分けない

# この言葉で前半を終わらせない(後ろにつながる言葉)
NO_END = set("a an the my our your his her their its this these those some any to of for with from at in on by "
             "than as and but or so if because that which who when where i we you he she they it can could will "
             "would should must do does did is are was were am be been have has had not very really more most".split())

# この言葉の前は切りやすい(まとまりの始まり)
GOOD_START = set("but and so because that which who when where if than to with for in on at onto into inside "
                 "from by of i we you they he she it".split())

LABELS = {"cue": "きいてね", "model": "おてほん", "you": "じぶんの ばん！"}
FONT_LATIN = ["/System/Library/Fonts/Supplemental/Arial Rounded Bold.ttf",
              "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"]
FONT_JA = ["/System/Library/Fonts/ヒラギノ丸ゴ ProN W4.ttc",
           "/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc"]
BG = {"cue": (250, 250, 250), "model": (230, 240, 255), "you": (255, 243, 205)}
TAG = {"cue": (140, 140, 140), "model": (37, 99, 235), "you": (230, 120, 0)}


def font(cands, size):
    for p in cands:
        if os.path.exists(p):
            return ImageFont.truetype(p, size)
    return ImageFont.load_default(size)


def run(cmd):
    subprocess.run(cmd, check=True)


def wrap(d, text, f, maxw):
    out, cur = [], ""
    for w in text.split():
        c = (cur + " " + w).strip()
        if d.textlength(c, font=f) <= maxw:
            cur = c
        else:
            out.append(cur); cur = w
    out.append(cur)
    return out


# ---------------------------------------------------------------- transcribe
def cmd_transcribe(a):
    import mlx_whisper
    r = mlx_whisper.transcribe(a.media, language=a.lang, word_timestamps=True,
                               path_or_hf_repo=a.model)
    lines = []
    for s in r["segments"]:
        if not s["text"].strip() or s["end"] - s["start"] < 0.3:
            continue  # 無音の終わりに出る空行・短い幻聴を捨てる
        words = [{"w": w["word"].strip(), "start": round(w["start"], 2), "end": round(w["end"], 2)}
                 for w in s.get("words", [])]
        lines.append({"speaker": "?", "text": s["text"].strip(),
                      "start": round(s["start"], 2), "end": round(s["end"], 2), "words": words})
    script = {"title": a.title or os.path.splitext(os.path.basename(a.media))[0],
              "media": os.path.abspath(a.media), "lines": lines}
    with open(a.out, "w") as fp:
        json.dump(script, fp, ensure_ascii=False, indent=1)
    print(f"{a.out}: {len(lines)} 行。各行の speaker を入れてから build してください。"
          "1行に2人分入っていたら分けてください。")


# ---------------------------------------------------------------- build
def ranges(lines, end_all):
    """各セリフの音の範囲。前後に PAD を足すが、隣のセリフには食い込まない。"""
    out = []
    for i, l in enumerate(lines):
        s = max(0, l["start"] - PAD)
        if i:
            s = max(s, (lines[i - 1]["end"] + l["start"]) / 2)
        e = l["end"] + PAD
        if i + 1 < len(lines):
            e = min(e, (l["end"] + lines[i + 1]["start"]) / 2)
        else:
            e = min(e, end_all)
        out.append((s, e))
    return out


def envelope(media, a0, a1, hop=0.02):
    """a0〜a1 秒の音の大きさ(RMS)を hop 秒ごとに返す。"""
    import array, math
    raw = subprocess.run(["ffmpeg", "-v", "error", "-ss", f"{a0:.3f}", "-t", f"{a1 - a0:.3f}", "-i", media,
                          "-ac", "1", "-ar", "16000", "-f", "s16le", "-"], capture_output=True, check=True).stdout
    x = array.array("h", raw); n = int(16000 * hop)
    return [math.sqrt(sum(v * v for v in x[i:i + n]) / max(1, len(x[i:i + n]))) for i in range(0, len(x), n)]


def auto_parts(line, media):
    """長いセリフを、真ん中に近い「声がいちばん小さくなる単語の切れ目」で2つに分ける。
    音声認識の単語の時刻はすき間なしで続くことが多いので、実際の音の大きさで選ぶ。"""
    if line.get("parts") is not None:
        return line["parts"]
    ws = line.get("words") or []
    if len(ws) < SPLIT_MIN_WORDS:
        return []
    hop = 0.02
    env = envelope(media, line["start"], line["end"], hop)
    peak = max(env) or 1
    best = None
    for k in range(2, len(ws) - 1):  # 前後とも2語以上
        b = ws[k]["start"] - line["start"]
        i0, i1 = max(0, int((b - 0.12) / hop)), min(len(env), int((b + 0.12) / hop) + 1)
        if i0 >= i1:
            continue
        j = min(range(i0, i1), key=lambda q: env[q])
        quiet = env[j] / peak                      # 0 に近いほど静か
        punct = ws[k - 1]["w"][-1:] in ",.!?;:"    # 句読点のあとは切りやすい
        glue = ws[k - 1]["w"].lower().strip(",.!?;:") in NO_END  # 「than」「the」で終わる区切りは不自然
        opener = ws[k]["w"].lower().strip(",.!?;:") in GOOD_START  # 「but」「that」「so」の前は切りやすい
        score = (quiet * 3 + abs(k - len(ws) / 2) / len(ws)
                 - (1.0 if punct else 0) - (0.6 if opener else 0) + (2 if glue else 0))
        if best is None or score < best[0]:
            best = (score, k, line["start"] + j * hop + hop / 2, quiet)
    if not best or best[3] > SPLIT_MAX_QUIET:
        return []
    _, k, cut, _ = best
    jn = lambda xs: " ".join(x["w"] for x in xs)
    return [{"text": jn(ws[:k]), "start": line["start"], "end": cut},
            {"text": jn(ws[k:]), "start": cut, "end": line["end"]}]


class Cards:
    def __init__(self, title, illust_dir):
        self.title, self.illust = title, illust_dir

    def image_for(self, n):
        if not self.illust:
            return None
        for ext in ("png", "jpg", "jpeg", "webp"):
            p = os.path.join(self.illust, f"{n:02d}.{ext}")
            if os.path.exists(p):
                return p
        return None

    def practice(self, path, n, total, cue, text, mode):
        img = Image.new("RGB", (W, H), BG[mode]); d = ImageDraw.Draw(img)
        ip = self.image_for(n)
        if ip:
            il = Image.open(ip).convert("RGB")
            ih = 800; iw = min(W - 200, int(il.width * ih / il.height))
            il = il.resize((iw, ih))
            if mode == "cue":  # 合図のあいだは絵を薄く(先に答えが見えないように)
                il = Image.blend(il, Image.new("RGB", il.size, BG[mode]), 0.55)
            x0 = (W - iw) // 2
            d.rounded_rectangle((x0 - 12, 18, x0 + iw + 12, 30 + ih + 12), radius=36, fill="white")
            img.paste(il, (x0, 30))
            size, y = 48, 870
        else:
            size, y = 96, 330
            d.text((60, 200), self.title, font=font(FONT_LATIN, 34), fill=(150, 150, 150))
        d.ellipse((40, 40, 150, 150), fill=TAG["model"])
        d.text((95, 95), str(n), font=font(FONT_LATIN, 64), fill="white", anchor="mm")
        jf = font(FONT_JA, 54); lab = LABELS[mode]; tw = d.textlength(lab, font=jf)
        d.rounded_rectangle((W - tw - 140, 40, W - 40, 140), radius=50, fill=TAG[mode])
        d.text((W - 90 - tw / 2, 90), lab, font=jf, fill="white", anchor="mm")
        d.text((W - 60, H - 50), f"{n}/{total}", font=font(FONT_LATIN, 30), fill=(160, 160, 160), anchor="rs")
        t = f'{cue["speaker"]}: {cue["text"]}' if mode == "cue" and cue else text
        f = font(FONT_LATIN, size)
        for ln in wrap(d, t, f, W - 160):
            d.text((W // 2, y), ln, font=f, fill=(120, 120, 120) if mode == "cue" else (30, 30, 30), anchor="ma")
            y += int(size * 1.3)
        img.save(path)

    def timeline(self, path, i, lines, role):
        l = lines[i]; mine = l["speaker"] == role
        img = Image.new("RGB", (W, H), BG["you"] if mine else (250, 250, 250)); d = ImageDraw.Draw(img)
        d.text((60, 40), self.title, font=font(FONT_LATIN, 34), fill=(150, 150, 150))
        d.text((W - 60, 40), f"{i + 1}/{len(lines)}", font=font(FONT_LATIN, 34), fill=(150, 150, 150), anchor="ra")
        if i:
            p = lines[i - 1]; y = 130
            for ln in wrap(d, f'{p["speaker"]}: {p["text"]}', font(FONT_LATIN, 46), W - 120):
                d.text((60, y), ln, font=font(FONT_LATIN, 46), fill=(170, 170, 170)); y += 60
        lab = l["speaker"].upper(); fs = font(FONT_LATIN, 56)
        col = TAG["you"] if mine else (110, 110, 110)
        d.rounded_rectangle((60, 330, 60 + d.textlength(lab, font=fs) + 60, 420), radius=45, fill=col)
        d.text((90, 375), lab, font=fs, fill="white", anchor="lm")
        if mine:
            jf = font(FONT_JA, 56); tw = d.textlength(LABELS["you"], font=jf)
            d.text((W - 60, 375), LABELS["you"], font=jf, fill=TAG["you"], anchor="rm")
        size = 104 if mine else 88; y = 480
        for ln in wrap(d, l["text"], font(FONT_LATIN, size), W - 140):
            d.text((60, y), ln, font=font(FONT_LATIN, size), fill=(20, 20, 20) if mine else (90, 90, 90))
            y += int(size * 1.3)
        img.save(path)


def clip(media, png, a0, a1, dur, out):
    cmd = ["ffmpeg", "-v", "error", "-y", "-loop", "1", "-framerate", "30", "-i", png]
    if a0 is None:
        cmd += ["-f", "lavfi", "-t", f"{dur:.3f}", "-i", "anullsrc=r=48000:cl=stereo"]
    else:
        cmd += ["-ss", f"{a0:.3f}", "-t", f"{a1 - a0:.3f}", "-i", media]
    cmd += ["-map", "0:v", "-map", "1:a", "-t", f"{dur:.3f}", "-vf", "format=yuv420p",
            "-c:v", "libx264", "-crf", "20", "-c:a", "aac", "-ar", "48000", "-ac", "2", "-b:a", "160k", out]
    run(cmd)


def concat(files, out, tmp):
    lst = os.path.join(tmp, "concat.txt")
    with open(lst, "w") as fp:
        fp.writelines(f"file '{os.path.abspath(f)}'\n" for f in files)
    run(["ffmpeg", "-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", lst, "-c", "copy", out])


def media_duration(p):
    r = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", p],
                       capture_output=True, text=True, check=True)
    return float(r.stdout.strip())


def wait_time(d):
    return round(d * 1.4 + 1.5, 2)


def cmd_build(a):
    base = os.path.dirname(os.path.abspath(a.script))
    sc = json.load(open(a.script))
    media = sc["media"] if os.path.isabs(sc["media"]) else os.path.join(base, sc["media"])
    lines = sc["lines"]
    if any(l["speaker"] == "?" for l in lines):
        sys.exit("speaker が '?' の行があります。台本を直してから build してください。")
    speakers = sorted({l["speaker"] for l in lines})
    if a.role not in speakers:
        sys.exit(f"役 '{a.role}' が台本にいません。いるのは: {', '.join(speakers)}")
    os.makedirs(a.out, exist_ok=True)
    end_all = media_duration(media)
    rg = ranges(lines, end_all)
    cards = Cards(sc.get("title", ""), a.illust)
    tmp = tempfile.mkdtemp(prefix="role_practice_")
    try:
        # 1) practice.mp4
        mine = [i for i, l in enumerate(lines) if l["speaker"] == a.role]
        segs = []
        for n, i in enumerate(mine, 1):
            cue = lines[i - 1] if i else None
            s, e = rg[i]
            def add(mode, text, a0, a1, dur, tag):
                png = os.path.join(tmp, f"{n:02d}{tag}.png"); mp4 = png[:-4] + ".mp4"
                cards.practice(png, n, len(mine), cue, text, mode)
                clip(media, png, a0, a1, dur, mp4); segs.append(mp4)
            if cue:
                cs, ce = rg[i - 1]
                add("cue", "", cs, ce, ce - cs, "a")
            for k, p in enumerate(auto_parts(lines[i], media)):
                ps = max(s, p["start"] - (PAD if k == 0 else 0))
                pe = min(e, p["end"] + (0 if k == 0 else PAD))
                add("model", p["text"], ps, pe, pe - ps, f"p{k}m")
                add("you", p["text"], None, None, wait_time(pe - ps), f"p{k}y")
            add("model", lines[i]["text"], s, e, e - s, "m")
            add("you", lines[i]["text"], None, None, wait_time(e - s), "y")
        concat(segs, os.path.join(a.out, "practice.mp4"), tmp)

        # 2) muted.mp4 : 全体の流れ。自分のセリフだけ無音
        frames = []
        for i in range(len(lines)):
            png = os.path.join(tmp, f"t{i:03d}.png"); cards.timeline(png, i, lines, a.role)
            s = 0 if i == 0 else rg[i][0]
            e = rg[i + 1][0] if i + 1 < len(lines) else end_all
            frames.append((png, e - s))
        lst = os.path.join(tmp, "frames.txt")
        with open(lst, "w") as fp:
            for p, d in frames:
                fp.write(f"file '{p}'\nduration {d:.3f}\n")
            fp.write(f"file '{frames[-1][0]}'\n")
        mute = "+".join(f"between(t,{rg[i][0]:.2f},{rg[i][1]:.2f})" for i in mine)
        run(["ffmpeg", "-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", lst, "-i", media,
             "-map", "0:v", "-map", "1:a", "-af", f"volume=0:enable='{mute}'",
             "-vf", "fps=30,format=yuv420p", "-c:v", "libx264", "-crf", "20",
             "-c:a", "aac", "-b:a", "160k", "-t", f"{end_all:.3f}", os.path.join(a.out, "muted.mp4")])
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    print(f"できました: {a.out}/practice.mp4 , {a.out}/muted.mp4  (役: {a.role} のセリフ {len(mine)} 個)")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    t = sub.add_parser("transcribe", help="録音から台本を作る")
    t.add_argument("media"); t.add_argument("-o", "--out", default="script.json")
    t.add_argument("--lang", default="en"); t.add_argument("--title")
    t.add_argument("--model", default="mlx-community/whisper-large-v3-turbo")
    b = sub.add_parser("build", help="台本から練習動画を作る")
    b.add_argument("script"); b.add_argument("--role", required=True, help="練習する人の名前(台本の speaker)")
    b.add_argument("--illust", help="セリフごとの絵のフォルダ (01.png, 02.png ... = 自分のセリフの順)")
    b.add_argument("-o", "--out", default="out")
    a = ap.parse_args()
    {"transcribe": cmd_transcribe, "build": cmd_build}[a.cmd](a)


if __name__ == "__main__":
    main()
