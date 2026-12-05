#!/usr/bin/env bash
# アイコン一式を build/icon-source.jpg から作り直す。要 ImageMagick 7（magick）。
# 元画像は 2048×2048、白地の上に角丸の紫の四角がある前提。
#   - 四角の位置: 53,53 から 1943×1943、角の半径 410（元画像で計測）。白地のにじみを拾わないよう 8px 内側で切り抜く
#   - 色は紫 #3B0F46 とクリーム #FCF2E6 の 2 色に整える（AI 生成のムラ・JPEG ノイズ除去）
#   - 角丸の外側は透明にする
set -euo pipefail
cd "$(dirname "$0")/.."

SRC=build/icon-source.jpg
BG='#3B0F46'
FG='#FCF2E6'
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

magick "$SRC" -crop 1943x1943+53+53 +repage -colorspace gray -level 30%,92% \
  \( -size 1x256 "gradient:${BG}-${FG}" \) -clut -colorspace sRGB "$TMP/recolor.png"
magick -size 1943x1943 xc:none -fill white -draw "roundrectangle 8,8 1934,1934 402,402" "$TMP/mask.png"
magick "$TMP/recolor.png" "$TMP/mask.png" -alpha off -compose CopyOpacity -composite \
  -filter Lanczos -resize 1024x1024 "$TMP/master.png"

png() { magick "$TMP/master.png" -filter Lanczos -resize "$1x$1" -strip "$2"; }

# electron-builder（パッケージ）用
png 1024 build/icon.png
mkdir -p build/icons
for s in 16 24 32 48 64 128 256 512 1024; do png "$s" "build/icons/${s}x${s}.png"; done
magick build/icons/{16x16,24x24,32x32,48x48,64x64,128x128,256x256}.png build/icon.ico

# 実行時（BrowserWindow のアイコン・トレイ）用
mkdir -p resources
png 512 resources/icon.png
png 32 resources/tray.png
png 64 resources/tray@2x.png
magick build/icons/{16x16,24x24,32x32,48x48}.png resources/tray.ico

# 画面（レンダラー）のファビコン
mkdir -p src/renderer/public
magick build/icons/{16x16,32x32,48x48}.png src/renderer/public/favicon.ico
png 64 src/renderer/public/favicon.png

echo "icons generated"
