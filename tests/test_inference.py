#!/usr/bin/env python3
"""Test client for the local llama.cpp OpenAI-compatible inference server."""

import json
import os
import sys
import time
import urllib.error
import urllib.request

ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT_DIR, "scripts"))

from gpu_monitor import GPUMonitor

API_URL = "http://127.0.0.1:8080/v1/chat/completions"
DEFAULT_PROMPT = "한국 수도가 어디야"


def ask(
    prompt: str,
    api_url: str = API_URL,
    max_tokens: int = 1024,
    enable_thinking: bool = True,
) -> dict:
    payload = {
        "model": "qwen3.5-9b",
        "messages": [
            {"role": "system", "content": "You are a helpful AI assistant. Answer clearly and concisely in Korean."},
            {"role": "user", "content": prompt},
        ],
        "temperature": 0.7,
        "max_tokens": max_tokens,
        "chat_template_kwargs": {"enable_thinking": enable_thinking},
    }
    data = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(
        api_url,
        data=data,
        headers={"Content-Type": "application/json"},
        method="POST",
    )

    t0 = time.perf_counter()
    with urllib.request.urlopen(req, timeout=180) as resp:
        body = json.loads(resp.read().decode("utf-8"))
    elapsed = time.perf_counter() - t0
    body["_elapsed_sec"] = elapsed
    return body


def main() -> None:
    args = sys.argv[1:]
    enable_thinking = True
    if "--no-think" in args:
        enable_thinking = False
        args = [a for a in args if a != "--no-think"]

    prompt = " ".join(args).strip() if args else DEFAULT_PROMPT
    mode_label = "Thinking ON" if enable_thinking else "Thinking OFF"
    print(f"[질문] {prompt} ({mode_label})")
    print("-" * 50)

    try:
        with GPUMonitor(interval=5.0) as gpu_mon:
            result = ask(prompt, enable_thinking=enable_thinking)
    except urllib.error.URLError as e:
        print(f"[오류] 서버에 연결할 수 없습니다 ({API_URL}): {e}", file=sys.stderr)
        print("먼저 ./scripts/start-llm.sh 로 서버를 실행했는지 확인하세요.", file=sys.stderr)
        sys.exit(1)

    choice = result["choices"][0]["message"]
    content = (choice.get("content") or "").strip()
    reasoning = (choice.get("reasoning_content") or "").strip()

    if reasoning:
        print("[추론 과정 (reasoning_content)]")
        print(reasoning)
        print("-" * 50)

    print("[답변]")
    print(content)
    print("-" * 50)

    usage = result.get("usage", {})
    timings = result.get("timings", {})
    print(
        f"[통계] 소요 시간: {result['_elapsed_sec']:.2f}s | "
        f"프롬프트 토큰: {usage.get('prompt_tokens', 'N/A')} | "
        f"생성 토큰: {usage.get('completion_tokens', 'N/A')}"
    )
    if timings:
        tps = timings.get("predicted_per_second")
        ptps = timings.get("prompt_per_second")
        if tps is not None:
            print(f"[속도] 프롬프트 처리: {ptps:.2f} tok/s | 토큰 생성: {tps:.2f} tok/s")
    gpu_mon.print_summary()


if __name__ == "__main__":
    main()
