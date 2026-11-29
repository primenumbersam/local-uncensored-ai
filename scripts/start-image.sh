#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
SD_BIN_DIR="${ROOT_DIR}/runtime/sd"
IMAGE_MODEL_DIR="${ROOT_DIR}/models/image/qwen-image-2.1-Q4_K_M"

DIFFUSION_MODEL="${DIFFUSION_MODEL:-${IMAGE_MODEL_DIR}/qwen-image-2.1-step90000-Q4_K_M.gguf}"
VAE_MODEL="${VAE_MODEL:-${IMAGE_MODEL_DIR}/qwen_image_2.1_vae_bf16.safetensors}"
LLM_MODEL="${LLM_MODEL:-${IMAGE_MODEL_DIR}/Qwen3VL-8B-Instruct-Q4_K_M.gguf}"
LLM_VISION_MODEL="${LLM_VISION_MODEL:-${IMAGE_MODEL_DIR}/mmproj-Qwen3VL-8B-Instruct-Q8_0.gguf}"

HOST="${HOST:-0.0.0.0}"
PORT="${PORT:-8081}"
WIDTH="${WIDTH:-512}"
HEIGHT="${HEIGHT:-512}"
STEPS="${STEPS:-20}"
CFG_SCALE="${CFG_SCALE:-5.0}"
SAMPLER="${SAMPLER:-euler}"
THREADS="${THREADS:-14}"
GPU_MONITOR="${GPU_MONITOR:-1}"
GPU_MONITOR_INTERVAL="${GPU_MONITOR_INTERVAL:-5}"

for f in "${SD_BIN_DIR}/sd-server" "${DIFFUSION_MODEL}" "${VAE_MODEL}" "${LLM_MODEL}" "${LLM_VISION_MODEL}"; do
  if [[ ! -e "${f}" ]]; then
    echo "Error: Required file not found: ${f}" >&2
    exit 1
  fi
done

export LD_LIBRARY_PATH="${SD_BIN_DIR}:${LD_LIBRARY_PATH:-}"

echo "Starting sd-server (Qwen-Image-2.1)..."
echo "  Diffusion:  ${DIFFUSION_MODEL}"
echo "  VAE:        ${VAE_MODEL}"
echo "  LLM:        ${LLM_MODEL}"
echo "  LLM Vision: ${LLM_VISION_MODEL}"
echo "  Endpoint:   http://${HOST}:${PORT}/v1/images/generations (t2i), /v1/images/edits (i2i)"
echo "  Default:    ${WIDTH}x${HEIGHT}, steps=${STEPS}, cfg=${CFG_SCALE}, sampler=${SAMPLER}"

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

"${SD_BIN_DIR}/sd-server" \
  --listen-ip "${HOST}" \
  --listen-port "${PORT}" \
  --diffusion-model "${DIFFUSION_MODEL}" \
  --vae "${VAE_MODEL}" \
  --llm "${LLM_MODEL}" \
  --llm_vision "${LLM_VISION_MODEL}" \
  -W "${WIDTH}" \
  -H "${HEIGHT}" \
  --steps "${STEPS}" \
  --cfg-scale "${CFG_SCALE}" \
  --sampling-method "${SAMPLER}" \
  -n " " \
  -t "${THREADS}" \
  --offload-to-cpu \
  --flash-attn off,diffusion=on \
  --vae-tiling \
  -v
