#!/bin/bash
# ビューHQ インストーラー（macOS）
# 使い方：ターミナルに次の1行を貼る
#   curl -fsSL https://raw.githubusercontent.com/selment1/ViewHQ/main/install.sh | bash
# もう一度実行すると、町のデータはそのままで最新版に更新します。
set -e
OWNER="${VIEWHQ_OWNER:-selment1}"; REPO="${VIEWHQ_REPO:-ViewHQ}"; BRANCH="${VIEWHQ_BRANCH:-main}"
DEST="${VIEWHQ_DIR:-$HOME/ViewHQ}"
NODE_VER="22.11.0"
say() { printf '\n\033[1;33m▶ %s\033[0m\n' "$1"; }

[ "$(uname)" = "Darwin" ] || { echo "ビューHQは今のところMac専用です。"; exit 1; }
ARCH=$(uname -m); [ "$ARCH" = "arm64" ] || ARCH="x64"
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT

say "1/3 ビューHQをダウンロードしています"
curl -fsSL "https://codeload.github.com/$OWNER/$REPO/zip/refs/heads/$BRANCH" -o "$TMP/app.zip"
ditto -x -k "$TMP/app.zip" "$TMP/x"
SRC=$(dirname "$(find "$TMP/x" -maxdepth 2 -name server.js | head -1)")
[ -f "$SRC/server.js" ] || { echo "ダウンロードした中身が正しくありません。"; exit 1; }
mkdir -p "$DEST"
if [ -f "$DEST/server.js" ]; then echo "  すでに入っているので、町のデータはそのままで更新します（$DEST）"; fi
rsync -a --exclude data --exclude config.json --exclude import --exclude .runtime --exclude 'ai/*.bin' "$SRC/" "$DEST/"
chmod +x "$DEST"/*.command "$DEST"/ai/*.command 2>/dev/null || true

say "2/3 動かすための部品（Node.js）を用意しています"
if [ -x "$DEST/.runtime/node/bin/node" ]; then
  echo "  用意済みです"
else
  curl -fsSL "https://nodejs.org/dist/v$NODE_VER/node-v$NODE_VER-darwin-$ARCH.tar.gz" -o "$TMP/node.tgz"
  mkdir -p "$DEST/.runtime" && tar -xzf "$TMP/node.tgz" -C "$DEST/.runtime"
  rm -rf "$DEST/.runtime/node" && mv "$DEST/.runtime/node-v$NODE_VER-darwin-$ARCH" "$DEST/.runtime/node"
fi
xattr -dr com.apple.quarantine "$DEST" 2>/dev/null || true

say "3/3 できました"
echo "  場所：$DEST"
echo "  ・本物の町を始める：「start.command」をダブルクリック（最初に会社の情報を入れます）"
echo "  ・お試しのデモの町：「デモの町を作る.command」をダブルクリック（ID：demo　パスワード：demo12345）"
echo "  ・AI（話す・撮る）を使う：ai →「AIの準備.command」をダブルクリック（1回だけ・約6.5GB）"
open "$DEST" 2>/dev/null || true
if [ -r /dev/tty ]; then
  printf '\n今すぐデモの町を開きますか？ y と入力でEnter（ほかはEnterだけ）: '
  read -r a </dev/tty || a=""
  if [ "$a" = "y" ]; then cd "$DEST" && exec bash "デモの町を作る.command" </dev/tty; fi
fi
