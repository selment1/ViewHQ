#!/bin/bash
# ビューHQのAI（話して入れる・レシートを撮る）の準備。このMacの中だけで動くAIを入れます。
cd "$(dirname "$0")"
set -e
echo "このMacの中だけで動くAIを入れます。合計で約6.5GBのダウンロードです（20〜40分ほど）。"
ARCH=$(uname -m); MEM=$(( $(sysctl -n hw.memsize) / 1073741824 ))
echo "このMac：$ARCH・メモリ ${MEM}GB"
if [ "$ARCH" != "arm64" ]; then echo "※ IntelのMacです。AIは動きますが、かなり遅くなります（Appleシリコン M1以降がおすすめ）。"; fi
if [ "$MEM" -lt 16 ]; then echo "※ メモリが16GBより少ないので、写真を読むAIが遅いか、動かないことがあります。"; fi
read -p "続けますか？（Enterで続ける／やめるなら Ctrl + C）"
if ! command -v brew >/dev/null 2>&1; then
  for b in /opt/homebrew/bin/brew /usr/local/bin/brew; do [ -x "$b" ] && eval "$($b shellenv)"; done
fi
if ! command -v brew >/dev/null 2>&1; then
  echo "0/4 Homebrew（Macに道具を入れるための道具）を入れます。途中でMacのパスワードを聞かれます。"
  /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
  for b in /opt/homebrew/bin/brew /usr/local/bin/brew; do [ -x "$b" ] && eval "$($b shellenv)"; done
fi
echo "1/4 Ollama・Whisper・ffmpeg・poppler（PDFを読むため）を入れます"
brew install ollama whisper-cpp ffmpeg poppler
echo "2/4 Ollama を起動します"
brew services start ollama || true
sleep 3
echo "3/4 AIのモデルを入れます（文章の整理と写真の読み取りを1つで行うAI・約6GB）"
ollama pull qwen2.5vl:7b
echo "4/4 文字起こしのモデルを入れます"
if [ ! -s ggml-large-v3-turbo-q5_0.bin ] && [ ! -s ggml-large-v3-turbo.bin ]; then
  curl -L --fail -o ggml-large-v3-turbo-q5_0.bin https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-large-v3-turbo-q5_0.bin
fi
echo ""
echo "準備ができました。町を一度止めて（Ctrl + C）、もう一度起動してください。"
echo "そのあと「デモの町を作る.command」→「AIのテスト.command」の順に開くと、AIがちゃんと動くか確かめられます。"
read -p "Enterで閉じる"
