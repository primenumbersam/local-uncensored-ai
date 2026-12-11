# 로컬 AI 추론 서버 환경 구축 일기 (RTX 2060 SUPER / llama.cpp & stable-diffusion.cpp)

로컬 AI 모델(LLM 및 이미지 생성) 추론 서버로 구성한 과정, 하드웨어 사양, 설치 명령어, 실행 및 Python 테스트 방법을 재사용 가능하도록 정리한 기록입니다. 모든 명령어는 프로젝트 루트 디렉토리(`./`) 기준 **상대경로**로 작성되어 있습니다.

---

## 0. 일상 운용 가이드: Tailscale & 서버 켜기 / 끄기

모바일 PWA 등에서 원격으로 사용할 때의 기본 기동·종료 절차입니다. (최초 1회 `./scripts/setup-tailscale.sh` 설정 완료 기준)

### 켜기 (Start)

```bash
# 1. Tailscale VPN 켜기 (이미 연결되어 있으면 생략 가능)
sudo tailscale up

# 2. Tailscale Serve HTTPS 프록시 확인 (비어 있으면 다시 등록)
tailscale serve status
# 필요 시: sudo tailscale serve --bg http://127.0.0.1:3000

# 3. 통합 게이트웨이 + 웹 UI 서버 실행 (포트 3000)
cd /home/sam/local-uncensored-ai
./scripts/start.sh
```

> 터미널을 닫아도 서버를 계속 유지하려면 백그라운드로 실행합니다:
> ```bash
> nohup ./scripts/start.sh > /tmp/local-uncensored-ai.log 2>&1 &
> ```

### 끄기 (Stop)

```bash
# 1. 통합 서버 종료
# - 포그라운드 실행 중이면 Ctrl + C
# - 백그라운드 실행 중이면 아래 명령으로 종료 (하위 llama-server / sd-server 함께 종료)
pkill -f "node.*server/index.js"

# 2. (선택) Tailscale Serve HTTPS 프록시만 비활성화 (VPN 연결은 유지)
sudo tailscale serve reset

# 3. (선택) Tailscale VPN 연결 자체를 완전히 끄기
sudo tailscale down
```

---

## 1. PC 하드웨어 및 OS 사양

> 확인 일시: 2026-11-27

| 항목 | 사양 |
| :--- | :--- |
| **호스트명** | `sam-rtx2060` |
| **OS** | Ubuntu 26.04.1 LTS (Resolute Raccoon) |
| **커널** | Linux 7.0.0-44-generic (`x86_64`) |
| **CPU** | Intel(R) Xeon(R) CPU E5-2697 v3 @ 2.60GHz (14코어 / 28스레드) |
| **RAM** | 31 GiB (여유 약 27 GiB) |
| **GPU** | NVIDIA GeForce RTX 2060 SUPER (8 GB VRAM, Turing / TU106) |
| **NVIDIA 드라이버** | `595.99.02` (드라이버 최대 지원 CUDA: `13.2`) |
| **스토리지** | SK Hynix 256GB NVMe (`nvme0n1p5` ext4 파티션 95G, 여유 약 61G) |
| **기본 도구** | Python 3.14.4, gcc/g++, git, curl, wget, libvulkan, libcuda, libnvidia-ml |

### 하드웨어 기반 추론 서버 운용 가이드
- **LLM (GGUF / `llama.cpp`)**: 8GB VRAM 기준으로 **7B~9B 모델의 `Q4_K_M` 양자화(약 5~6.5 GiB)** 를 GPU에 전체 오프로드(`-ngl 99`)하여 ~45–50 tok/s 속도로 쾌적하게 서빙할 수 있습니다.
  - 14B~32B급 더 큰 모델은 시스템 RAM(31 GiB)을 활용해 일부 레이어만 GPU에 올리는 하이브리드 추론(`-ngl` 값 조절)으로 실행 가능합니다.
- **Diffusion (`stable-diffusion.cpp`)**: 8GB VRAM 환경에서 `--offload-to-cpu` 및 `--vae-tiling` 옵션과 함께 Qwen-Image-2.1 (`Q4_K_M` GGUF) 텍스트→이미지 및 참조 이미지 편집을 안정적으로 실행할 수 있습니다.

