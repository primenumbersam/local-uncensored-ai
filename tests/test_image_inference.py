#!/usr/bin/env python3
"""Test client for the local stable-diffusion.cpp OpenAI-compatible image server.

Supports both:
  - Text-to-image:  POST /v1/images/generations
  - Image editing:  POST /v1/images/edits (with reference image, e.g. input.jpg)
"""

import argparse
import base64
import json
import mimetypes
import os
import sys
import time
import urllib.error
import urllib.request
import uuid

ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT_DIR, "scripts"))

from gpu_monitor import GPUMonitor

BASE_URL = os.environ.get("SD_SERVER_URL", "http://127.0.0.1:8081")
DEFAULT_PROMPT = "change cloth"
DEFAULT_SIZE = "512x1024"
DEFAULT_INPUT = os.path.join(ROOT_DIR, "tests", "input.jpg")
DEFAULT_OUT = os.path.join(ROOT_DIR, "data", "outputs", "test_output.png")


def generate_t2i(
    prompt: str,
    size: str = DEFAULT_SIZE,
    base_url: str = BASE_URL,
) -> tuple[bytes, float]:
    url = f"{base_url.rstrip('/')}/v1/images/generations"
    payload = {
        "prompt": prompt,
        "n": 1,
        "size": size,
        "response_format": "b64_json",
    }
    data = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(
        url,
        data=data,
        headers={"Content-Type": "application/json"},
        method="POST",
    )

    t0 = time.perf_counter()
    with urllib.request.urlopen(req, timeout=600) as resp:
        body = json.loads(resp.read().decode("utf-8"))
    elapsed = time.perf_counter() - t0

    b64_img = body["data"][0]["b64_json"]
    return base64.b64decode(b64_img), elapsed


def _build_multipart(fields: list[tuple[str, str]], files: list[tuple[str, str, bytes, str]]) -> tuple[bytes, str]:
    boundary = f"----sdcppBoundary{uuid.uuid4().hex}"
    chunks: list[bytes] = []

    for name, value in fields:
        chunks.append(f"--{boundary}\r\n".encode("utf-8"))
        chunks.append(f'Content-Disposition: form-data; name="{name}"\r\n\r\n'.encode("utf-8"))
        chunks.append(f"{value}\r\n".encode("utf-8"))

    for field_name, filename, content, content_type in files:
        chunks.append(f"--{boundary}\r\n".encode("utf-8"))
        chunks.append(
            f'Content-Disposition: form-data; name="{field_name}"; filename="{filename}"\r\n'.encode("utf-8")
        )
        chunks.append(f"Content-Type: {content_type}\r\n\r\n".encode("utf-8"))
        chunks.append(content)
        chunks.append(b"\r\n")

    chunks.append(f"--{boundary}--\r\n".encode("utf-8"))
    return b"".join(chunks), f"multipart/form-data; boundary={boundary}"


def generate_edit(
    prompt: str,
    input_path: str,
    size: str = DEFAULT_SIZE,
    base_url: str = BASE_URL,
) -> tuple[bytes, float]:
    url = f"{base_url.rstrip('/')}/v1/images/edits"
    with open(input_path, "rb") as f:
        img_data = f.read()

    mime_type = mimetypes.guess_type(input_path)[0] or "application/octet-stream"
    fields = [
        ("prompt", prompt),
        ("n", "1"),
        ("output_format", "png"),
    ]
    if size and size.lower() != "auto":
        fields.append(("size", size))

    body_bytes, content_type = _build_multipart(
        fields=fields,
        files=[("image[]", os.path.basename(input_path), img_data, mime_type)],
    )

    req = urllib.request.Request(
        url,
        data=body_bytes,
        headers={"Content-Type": content_type},
        method="POST",
    )

    t0 = time.perf_counter()
    with urllib.request.urlopen(req, timeout=600) as resp:
        body = json.loads(resp.read().decode("utf-8"))
    elapsed = time.perf_counter() - t0

    b64_img = body["data"][0]["b64_json"]
    return base64.b64decode(b64_img), elapsed


def main() -> None:
    parser = argparse.ArgumentParser(description="Qwen-Image-2.1 local sd-server test client")
    parser.add_argument("prompt", nargs="*", help="Generation / editing prompt")
    parser.add_argument(
        "-i",
        "--input",
        dest="input_path",
        default=os.environ.get("INPUT_IMAGE", DEFAULT_INPUT),
        help=f"Reference image path for editing (default: {DEFAULT_INPUT})",
    )
    parser.add_argument(
        "--no-input",
        action="store_true",
        help="Disable reference image and run text-to-image (/v1/images/generations)",
    )
    parser.add_argument(
        "-s",
        "--size",
        default=os.environ.get("IMAGE_SIZE", DEFAULT_SIZE),
        help=f"Output size WIDTHxHEIGHT or 'auto' to match input image (default: {DEFAULT_SIZE})",
    )
    parser.add_argument(
        "-o",
        "--output",
        default=os.environ.get("OUTPUT_PATH", DEFAULT_OUT),
        help=f"Output PNG path (default: {DEFAULT_OUT})",
    )
    args = parser.parse_args()

    prompt = " ".join(args.prompt).strip() if args.prompt else DEFAULT_PROMPT
    use_edit = (not args.no_input) and bool(args.input_path) and os.path.isfile(args.input_path)

    print(f"[모드]     {'이미지 편집 (/v1/images/edits)' if use_edit else '텍스트→이미지 (/v1/images/generations)'}")
    if use_edit:
        print(f"[참조이미지] {args.input_path}")
    print(f"[프롬프트] {prompt}")
    print(f"[해상도]   {args.size}")
    print("-" * 50)
    print("이미지 생성 중... (8GB VRAM CPU 오프로드 모드에서는 수십 초~1분 이상 소요될 수 있습니다)")

    try:
        with GPUMonitor(interval=5.0) as gpu_mon:
            if use_edit:
                img_bytes, elapsed = generate_edit(prompt, args.input_path, size=args.size)
            else:
                img_bytes, elapsed = generate_t2i(prompt, size=args.size)
    except urllib.error.HTTPError as e:
        err_body = e.read().decode("utf-8", errors="replace")
        print(f"[오류] HTTP {e.code}: {err_body}", file=sys.stderr)
        sys.exit(1)
    except urllib.error.URLError as e:
        print(f"[오류] 이미지 서버에 연결할 수 없습니다 ({BASE_URL}): {e}", file=sys.stderr)
        print("먼저 ./scripts/start-image.sh 로 서버를 실행했는지 확인하세요.", file=sys.stderr)
        sys.exit(1)

    with open(args.output, "wb") as f:
        f.write(img_bytes)

    print(f"[완료] 저장 위치: {args.output}")
    print(f"[통계] 파일 크기: {len(img_bytes) / 1024:.1f} KB | 소요 시간: {elapsed:.2f}s")
    gpu_mon.print_summary()


if __name__ == "__main__":
    main()
