#!/bin/bash
[ -x "$(dirname "$0")/.runtime/node/bin/node" ] && export PATH="$(cd "$(dirname "$0")" && pwd)/.runtime/node/bin:$PATH"
cd "$(dirname "$0")"
echo "AIのテストを始めます（デモの町を使います。数分かかります）"
node ai/aitest.js
echo ""
echo "結果は ai/AIテスト結果.txt に保存しました。このファイルを送ってください。"
open ai/AIテスト結果.txt 2>/dev/null
read -p "Enterで閉じます"