---

## 2. 디렉토리 구조

모든 경로는 프로젝트 루트(`./`) 기준입니다.

```text
./
├── README.md                   # Local Uncensored AI 개요, PWA/Tailscale 사용법, 로드맵
├── INFERENCE_SERVER_SETUP.md   # 본 설정 문서
├── web/                        # Vite + React PWA 프론트엔드 (빌드 결과: web/dist/)
├── server/                     # Linux 전용 Node.js 통합 게이트웨이 (포트 3000)
├── runtime/
│   ├── llama/                  # llama.cpp b12810 CUDA 12.8 바이너리 + CUDA 런타임(.so)
│   └── sd/                     # stable-diffusion.cpp (e637c7b) Ubuntu 26.04 Vulkan 바이너리
├── models/
│   ├── llm/
│   │   └── Qwen3.5-9B-The-Defiant-Fable-Uncnr-Heretic-NEO-MAX-MTP-Q4_K_M.gguf  (6.50 GiB)
│   └── image/
│       └── qwen-image-2.1-Q4_K_M/
│           ├── model.json                                 # 멀티파일 컴포넌트 & 기본 파라미터 매니페스트
│           ├── qwen-image-2.1-step90000-Q4_K_M.gguf       (4.16 GiB, Diffusion Transformer)
│           ├── Qwen3VL-8B-Instruct-Q4_K_M.gguf            (4.68 GiB, Text Encoder)
│           ├── mmproj-Qwen3VL-8B-Instruct-Q8_0.gguf       (718 MiB, Vision Projector / 편집용)
│           └── qwen_image_2.1_vae_bf16.safetensors        (644 MiB, VAE)
├── data/
│   ├── chats/                  # 저장된 대화 히스토리
│   ├── outputs/                # 생성된 이미지 및 메타데이터
│   └── settings.json           # 게이트웨이 설정
├── scripts/
│   ├── install.sh              # Linux + NVIDIA 원클릭 설치
│   ├── setup-tailscale.sh      # Tailscale HTTPS PWA 설정
│   ├── start.sh                # 통합 웹 UI + 게이트웨이 서버 실행 (포트 3000)
│   ├── start-llm.sh            # LLM 단독 실행 스크립트 (llama-server, 포트 8080)
│   ├── start-image.sh          # 이미지 생성 서버 단독 실행 스크립트 (sd-server, 포트 8081)
│   └── gpu_monitor.py          # 터미널 NVML 실시간 GPU 모니터링 모듈
└── tests/
    ├── input.jpg               # 참조 이미지 테스트 샘플
    ├── test_inference.py       # LLM Python 테스트 클라이언트
    └── test_image_inference.py # 이미지 생성/편집 Python 테스트 클라이언트
```

---

## 3. LLM 환경 구축 절차 (재현용 명령어)

별도의 `sudo`나 시스템 전역 CUDA Toolkit 설치 없이, 공식 `llama.cpp` CUDA 12.8 프리빌드 바이너리와 `cudart` 런타임 패키지를 `./runtime/llama/` 안에 독립적으로 구성했습니다.

### 3-1. `llama.cpp` (CUDA 12.8) 설치

NVIDIA 드라이버(`595.99.02`, CUDA 13.2 지원)와 호환되는 `ggml-org/llama.cpp` 릴리스(`b12810`, CUDA 12.8)를 내려받아 압축 해제합니다.

```bash
mkdir -p ./runtime/llama
cd ./runtime/llama

# llama.cpp CUDA 12.8 바이너리 다운로드
curl -fL -o llama-cuda.tar.gz \
  "https://github.com/ggml-org/llama.cpp/releases/download/b12810/llama-b12810-bin-ubuntu-cuda-12.8-x64.tar.gz"

# CUDA 12.8 런타임 라이브러리(libcudart, libcublas 등) 다운로드
curl -fL -o cudart.tar.gz \
  "https://github.com/ggml-org/llama.cpp/releases/download/b12810/cudart-llama-b12810-bin-ubuntu-cuda-12.8-x64.tar.gz"

# 압축 해제 및 런타임 라이브러리 경로 정리
tar -xzf llama-cuda.tar.gz --strip-components=1
tar -xzf cudart.tar.gz
mv cudart-llama-b12810-bin-ubuntu-cuda-12.8-x64/* .
rmdir cudart-llama-b12810-bin-ubuntu-cuda-12.8-x64
rm -f llama-cuda.tar.gz cudart.tar.gz

# GPU 인식 확인
LD_LIBRARY_PATH="$PWD:$LD_LIBRARY_PATH" ./llama-server --list-devices
cd ..
```

