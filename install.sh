#!/bin/bash
# Build from this checkout in a disposable directory. Never run the refresh hook.
set -euo pipefail
umask 077
cd "$(dirname "$0")"
[[ "$(uname -s)" == Darwin ]] || { echo 'This installer is for macOS.' >&2; exit 1; }
app="$HOME/Applications/Dashi Taskboard.app"
case "${1:-install}" in
  doctor|open|uninstall)
    [[ -x "$app/Contents/MacOS/Dashi" && -f "$app/Contents/Resources/dashi-install.json" ]] ||
      { echo "Dashi Taskboard is not installed." >&2; exit 1; }
    exec "$app/Contents/MacOS/Dashi" "$1" ;;
  install|update) ;;
  *) echo "Usage: bash install.sh [install|doctor|open|update|uninstall]" >&2; exit 2 ;;
esac
[[ $# -le 1 ]] || exit 2
case "$(uname -m)" in
  arm64) arch=arm64 ;;
  x86_64) arch=x64 ;;
  *) echo "Unsupported Mac architecture." >&2; exit 1 ;;
esac
config=scripts/mac-node.json
version=$(/usr/bin/plutil -extract version raw -o - "$config")
digest=$(/usr/bin/plutil -extract "$arch" raw -o - "$config")
archive="node-v$version-darwin-$arch.tar.gz"
cache="$HOME/Library/Caches/Dashi Taskboard"
mkdir -p "$cache"
tmp=$(mktemp -d "$cache/stage.XXXXXXXX")
trap 'rm -rf -- "$tmp"' EXIT
verify() { [[ "$(/usr/bin/shasum -a 256 "$1" | cut -d' ' -f1)" == "$digest" ]]; }
if [[ ! -f "$cache/$archive" ]] || ! verify "$cache/$archive"; then
  echo "Fetching Node $version for macOS ${arch}..."
  /usr/bin/curl --fail --silent --show-error --location --proto '=https' --retry 2 \
    "https://nodejs.org/dist/v$version/$archive" -o "$tmp/node.tgz"
  verify "$tmp/node.tgz" || { echo "Node SHA-256 mismatch." >&2; exit 1; }
  mv "$tmp/node.tgz" "$cache/$archive"
fi
mkdir "$tmp/node" "$tmp/src"
/usr/bin/tar -xzf "$cache/$archive" --strip-components 1 -C "$tmp/node"
original_path=$PATH
export PATH="$tmp/node/bin:/usr/bin:/bin:/usr/sbin:/sbin"
unset NODE_OPTIONS NODE_PATH
node scripts/mac-install.mjs preflight
# The worktree may have .data, local environment files and a running launcher.
cp -R package.json package-lock.json cli inject server shared skills scripts web LICENSE "$tmp/src"
mkdir -p "$tmp/src/src-tauri/icons"
cp src-tauri/icons/icon.icns "$tmp/src/src-tauri/icons/"
cd "$tmp/src"
echo 'Building Dashi Taskboard…'
npm ci --include=dev --ignore-scripts --no-audit --no-fund --cache "$cache/npm" --prefer-offline
npm run build:web -- --logLevel error
node scripts/prepare-tauri-app.mjs --target macos-user
PATH="$original_path" "$tmp/node/bin/node" scripts/mac-install.mjs "${1:-install}"
