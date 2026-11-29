#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"

LLAMA_TAG="${LLAMA_TAG:-b12810}"
SD_TAG="${SD_TAG:-master-1141-e637c7b}"
SD_COMMIT="${SD_COMMIT:-e637c7b}"

echo "=== Local Uncensored AI: Linux + NVIDIA Setup ==="

if [[ "$(uname -s)" != "Linux" ]]; then
  echo "Error: This installer is for Linux hosts only." >&2
  exit 1
fi

if command -v nvidia-smi >/dev/null 2>&1; then
  echo "[GPU] Detected:"
  nvidia-smi --query-gpu=name,memory.total,driver_version --format=csv,noheader
else
  echo "Warning: nvidia-smi not found. Install NVIDIA driver before running inference." >&2
fi

for tool in curl tar unzip node npm python3; do
  if ! command -v "${tool}" >/dev/null 2>&1; then
    echo "Error: Required tool '${tool}' is missing. Please install it first." >&2
    exit 1
  fi
done

mkdir -p "${ROOT_DIR}/runtime/llama" "${ROOT_DIR}/runtime/sd" \
         "${ROOT_DIR}/models/llm" "${ROOT_DIR}/models/image" \
         "${ROOT_DIR}/data/chats" "${ROOT_DIR}/data/outputs"

if [[ ! -x "${ROOT_DIR}/runtime/llama/llama-server" ]]; then
  echo "[1/3] Installing llama.cpp (${LLAMA_TAG}, CUDA 12.8) into runtime/llama/ ..."
  TMP_DIR="$(mktemp -d)"
  trap 'rm -rf "${TMP_DIR}"' EXIT
  curl -fL -o "${TMP_DIR}/llama-cuda.tar.gz" \
    "https://github.com/ggml-org/llama.cpp/releases/download/${LLAMA_TAG}/llama-${LLAMA_TAG}-bin-ubuntu-cuda-12.8-x64.tar.gz"
  curl -fL -o "${TMP_DIR}/cudart.tar.gz" \
    "https://github.com/ggml-org/llama.cpp/releases/download/${LLAMA_TAG}/cudart-llama-${LLAMA_TAG}-bin-ubuntu-cuda-12.8-x64.tar.gz"
  tar -xzf "${TMP_DIR}/llama-cuda.tar.gz" --strip-components=1 -C "${ROOT_DIR}/runtime/llama"
  tar -xzf "${TMP_DIR}/cudart.tar.gz" --strip-components=1 -C "${ROOT_DIR}/runtime/llama"
  chmod +x "${ROOT_DIR}/runtime/llama/llama-server"
else
  echo "[1/3] runtime/llama/llama-server already present, skipping."
fi

if [[ ! -x "${ROOT_DIR}/runtime/sd/sd-server" ]]; then
  echo "[2/3] Installing stable-diffusion.cpp (${SD_TAG}, Vulkan) into runtime/sd/ ..."
  TMP_SD="$(mktemp -d)"
  curl -fL -o "${TMP_SD}/sd-vulkan.zip" \
    "https://github.com/leejet/stable-diffusion.cpp/releases/download/${SD_TAG}/sd-master-${SD_COMMIT}-bin-Linux-Ubuntu-26.04-x86_64-vulkan.zip"
  unzip -o "${TMP_SD}/sd-vulkan.zip" -d "${ROOT_DIR}/runtime/sd"
  rm -rf "${TMP_SD}"
  chmod +x "${ROOT_DIR}/runtime/sd/sd-server"
else
  echo "[2/3] runtime/sd/sd-server already present, skipping."
fi

echo "[3/3] Installing frontend dependencies and building PWA ..."
(cd "${ROOT_DIR}/web" && npm install && npm run build)

echo ""
echo "Setup complete!"
echo "  1) Place LLM .gguf files in:   models/llm/"
echo "  2) Place Image models in:       models/image/"
echo "  3) Start server:                ./scripts/start.sh"
echo "  4) Enable Tailscale HTTPS PWA:  ./scripts/setup-tailscale.sh"
