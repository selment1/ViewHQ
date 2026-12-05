#!/bin/bash
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
if [ ! -x "$SCRIPT_DIR/.runtime/node/bin/node" ] && [ -f "$SCRIPT_DIR/install.sh" ]; then
  exec bash "$SCRIPT_DIR/install.sh"
fi
[ -x "$(dirname "$0")/.runtime/node/bin/node" ] && export PATH="$(cd "$(dirname "$0")" && pwd)/.runtime/node/bin:$PATH"
# ダブルクリックで町のサーバーを起動します。
# ダウンロードフォルダに新しい ViewHQ-v◯◯.zip があれば、起動する前に自動で上書きします（町のデータはそのまま）。
cd "$(dirname "$0")"
if ! command -v node >/dev/null 2>&1; then
  echo "Node.js が見つかりません。インストール用の1行（README）をもう一度ターミナルに貼ると直ります。"
  read -n 1 -s -r -p "何かキーを押すと閉じます"
  exit 1
fi
node update.js
(sleep 1.5; open "http://localhost:$(node -e "try{console.log(require('./config.json').port||8080)}catch(e){console.log(8080)}")") &
node server.js