정상 출력 예시:
```text
Available devices:
  CUDA0: NVIDIA GeForce RTX 2060 SUPER (7786 MiB, 7364 MiB free)
```

### 3-2. LLM 모델 다운로드 (GGUF)

- **모델명**: `Qwen3.5-9B-The-Defiant-Fable-Uncnr-Heretic-NEO-MAX-MTP-Q4_K_M.gguf`
- **Hugging Face 저장소**: `DavidAU/Qwen3.5-9B-The-Defiant-Fable-Uncensored-Heretic-NEO-IMATRIX-MAX-MTP-GGUF`
- **파일 크기**: 약 6.50 GiB (`6,979,975,392` bytes)

```bash
mkdir -p ./models/llm

curl -fL -C - \
  -o ./models/llm/Qwen3.5-9B-The-Defiant-Fable-Uncnr-Heretic-NEO-MAX-MTP-Q4_K_M.gguf \
  "https://huggingface.co/DavidAU/Qwen3.5-9B-The-Defiant-Fable-Uncensored-Heretic-NEO-IMATRIX-MAX-MTP-GGUF/resolve/main/Qwen3.5-9B-The-Defiant-Fable-Uncnr-Heretic-NEO-MAX-MTP-Q4_K_M.gguf"
```
> `-C -` 옵션으로 중단 시 이어받기가 가능합니다.

---

## 4. LLM 서버 실행 및 운영 방법

### 4-1. 기본 실행
```bash
./scripts/start-llm.sh
```

`scripts/start-llm.sh` 주요 옵션 설명:
- `--host 0.0.0.0 --port 8080`: 로컬 및 LAN에서 접속 가능한 OpenAI 호환 API 서버 (`http://<PC_IP>:8080/v1`)
- `-c 4096`: 컨텍스트 길이 4,096 토큰
- `-ngl 99`: 모든 모델 레이어를 GPU(VRAM)에 오프로드
- `-t 14`: 물리 코어 수(14)에 맞춘 CPU 스레드 수
- `-fa on`: Flash Attention 활성화 (VRAM 절감 및 속도 향상)
- `-ctk q8_0 -ctv q8_0`: KV 캐시 8비트 양자화 (8GB VRAM 여유 확보)
- `--jinja`: 모델 내장 채팅 템플릿(Qwen3.5 thinking 포맷 포함) 지원
- `GPU_MONITOR=1` / `GPU_MONITOR_INTERVAL=5`: 실행 중 터미널에 5초마다 GPU 상태 출력 (`GPU_MONITOR=0`으로 비활성화 가능)

### 4-2. 환경변수로 설정 변경 (다른 모델/포트 재사용)
```bash
PORT=8081 CTX_SIZE=8192 MODEL_PATH=./models/llm/another-model.gguf ./scripts/start-llm.sh
```

### 4-3. 헬스체크
```bash
curl http://127.0.0.1:8080/health
# 정상 시: {"status":"ok"}
```

---

## 5. LLM Python 테스트 및 사용 예시

### 5-1. 내장 테스트 스크립트 실행 (추가 패키지 설치 불필요)
```bash
# 기본 질문 ("한국 수도가 어디야") - Thinking 모드 ON
python3 ./tests/test_inference.py

# Thinking 모드 OFF (빠른 단답형 응답)
python3 ./tests/test_inference.py --no-think "한국 수도가 어디야"

# 원하는 질문 지정
python3 ./tests/test_inference.py "파이썬으로 피보나치 함수 짜줘"
```

