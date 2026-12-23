#!/usr/bin/env python3
"""見本の会話を macOS の say で作る(架空の会話・実在の人の声は使わない)。

  python3 examples/make_sample.py          英語の見本
  python3 examples/make_sample.py ja       日本語の見本
  → examples/sample[_ja]/sample.m4a と script.json (話し手・秒数入り)
"""
import json, os, subprocess, sys, tempfile

HERE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "sample")
VOICE = {"Teacher": "Daniel", "Mia": "Samantha", "Leo": "Karen"}
LINES = [
    ("Teacher", "What are your names?"),
    ("Mia", "I'm Mia. I'm six years old."),
    ("Leo", "I'm Leo. I'm six, too."),
    ("Teacher", "What did you make?"),
    ("Mia", "We made a paper boat that can float on water."),
    ("Teacher", "What was hard?"),
    ("Leo", "Folding the corners was hard."),
    ("Teacher", "What do you like about it?"),
    ("Mia", "It floated longer than we thought it would!"),
]
GAP = 0.6

VOICE_JA = {"せんせい": "Grandpa", "ハナ": "Kyoko", "ソラ": "Reed"}
LINES_JA = [
    ("せんせい", "みんなのなまえをおしえてください。"),
    ("ハナ", "わたしはハナです。六さいです。"),
    ("ソラ", "ぼくはソラです。ぼくも六さいです。"),
    ("せんせい", "なにをつくりましたか。"),
    ("ハナ", "かみで、みずにうかぶふねをつくりました。"),
    ("せんせい", "なにがむずかしかったですか。"),
    ("ソラ", "かどをおるのがむずかしかったです。"),
    ("せんせい", "どこがすきですか。"),
    ("ハナ", "おもっていたより、ずっとながくうかんでいました！"),
]


def dur(p):
    return float(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration",
                                 "-of", "csv=p=0", p], capture_output=True, text=True).stdout)


def main():
    global HERE, VOICE, LINES
    ja = len(sys.argv) > 1 and sys.argv[1] == "ja"
    if ja:
        HERE, VOICE, LINES = HERE + "_ja", VOICE_JA, LINES_JA
    os.makedirs(HERE, exist_ok=True)
    tmp = tempfile.mkdtemp()
    parts, lines, t = [], [], 0.5
    sil = os.path.join(tmp, "gap.wav")
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-t", str(GAP), "-i",
                    "anullsrc=r=48000:cl=mono", sil], check=True)
    head = os.path.join(tmp, "head.wav")
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-t", "0.5", "-i",
                    "anullsrc=r=48000:cl=mono", head], check=True)
    parts.append(head)
    for i, (sp, tx) in enumerate(LINES):
        aiff = os.path.join(tmp, f"{i}.aiff"); wav = aiff[:-5] + ".wav"
        subprocess.run(["say", "-v", VOICE[sp], "-r", "170" if ja else "150", "-o", aiff, tx], check=True)
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", aiff, "-ar", "48000", "-ac", "1", wav], check=True)
        d = dur(wav)
        lines.append({"speaker": sp, "text": tx, "start": round(t, 2), "end": round(t + d, 2)})
        parts += [wav, sil]; t += d + GAP
    lst = os.path.join(tmp, "l.txt")
    open(lst, "w").writelines(f"file '{p}'\n" for p in parts)
    out = os.path.join(HERE, "sample.m4a")
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", lst,
                    "-c:a", "aac", "-b:a", "128k", out], check=True)
    json.dump({"title": "かみのふね（見本）" if ja else "Our Paper Boat (sample)", "media": "sample.m4a", "lines": lines},
              open(os.path.join(HERE, "script.json"), "w"), indent=1)
    print("ok:", out)


if __name__ == "__main__":
    main()
