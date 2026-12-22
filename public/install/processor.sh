#!/usr/bin/env bash
set -euo pipefail
umask 077
panel=''; code=''; instance=''
while [ "$#" -gt 0 ]; do
  case "$1" in
    --panel) panel="${2:?Panel URL required}"; shift 2 ;;
    --code) code="${2:?Setup code required}"; shift 2 ;;
    --instance) instance="${2:?Worker instance required}"; shift 2 ;;
    *) echo 'Unknown setup argument.' >&2; exit 1 ;;
  esac
done
if [ "$(id -u)" -ne 0 ]; then echo 'Run the setup command with sudo.' >&2; exit 1; fi
if [ "$(uname -s)" != Linux ]; then echo 'This command requires systemd Linux.' >&2; exit 1; fi
if ! command -v systemctl >/dev/null; then echo 'A systemd Linux host is required.' >&2; exit 1; fi
if [[ ! "$panel" =~ ^https://[^/\?\#\ @]+/?$ ]] || [[ ! "$code" =~ ^[A-Za-z0-9_-]{43}$ ]]; then echo 'Invalid Panel URL or setup code.' >&2; exit 1; fi
if [[ ! "$instance" =~ ^[a-fA-F0-9]{8}-([a-fA-F0-9]{4}-){3}[a-fA-F0-9]{12}$ ]]; then echo 'Invalid worker instance.' >&2; exit 1; fi
panel="${panel%/}"
case "$(uname -m)" in x86_64) arch=x64 ;; *) echo 'Automatic setup currently requires Linux x64.' >&2; exit 1 ;; esac
for tool in curl tar sha256sum awk; do command -v "$tool" >/dev/null || { echo "Install required system tool: $tool" >&2; exit 1; }; done
cache=/opt/nileframe-node
if [ -L "$cache" ]; then echo 'Unsafe Node.js cache path.' >&2; exit 1; fi
mkdir -p -m 755 "$cache"
if [ "$(stat -c %u "$cache")" != 0 ]; then echo 'Node.js cache must belong to root.' >&2; exit 1; fi
cache_mode="$(stat -c %a "$cache")"
if (( (8#$cache_mode & 8#022) != 0 )); then echo 'Node.js cache is writable by another user.' >&2; exit 1; fi
chmod 755 "$cache"
stage="$(mktemp -d "$cache/.download-XXXXXXXX")"
cleanup() { case "$stage" in "$cache"/.download-*) rm -rf -- "$stage" ;; *) echo 'Unsafe temporary path.' >&2 ;; esac; }
trap cleanup EXIT
curl --fail --silent --show-error --proto '=https' --tlsv1.2 'https://nodejs.org/dist/latest-v22.x/SHASUMS256.txt' -o "$stage/SHASUMS256.txt"
archive="$(awk -v arch="$arch" '$2 ~ ("^node-v22\\.[0-9]+\\.[0-9]+-linux-" arch "\\.tar\\.gz$") {print $2;exit}' "$stage/SHASUMS256.txt")"
if [ -z "$archive" ]; then echo 'Node.js LTS runtime was not found.' >&2; exit 1; fi
version="$(printf '%s' "$archive" | cut -d- -f2)"
folder="$cache/${archive%.tar.gz}"
if [ ! -x "$folder/bin/node" ]; then
  curl --fail --silent --show-error --proto '=https' --tlsv1.2 "https://nodejs.org/dist/$version/$archive" -o "$stage/$archive"
  (cd "$stage"; awk -v file="$archive" '$2 == file {print}' SHASUMS256.txt | sha256sum --check --status)
  tar --no-same-owner -xzf "$stage/$archive" -C "$stage"
  if [ ! -d "$folder" ]; then mv -- "$stage/${archive%.tar.gz}" "$folder"; fi
fi
if [ "$(stat -c %u "$folder/bin/node")" != 0 ]; then echo 'Node.js runtime has unsafe ownership.' >&2; exit 1; fi
export PATH="$folder/bin:/usr/sbin:/usr/bin:/sbin:/bin"
curl --fail --silent --show-error --proto '=https' --tlsv1.2 "$panel/install/processor-bootstrap.mjs" -o "$stage/bootstrap.mjs"
"$folder/bin/node" "$stage/bootstrap.mjs" --panel "$panel" --code "$code" --instance "$instance"