### 5-2. OpenAI 호환 API 직접 호출 (Python `openai` SDK 사용 시)
```python
from openai import OpenAI

client = OpenAI(
    base_url="http://127.0.0.1:8080/v1",
    api_key="not-needed",
)

resp = client.chat.completions.create(
    model="qwen3.5-9b",
    messages=[{"role": "user", "content": "한국 수도가 어디야"}],
    extra_body={"chat_template_kwargs": {"enable_thinking": False}},
)
print(resp.choices[0].message.content)
```

---

## 6. LLM 실측 테스트 결과

- **테스트 질문**: `"한국 수도가 어디야"`
- **모델 응답**: `한국의 수도는 서울입니다.`
- **VRAM 사용량**: `6,784 MiB / 8,192 MiB` (약 1.4 GiB 여유, 전체 GPU 오프로드 성공)
- **GPU 온도**: 35~36°C
- **토큰 생성 속도**: **약 48.0 ~ 48.6 tok/s** (Thinking OFF 시 총 0.37초)
- **참고 사항**:
  - 서버 최초 기동 후 첫 번째 요청은 CUDA 커널 초기화(PTX JIT)로 인해 프롬프트 처리에 수십 초가 걸릴 수 있으며, 두 번째 요청부터는 프롬프트 처리가 수십 ms 수준으로 즉시 응답합니다.
  - Qwen3.5 계열 모델은 기본적으로 추론 과정(`reasoning_content`)을 먼저 생성하므로, `max_tokens`를 넉넉히(예: `1024` 이상) 주거나 빠른 단답이 필요할 때 `chat_template_kwargs.enable_thinking: false` 옵션을 사용하는 것이 좋습니다.
  - 모델 내부의 MTP(`blk.32`) 텐서는 현재 `llama.cpp`에서 자동으로 무시(`ignoring`)되며 추론 품질과 속도에는 문제가 없습니다.

---

## 7. 이미지 생성(Diffusion) 추론 서버 구축 (`stable-diffusion.cpp` / Qwen-Image-2.1)

`stable-diffusion.cpp`의 공식 Ubuntu 26.04 Vulkan GPU 빌드를 사용하여 **Qwen-Image-2.1 GGUF** 모델을 OpenAI 호환 이미지 생성 API(`/v1/images/generations`) 및 이미지 편집 API(`/v1/images/edits`)로 서빙합니다.

> **VRAM 주의**: RTX 2060 SUPER는 VRAM이 8GB이므로 LLM 서버(`./scripts/start-llm.sh`)와 이미지 서버(`./scripts/start-image.sh`)를 동시에 실행하지 않고 필요에 따라 하나씩 실행하는 것을 권장합니다. 통합 PWA 서버(`./scripts/start.sh`)를 사용하면 Exclusive 모드에서 자동으로 전환됩니다.

### 7-1. `stable-diffusion.cpp` (Ubuntu 26.04 Vulkan) 설치

```bash
mkdir -p ./runtime/sd
cd ./runtime/sd

curl -fL -o sd-vulkan.zip \
  "https://github.com/leejet/stable-diffusion.cpp/releases/download/master-1141-e637c7b/sd-master-e637c7b-bin-Linux-Ubuntu-26.04-x86_64-vulkan.zip"

unzip -o sd-vulkan.zip
rm -f sd-vulkan.zip
cd ..
```

### 7-2. Qwen-Image-2.1 구성 파일 다운로드

Qwen-Image-2.1 GGUF 실행에는 **Diffusion 모델 + Qwen-Image-2.1 전용 VAE + Qwen3-VL-8B 텍스트 인코더 (+ 편집용 비전 프로젝터 `mmproj`)** 파일이 필요합니다.

