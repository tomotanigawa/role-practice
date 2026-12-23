# role-practice

会話の録音から、**自分の役のセリフだけを練習する動画**を作ります。
英語の発表・劇・お遊戯会のセリフ練習など、相手のセリフに続けて自分が言う練習に向いています。

できる動画は2本です。

| ファイル | 中身 |
|---|---|
| `practice.mp4` | 自分のセリフだけを順番に。「きいてね（相手のセリフ）→ おてほん → じぶんの ばん！（無音）」をくり返す。長いセリフは声の切れ目で前半・後半に分けてから、通しで言う |
| `muted.mp4` | 会話を最初から流し、自分のセリフのところだけ無音。本番と同じ流れで練習する |

## ブラウザ版「じぶんのばん」（おすすめ）

**すぐ使う: https://tomotanigawa.github.io/role-practice/**

`web/` フォルダは、ブラウザだけで動く版です。インストールも登録もいりません。

1. 動画か録音をえらぶ
2. 「文字にする」を押す（音声認識はブラウザの中で動き、音声はどこにも送りません）
3. 自分のセリフをタップしてオレンジにする（▶聞く・✎文字を直す・⤒上の行とつなげる・🖼絵をつける）
4. 「ひとつずつ」または「通しで」練習

- 「ことば」で **英語／日本語** を選べます。日本語は「、」「。」や「は・が・を」のあとで分けます。
- ✎で文字を直すとき、区切りたいところに `/` を入れると、そこで分けて練習します（例: `おもっていたより、/ずっとながくうかんでいました！`）。

- 聞き取りは「はやい（約80MB）」と「ていねい（約260MB）」から選べます。データは最初の1回だけダウンロードされ、2回目からはすぐ使えます。
- セリフの区切りや付けた絵は、そのブラウザに保存されます。同じファイルを開くと続きから使えます。
- 手元で動かすとき：Mac は `web/start.command` をダブルクリック。ほかのOSは `web` フォルダで `python3 -m http.server` を実行し、http://localhost:8000 を開きます。
- 静的ファイルだけなので、GitHub Pages などにそのまま置けます。

## コマンド版の使い方

必要なもの: `ffmpeg`、Python 3、`pip install -r requirements.txt`（`transcribe` は Apple Silicon の mlx-whisper を使います）

```sh
# 1. 録音(動画でも可)から台本を作る。秒数と単語の区切りは自動
python3 role_practice.py transcribe recording.mp4 -o script.json --title "Our Picture"

# 2. script.json を開いて、各行の "speaker" に話し手の名前を入れる
#    1行に2人分入っていたら分ける。聞き間違いの文字も直してよい

# 3. 自分の役を指定して動画を作る
python3 role_practice.py build script.json --role Mia -o out
```

### 絵をつける

`--illust フォルダ` を付けると、自分のセリフごとに絵を大きく出し、文字は下に小さく表示します。
字が読めない小さい子でも、絵で意味がわかります。
絵のファイル名は、自分のセリフの順番で `01.png`, `02.png`, … とします。

### 分け方を自分で決める

自動の分け方が気に入らないときは、その行に `parts` を書きます（`[]` にすると分けません）。

```json
{"speaker": "Mia", "text": "We made a paper boat that can float on water.", "start": 9.4, "end": 12.32,
 "parts": [{"text": "We made a paper boat", "start": 9.4, "end": 11.03},
           {"text": "that can float on water.", "start": 11.03, "end": 12.32}]}
```

## 見本

macOS の `say` で作った架空の会話で試せます（実在の人の声は使っていません）。`python3 examples/make_sample.py ja` で日本語の見本も作れます。

```sh
python3 examples/make_sample.py
python3 role_practice.py build examples/sample/script.json --role Mia -o examples/sample/out
```

## 自動で分けるしくみ

6語以上のセリフは、単語の切れ目のうち、次の条件を合わせて点数の良いところで2つに分けます。

- 実際の音がいちばん小さくなるところ（音声認識の単語の時刻にはすき間がないことが多いため、音の大きさで判断する）
- 真ん中に近いところ
- カンマ・ピリオドのあと、but / that / so / to などの前
- the / than / we などのあとでは切らない

## 個人情報について

`.gitignore` で、録音・動画・画像・台本（`*.json`）がリポジトリに入らないようにしています。
子どもの声や名前は、コミットしたあとで消しても履歴に残ります。最初から入れないでください。

## ライセンス

MIT License。つくった人: [ストーリーファースト®](https://storyfirst.jp/)
