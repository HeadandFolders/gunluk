#!/data/data/com.termux/files/usr/bin/bash
# Runs on the phone, inside Termux. Downloads a GGUF that fits a 6 GB phone
# and serves it on 127.0.0.1:8080 for the gunluk app.
exec >> /sdcard/Download/gunluk-termux.log 2>&1
echo "----- $(date) -----"
set -x
export PREFIX=/data/data/com.termux/files/usr
export PATH="$PREFIX/bin:$PATH"
mkdir -p "$HOME/models"
FILE="$HOME/models/qwen2.5-1.5b-instruct-q4_k_m.gguf"
URL="https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/main/qwen2.5-1.5b-instruct-q4_k_m.gguf"
if [ ! -s "$FILE" ]; then
  apt-get update -y || true
  apt-get install -y openssl || true
  if ! curl -L --fail --retry 3 -o "$FILE.part" "$URL"; then
    python3 -c 'import urllib.request; urllib.request.urlretrieve("https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/main/qwen2.5-1.5b-instruct-q4_k_m.gguf", "/data/data/com.termux/files/home/models/qwen2.5-1.5b-instruct-q4_k_m.gguf.part")'
  fi
  mv "$FILE.part" "$FILE"
fi
echo READY
# One slot and four threads. Four slots were reserving extra context and the phone crawled.
exec llama-server -m "$FILE" --host 127.0.0.1 --port 8080 -c 2048 -np 1 -t 4 --alias qwen2.5-1.5b-instruct