```bash
mkdir -p ./models/image/qwen-image-2.1-Q4_K_M

# 1) Diffusion Transformer (Q4_K_M GGUF, 4.16 GiB)
curl -fL -C - \
  -o ./models/image/qwen-image-2.1-Q4_K_M/qwen-image-2.1-step90000-Q4_K_M.gguf \
  "https://huggingface.co/chatrlabs/Qwen-Image-2.1-Uncensored-Omni-Quantized/resolve/main/qwen-image-2.1-step90000-Q4_K_M.gguf"

# 2) Qwen-Image-2.1 전용 VAE (BF16, 644 MiB)
curl -fL -C - \
  -o ./models/image/qwen-image-2.1-Q4_K_M/qwen_image_2.1_vae_bf16.safetensors \
  "https://huggingface.co/Comfy-Org/Qwen-Image-2.1/resolve/main/vae/qwen_image_2.1_vae_bf16.safetensors"

# 3) Text Encoder (Qwen3-VL-8B-Instruct Q4_K_M GGUF, 4.68 GiB)
curl -fL -C - \
  -o ./models/image/qwen-image-2.1-Q4_K_M/Qwen3VL-8B-Instruct-Q4_K_M.gguf \
  "https://huggingface.co/Qwen/Qwen3-VL-8B-Instruct-GGUF/resolve/main/Qwen3VL-8B-Instruct-Q4_K_M.gguf"

# 4) Vision Projector (참조 이미지 편집용, 718 MiB)
curl -fL -C - \
  -o ./models/image/qwen-image-2.1-Q4_K_M/mmproj-Qwen3VL-8B-Instruct-Q8_0.gguf \
  "https://huggingface.co/Qwen/Qwen3-VL-8B-Instruct-GGUF/resolve/main/mmproj-Qwen3VL-8B-Instruct-Q8_0.gguf"
```

### 7-3. 이미지 서버 실행 (`512x512` 기본 설정)

```bash
./scripts/start-image.sh
```

`scripts/start-image.sh` 주요 옵션:
- `--listen-ip 0.0.0.0 --listen-port 8081`: OpenAI 호환 API (`/v1/images/generations`, `/v1/images/edits`) 및 내장 Web UI (`http://<PC_IP>:8081/`)
- `-W 512 -H 512`: 기본 해상도 `512 x 512` (Qwen-Image-2.1은 32의 배수 해상도 사용)
- `--steps 20 --cfg-scale 5.0 --sampling-method euler -n " "`: 기본 생성 파라미터 (고품질이 필요하면 `STEPS=35`로 상향 가능)
- `--offload-to-cpu --flash-attn off,diffusion=on --vae-tiling`: 8GB VRAM 환경에서 OOM 없이 안정적으로 실행하기 위한 메모리 최적화 옵션
- `GPU_MONITOR=1` / `GPU_MONITOR_INTERVAL=5`: 실행 중 터미널에 주기적 GPU 상태 출력

### 7-4. Python 테스트 및 실측 결과

```bash
# 텍스트→이미지 생성 테스트 (512x512)
python3 ./tests/test_image_inference.py --no-input -o ./data/outputs/output_seoul.png "한국 서울 도심 이미지 생성해줘"

# 참조 이미지(./tests/input.jpg) 기반 편집 테스트
python3 ./tests/test_image_inference.py -i ./tests/input.jpg -o ./data/outputs/output.png "change cloth"

# 원본 이미지 비율 유지(-s auto)
python3 ./tests/test_image_inference.py -i ./tests/input.jpg -s auto "change outfit to a navy suit"
```

- **텍스트→이미지 테스트**: `"한국 서울 도심 이미지 생성해줘"` -> `./output_seoul.png` (`512 x 512`, `785.3 KB`, `67.77초`)
- **참조 이미지 편집 테스트**: `./input.jpg` + `"change cloth"` -> `./output.png` (`512 x 512`, `506.5 KB`, `62.05초`)
- **VRAM 사용량**: `6,409 MiB / 8,192 MiB` (RTX 2060 SUPER, GPU 온도 36°C)

---

## 8. 터미널 GPU 모니터링 (`scripts/gpu_monitor.py`)

`pynvml`이 설치되어 있으면 `pynvml`을, 없으면 드라이버 내장 `libnvidia-ml.so.1`을 직접 호출해 추가 패키지 없이 GPU 상태(VRAM, GPU/메모리 사용률, 온도, 소비전력)를 터미널에 표시합니다.

```bash
# 1초 간격 실시간 모니터링
python3 ./scripts/gpu_monitor.py

# 현재 상태 1회만 확인
python3 ./scripts/gpu_monitor.py --once
```
