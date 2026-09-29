#!/bin/sh
set -eu

cd "$(dirname "$0")/.."

OLLAMA="$PWD/.local-ollama/Ollama.app/Contents/Resources/ollama"
if [ ! -x "$OLLAMA" ]; then
  echo "找不到本地 Ollama。请先将 Ollama.app 解压到 .local-ollama/。" >&2
  exit 1
fi

export OLLAMA_MODELS="$PWD/.local-ollama/models"
export OLLAMA_HOST="${OLLAMA_BASE_URL:-http://127.0.0.1:11434}"
mkdir -p "$OLLAMA_MODELS"

if ! curl -fsS "$OLLAMA_HOST/api/tags" >/dev/null 2>&1; then
  "$OLLAMA" serve >"$PWD/.local-ollama/server.log" 2>&1 &
  server_pid=$!
  trap 'kill "$server_pid" 2>/dev/null || true' EXIT
  attempts=0
  until curl -fsS "$OLLAMA_HOST/api/tags" >/dev/null 2>&1; do
    attempts=$((attempts + 1))
    if [ "$attempts" -ge 30 ]; then
      echo "Ollama 启动超时，请查看 .local-ollama/server.log" >&2
      exit 1
    fi
    sleep 1
  done
fi

"$OLLAMA" pull "${PDF_TRANSLATION_LOCAL_MODEL:-qwen3:8b}"
echo "本地翻译模型已准备完成。"
