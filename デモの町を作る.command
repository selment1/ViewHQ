#!/bin/bash
[ -x "$(dirname "$0")/.runtime/node/bin/node" ] && export PATH="$(cd "$(dirname "$0")" && pwd)/.runtime/node/bin:$PATH"
# 練習・発表用に、架空の会社「株式会社サンプルタウン」の町を別のフォルダに作って開きます。
# 本物の町（このフォルダの data）には一切さわりません。
cd "$(dirname "$0")"
SRC="$(pwd)"
DEMO="$(dirname "$SRC")/ViewHQ-demo"; [ -d "$(dirname "$SRC")/aporon-town-demo" ] && [ ! -d "$DEMO" ] && mv "$(dirname "$SRC")/aporon-town-demo" "$DEMO"
if [ -d "$DEMO/data" ]; then
  read -p "デモの町を作り直しますか？ 今のデモの町（$DEMO/data）は消えます。 y と入力で作り直す: " a
  if [ "$a" = "y" ]; then rm -rf "$DEMO/data"; else echo "今のデモの町をそのまま開きます"; fi
fi
mkdir -p "$DEMO"
rsync -a --exclude data --exclude import --exclude .runtime --exclude 'ai/*.bin' --exclude config.json "$SRC/" "$DEMO/"
for W in ggml-large-v3-turbo-q5_0.bin ggml-large-v3-turbo.bin; do [ -s "$SRC/ai/$W" ] && ln -sf "$SRC/ai/$W" "$DEMO/ai/$W"; done; true
echo '{"mode":"this-mac","port":8090}' > "$DEMO/config.json"
cd "$DEMO"
NEW=0; [ -f data/town.json ] || NEW=1
node server.js & PID=$!
sleep 2
[ "$NEW" = "1" ] && node demo/seed.js http://localhost:8090
open http://localhost:8090
echo "デモの町：http://localhost:8090　ログインID：demo　パスワード：demo12345"
echo "止めるときは、このウィンドウで Ctrl + C"
wait $PID
