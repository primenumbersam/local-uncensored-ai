# Local Uncensored AI

![image](cover.webp)

Linux + NVIDIA GPU 호스트에서 로컬 LLM과 이미지 생성/편집 모델을 실행하고, **Tailscale VPN**을 통해 모바일 및 다른 PC의 웹 브라우저에서 **PWA(Progressive Web App)** 로 안전하게 사용하는 프라이빗 AI 추론 스튜디오.

UI 디자인 및 테마 시스템은 [Portable-Local-Studio](https://github.com/techjarves/Portable-Local-Studio) (MIT)를 참고함. Linux + NVIDIA 전용으로 경량화하고, 멀티파일 이미지 모델 지원과 Tailscale PWA 원격 접속을 추가함.

---

## 1. 모델 목록 (Model Registry)

> 기준 환경: **RTX 2060 SUPER (8 GB VRAM)** / **31 GiB RAM** (`llama.cpp` CUDA + `stable-diffusion.cpp` Vulkan)  
> 새로운 모델을 테스트할 때마다 이 표에 상태와 메모를 업데이트합니다.

### Text (LLM — `models/llm/`)

| 모델명 | 포맷 / 크기 | 특징 | 상태 |
| :--- | :--- | :--- | :--- |
| `Qwen3.5-9B-The-Defiant-Fable-Uncnr-Heretic-NEO-MAX-MTP` | `Q4_K_M` (6.50 GiB) | Uncensored / Thinking 지원, `-ngl 99` 기준 ~47 tok/s | ✅ 검증 완료 |
| `Huihui-gemma-4-E4B-it-abliterated` | `Q4_K_M` (4.96 GiB) | Gemma 4 계열 Abliterated, VRAM 피크 4098 MiB, ~58.5 tok/s | ✅ 검증 완료 |

### Image (Diffusion — `models/image/`)

| 모델명 | 구성 / 크기 | 지원 기능 | 상태 |
| :--- | :--- | :--- | :--- |
| `qwen-image-2.1-Q4_K_M` | 멀티파일 (`Q4_K_M`, 총 ~10.2 GiB) | T2I + I2I(편집), `--offload-to-cpu --vae-tiling` | ✅ 검증 완료 |
| `flux2-klein-9b-Q4_K_M` | 멀티파일 (`Q4_K_M`, 총 ~10.3 GiB: DiT 5.28G + Qwen3-8B 4.68G + VAE 321M) | T2I + I2I(편집), 4 step/CFG 1.0, 512x512 ~24.6s (VRAM 6916 MiB) | ✅ 검증 완료 |
| `Z-Image-Turbo` (6B) *(후보)* | 멀티파일 (`Q4_K_M` GGUF + Qwen3-4B TE + VAE) | ~8 step 고속 T2I, `sd-server` 네이티브 지원 | 🟡 대안 후보 |

---

## 2. 구현된 기능 (Phase 1)

- **LLM 채팅 (`/v1/chat/completions` 스트리밍)**:
  - `llama.cpp` CUDA 기반 고속 GGUF 추론
  - Thinking(`reasoning_content`) 접이식 표시 및 ON/OFF 토글
  - 대화 히스토리 서버 저장 (`data/chats/`) 및 마크다운/코드/KaTeX 수식 렌더링
- **이미지 생성 및 편집 (`sd-server`)**:
  - **Text-to-Image (T2I)** 및 **참조 이미지 편집 (I2I, `/v1/images/edits`)** 지원
  - **단일 파일 모델**(`.safetensors`, `.gguf`, `.ckpt`)과 **멀티파일 모델**(Qwen-Image, Flux, Z-Image, SD3.5, HiDream 등 `--diffusion-model`, `--vae`, `--llm`, `--llm_vision`, `--clip_l`, `--clip_g`, `--t5xxl`) 모두 지원
  - `data/outputs/` 갤러리 저장, 확대 보기, 다운로드, 원클릭 재편집("Edit this image")
- **VRAM 자동 관리**:
  - **Exclusive 모드 (기본, 8GB GPU 권장)**: LLM ↔ 이미지 전환 시 기존 백엔드를 자동 종료해 OOM 방지
  - **Concurrent 모드 (옵션, 16GB+ GPU용)**: LLM과 이미지 서버 동시 상주
- **실시간 GPU 모니터링 & PWA**:
  - 상단 상태바에서 실시간 VRAM, GPU 사용률, 온도, 소비전력 확인
  - `manifest.webmanifest` + Service Worker + 모바일 하단 탭 네비게이션 + 8종 테마

---

## 3. 폴더 구조

```text
local-uncensored-ai/
├── README.md                    # 프로젝트 개요, 사용법, 로드맵
├── INFERENCE_SERVER_SETUP.md    # 하드웨어/엔진 상세 구축 가이드
├── web/                         # Vite + React PWA 프론트엔드
├── server/                      # Linux 전용 Node.js 통합 게이트웨이 (포트 3000)
├── runtime/
│   ├── llama/                   # llama.cpp CUDA 바이너리 + 런타임(.so)
│   └── sd/                      # stable-diffusion.cpp Vulkan/CUDA 바이너리
├── models/
│   ├── llm/                     # GGUF LLM 모델 파일
│   └── image/                   # 단일 파일 또는 멀티파일(model.json) 이미지 모델 폴더
├── data/                        # 런타임 데이터 (chats/, outputs/, settings.json)
├── scripts/
│   ├── install.sh               # Linux + NVIDIA 원클릭 설치/빌드
│   ├── setup-tailscale.sh       # Tailscale VPN HTTPS(Serve) PWA 설정
│   ├── start.sh                 # 통합 PWA + 게이트웨이 실행 (포트 3000)
│   ├── start-llm.sh             # LLM 단독 실행 스크립트 (포트 8080)
│   ├── start-image.sh           # 이미지 서버 단독 실행 스크립트 (포트 8081)
│   └── gpu_monitor.py           # 터미널 NVML GPU 모니터
└── tests/
    ├── test_inference.py        # LLM CLI 테스트
    └── test_image_inference.py  # 이미지 생성/편집 CLI 테스트
```

---

## 4. 빠른 시작 (Quick Start)

### 4-1. 신규 Linux + NVIDIA PC 설치
```bash
./scripts/install.sh
```
> 이미 `runtime/`과 `models/`가 준비되어 있다면 `cd web && npm install && npm run build`만 실행하면 됩니다.

### 4-2. 통합 서버 실행 (로컬 접속)
```bash
./scripts/start.sh
```
브라우저에서 `http://127.0.0.1:3000` (또는 `http://<PC_LAN_IP>:3000`)으로 접속합니다.

### 4-3. Tailscale VPN 원격 접속 & 모바일/PC PWA 설치
1. 호스트 PC에서 Tailscale Serve 설정(Tailnet 내부 전용 유효 HTTPS 자동 발급):
   ```bash
   ./scripts/setup-tailscale.sh
   ```
2. 출력된 `https://<pc-hostname>.<tailnet>.ts.net` 주소를 Tailscale이 켜진 모바일/노트북 브라우저에서 엽니다.
3. 브라우저 메뉴에서 **"홈 화면에 추가(Add to Home Screen)"** 또는 **"앱 설치(Install App)"** 를 선택하면 네이티브 앱처럼 PWA로 사용할 수 있습니다.

---

## 5. 모델 추가 방법

### LLM 추가
`models/llm/` 폴더에 `.gguf` 파일을 넣으면 **Models** 탭과 **Chat** 모델 선택 목록에 자동으로 나타납니다.

### 이미지 모델 추가 (단일 파일 / 멀티파일)
- **단일 체크포인트** (SD 1.5, SDXL 등): `.safetensors` / `.gguf` / `.ckpt` 파일을 `models/image/` 바로 아래에 둡니다.
- **멀티파일 모델** (Qwen-Image, Flux, Z-Image, SD3.5 등): `models/image/<모델명>/` 폴더를 만들고 파일과 함께 `model.json`을 작성합니다(`model.json`이 없어도 파일명 패턴으로 자동 감지됩니다).

예시 (`models/image/qwen-image-2.1-Q4_K_M/model.json`):
```json
{
  "name": "Qwen-Image 2.1 (Q4_K_M)",
  "type": "multi-file",
  "capabilities": ["t2i", "i2i"],
  "files": {
    "diffusion_model": "qwen-image-2.1-step90000-Q4_K_M.gguf",
    "vae": "qwen_image_2.1_vae_bf16.safetensors",
    "llm": "Qwen3VL-8B-Instruct-Q4_K_M.gguf",
    "llm_vision": "mmproj-Qwen3VL-8B-Instruct-Q8_0.gguf"
  },
  "defaults": {
    "width": 512,
    "height": 512,
    "steps": 20,
    "cfg_scale": 5.0,
    "sampler": "euler",
    "negative_prompt": " "
  },
  "extra_args": ["--offload-to-cpu", "--flash-attn", "off,diffusion=on", "--vae-tiling"]
}
```

---

## 6. 향후 로드맵 (Roadmap)

- **Phase 2 — Speech-to-Speech (음성 대화 모드)**:
  - Siri처럼 사용자가 마이크로 말하면 백엔드에서 음성→텍스트(STT) → LLM 추론 → 텍스트→음성(TTS) 파이프라인을 **중간 텍스트 노출 없이** 비공개로 처리하여 바로 음성으로 응답하는 실시간 보이스 인터랙션 기능 추가 예정.
- **Lubuntu Minimal 원클릭 설치 및 상시 운영 환경 구축**:
  - 사용자에게는 Lubuntu Minimal OS(+ Chrome) 설치까지만 안내하고, 이후 터미널에서 설치 스크립트 1회 실행으로 모든 의존 패키지·런타임·PWA 빌드가 자동 완료되도록 구성.
  - 설치 스크립트 내 Lubuntu Minimal 필수 설정 자동화 포함:
    - PC 본체 절전(Suspend/Hibernate) 비활성화 (`sleep.target`/`suspend.target` 마스킹, 모니터 끄기는 유지해 화면 잠금·오프 상태에서도 원격 접속 유지).
    - `systemd` 서비스 자동 등록(`video`/`render` 그룹 권한 포함)으로 OS GUI 잠금/로그오프 상태에서도 백그라운드 서버 상시 가동.
  - 설치 완료 후 PWA 서버 실행 명령만 안내하고, Tailscale VPN 연결은 별도 가이드로 분리 제공.
- **기타**:
  - 모바일 음성 입력 및 WebSocket 기반 실시간 GPU/진행률 스트리밍 고도화.
