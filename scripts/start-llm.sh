#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
LLAMA_BIN_DIR="${ROOT_DIR}/runtime/llama"
MODEL_PATH="${MODEL_PATH:-${ROOT_DIR}/models/llm/Qwen3.5-9B-The-Defiant-Fable-Uncnr-Heretic-NEO-MAX-MTP-Q4_K_M.gguf}"
HOST="${HOST:-0.0.0.0}"
PORT="${PORT:-8080}"
CTX_SIZE="${CTX_SIZE:-4096}"
GPU_LAYERS="${GPU_LAYERS:-99}"
THREADS="${THREADS:-14}"
GPU_MONITOR="${GPU_MONITOR:-1}"
GPU_MONITOR_INTERVAL="${GPU_MONITOR_INTERVAL:-5}"

if [[ ! -x "${LLAMA_BIN_DIR}/llama-server" ]]; then
  echo "Error: llama-server not found at ${LLAMA_BIN_DIR}/llama-server" >&2
  exit 1
fi

if [[ ! -f "${MODEL_PATH}" ]]; then
  echo "Error: Model file not found at ${MODEL_PATH}" >&2
  exit 1
fi

export LD_LIBRARY_PATH="${LLAMA_BIN_DIR}:${LD_LIBRARY_PATH:-}"

echo "Starting llama-server..."
echo "  Model:      ${MODEL_PATH}"
echo "  Endpoint:   http://${HOST}:${PORT}/v1"
echo "  Context:    ${CTX_SIZE}"
echo "  GPU Layers: ${GPU_LAYERS}"
echo "  Threads:    ${THREADS}"

MON_PID=""
cleanup() {
  if [[ -n "${MON_PID}" ]] && kill -0 "${MON_PID}" 2>/dev/null; then
    kill "${MON_PID}" 2>/dev/null || true
    wait "${MON_PID}" 2>/dev/null || true
  fi
}
trap cleanup EXIT INT TERM

if [[ "${GPU_MONITOR}" == "1" ]] && [[ -f "${SCRIPT_DIR}/gpu_monitor.py" ]]; then
  python3 "${SCRIPT_DIR}/gpu_monitor.py" --log --interval "${GPU_MONITOR_INTERVAL}" &
  MON_PID=$!
fi

"${LLAMA_BIN_DIR}/llama-server" \
  -m "${MODEL_PATH}" \
  --host "${HOST}" \
  --port "${PORT}" \
  -c "${CTX_SIZE}" \
  -ngl "${GPU_LAYERS}" \
  -t "${THREADS}" \
  -fa on \
  -ctk q8_0 \
  -ctv q8_0 \
  --jinja
