#!/usr/bin/env python3
"""Lightweight NVML-based GPU monitor for terminal output.

Uses `pynvml` if installed, otherwise binds `libnvidia-ml.so.1` directly via ctypes
(no external pip dependencies required).

Usage:
  - As a library (context manager):
      from gpu_monitor import GPUMonitor
      with GPUMonitor(interval=1.0) as mon:
          ...
      mon.print_summary()

  - Standalone CLI:
      python3 gpu_monitor.py                # live 1s refresh
      python3 gpu_monitor.py --once         # single snapshot
      python3 gpu_monitor.py --log -i 5     # timestamped periodic log lines (for server scripts)
"""

from __future__ import annotations

import argparse
import ctypes
import signal
import sys
import threading
import time
from dataclasses import dataclass
from datetime import datetime


@dataclass
class GPUStats:
    name: str
    mem_used_mib: float
    mem_total_mib: float
    gpu_util: int
    mem_util: int
    temp_c: int
    power_w: float | None
    power_limit_w: float | None

    @property
    def mem_pct(self) -> float:
        return (self.mem_used_mib / self.mem_total_mib * 100.0) if self.mem_total_mib else 0.0

    def format_line(self, prefix: str = "[GPU]") -> str:
        power_str = ""
        if self.power_w is not None:
            if self.power_limit_w:
                power_str = f" | Power: {self.power_w:5.1f}/{self.power_limit_w:.0f}W"
            else:
                power_str = f" | Power: {self.power_w:5.1f}W"
        return (
            f"{prefix} {self.name} | "
            f"VRAM: {self.mem_used_mib:6.0f}/{self.mem_total_mib:.0f} MiB ({self.mem_pct:4.1f}%) | "
            f"GPU: {self.gpu_util:3d}% | MemBW: {self.mem_util:3d}% | "
            f"Temp: {self.temp_c:2d}°C{power_str}"
        )


class _NvmlMemory(ctypes.Structure):
    _fields_ = [
        ("total", ctypes.c_ulonglong),
        ("free", ctypes.c_ulonglong),
        ("used", ctypes.c_ulonglong),
    ]


class _NvmlUtilization(ctypes.Structure):
    _fields_ = [
        ("gpu", ctypes.c_uint),
        ("memory", ctypes.c_uint),
    ]


class _NVMLBackend:
    """Direct NVML reader using pynvml if available, else ctypes -> libnvidia-ml.so.1."""

    def __init__(self, device_index: int = 0) -> None:
        self.device_index = device_index
        self._mode: str | None = None
        self._pynvml = None
        self._lib = None
        self._handle = None
        self._name = "Unknown GPU"
        self._power_limit_w: float | None = None
        self._init()

    def _init(self) -> None:
        # 1) Try pynvml if installed
        try:
            import pynvml  # type: ignore

            pynvml.nvmlInit()
            handle = pynvml.nvmlDeviceGetHandleByIndex(self.device_index)
            name = pynvml.nvmlDeviceGetName(handle)
            if isinstance(name, bytes):
                name = name.decode("utf-8", errors="replace")
            self._pynvml = pynvml
            self._handle = handle
            self._name = name.replace("NVIDIA GeForce ", "")
            try:
                self._power_limit_w = pynvml.nvmlDeviceGetEnforcedPowerLimit(handle) / 1000.0
            except Exception:
                self._power_limit_w = None
            self._mode = "pynvml"
            return
        except Exception:
            pass

        # 2) Bind libnvidia-ml.so.1 directly via ctypes (same NVML C API as pynvml)
        for lib_name in ("libnvidia-ml.so.1", "libnvidia-ml.so"):
            try:
                lib = ctypes.CDLL(lib_name)
                if lib.nvmlInit_v2() != 0:
                    continue
                handle = ctypes.c_void_p()
                if lib.nvmlDeviceGetHandleByIndex_v2(ctypes.c_uint(self.device_index), ctypes.byref(handle)) != 0:
                    lib.nvmlShutdown()
                    continue
                name_buf = ctypes.create_string_buffer(96)
                if lib.nvmlDeviceGetName(handle, name_buf, ctypes.c_uint(96)) == 0:
                    self._name = name_buf.value.decode("utf-8", errors="replace").replace("NVIDIA GeForce ", "")
                limit_mw = ctypes.c_uint()
                if lib.nvmlDeviceGetEnforcedPowerLimit(handle, ctypes.byref(limit_mw)) == 0:
                    self._power_limit_w = limit_mw.value / 1000.0
                self._lib = lib
                self._handle = handle
                self._mode = "ctypes"
                return
            except OSError:
                continue

    @property
    def available(self) -> bool:
        return self._mode is not None

    def read(self) -> GPUStats | None:
        if not self.available:
            return None

        if self._mode == "pynvml":
            p = self._pynvml
            h = self._handle
            mem = p.nvmlDeviceGetMemoryInfo(h)
            util = p.nvmlDeviceGetUtilizationRates(h)
            temp = p.nvmlDeviceGetTemperature(h, p.NVML_TEMPERATURE_GPU)
            try:
                power_w = p.nvmlDeviceGetPowerUsage(h) / 1000.0
            except Exception:
                power_w = None
            return GPUStats(
                name=self._name,
                mem_used_mib=mem.used / (1024 * 1024),
                mem_total_mib=mem.total / (1024 * 1024),
                gpu_util=int(util.gpu),
                mem_util=int(util.memory),
                temp_c=int(temp),
                power_w=power_w,
                power_limit_w=self._power_limit_w,
            )

        # ctypes mode
        lib = self._lib
        h = self._handle
        mem = _NvmlMemory()
        util = _NvmlUtilization()
        temp = ctypes.c_uint()
        power_mw = ctypes.c_uint()

        if lib.nvmlDeviceGetMemoryInfo(h, ctypes.byref(mem)) != 0:
            return None
        if lib.nvmlDeviceGetUtilizationRates(h, ctypes.byref(util)) != 0:
            util.gpu = 0
            util.memory = 0
        if lib.nvmlDeviceGetTemperature(h, ctypes.c_uint(0), ctypes.byref(temp)) != 0:
            temp.value = 0
        power_w = (power_mw.value / 1000.0) if lib.nvmlDeviceGetPowerUsage(h, ctypes.byref(power_mw)) == 0 else None

        return GPUStats(
            name=self._name,
            mem_used_mib=mem.used / (1024 * 1024),
            mem_total_mib=mem.total / (1024 * 1024),
            gpu_util=int(util.gpu),
            mem_util=int(util.memory),
            temp_c=int(temp.value),
            power_w=power_w,
            power_limit_w=self._power_limit_w,
        )

    def close(self) -> None:
        if self._mode == "pynvml" and self._pynvml is not None:
            try:
                self._pynvml.nvmlShutdown()
            except Exception:
                pass
        elif self._mode == "ctypes" and self._lib is not None:
            try:
                self._lib.nvmlShutdown()
            except Exception:
                pass
        self._mode = None


class GPUMonitor:
    """Background terminal GPU monitor with peak tracking."""

    def __init__(
        self,
        interval: float = 1.0,
        device_index: int = 0,
        log_mode: bool = False,
        stream=None,
    ) -> None:
        self.interval = max(0.2, interval)
        self.device_index = device_index
        self.stream = stream or sys.stderr
        self.is_tty = hasattr(self.stream, "isatty") and self.stream.isatty()
        self.log_mode = log_mode or (not self.is_tty)

        self._backend = _NVMLBackend(device_index=device_index)
        self._stop_event = threading.Event()
        self._thread: threading.Thread | None = None
        self._last_len = 0

        self.samples = 0
        self.peak_vram_mib = 0.0
        self.total_vram_mib = 0.0
        self.peak_gpu_util = 0
        self.peak_temp_c = 0
        self.peak_power_w = 0.0

    def _record(self, stats: GPUStats) -> None:
        self.samples += 1
        self.total_vram_mib = stats.mem_total_mib
        if stats.mem_used_mib > self.peak_vram_mib:
            self.peak_vram_mib = stats.mem_used_mib
        if stats.gpu_util > self.peak_gpu_util:
            self.peak_gpu_util = stats.gpu_util
        if stats.temp_c > self.peak_temp_c:
            self.peak_temp_c = stats.temp_c
        if stats.power_w is not None and stats.power_w > self.peak_power_w:
            self.peak_power_w = stats.power_w

    def _emit(self, stats: GPUStats) -> None:
        if self.log_mode:
            ts = datetime.now().strftime("%H:%M:%S")
            line = stats.format_line(prefix=f"[GPU {ts}]")
            self.stream.write(line + "\n")
            self.stream.flush()
        else:
            line = stats.format_line(prefix="[GPU]")
            pad = max(0, self._last_len - len(line))
            self.stream.write("\r" + line + (" " * pad))
            self.stream.flush()
            self._last_len = len(line)

    def _loop(self) -> None:
        while not self._stop_event.is_set():
            stats = self._backend.read()
            if stats is not None:
                self._record(stats)
                self._emit(stats)
            self._stop_event.wait(self.interval)

    def start(self) -> None:
        if not self._backend.available:
            return
        self._stop_event.clear()
        self._thread = threading.Thread(target=self._loop, daemon=True)
        self._thread.start()

    def stop(self) -> None:
        if not self._backend.available:
            return
        self._stop_event.set()
        if self._thread is not None:
            self._thread.join(timeout=2.0)
            self._thread = None
        if not self.log_mode and self._last_len > 0:
            self.stream.write("\n")
            self.stream.flush()
            self._last_len = 0
        self._backend.close()

    def print_summary(self) -> None:
        if self.samples == 0:
            return
        pct = (self.peak_vram_mib / self.total_vram_mib * 100.0) if self.total_vram_mib else 0.0
        power_part = f" | Peak Power: {self.peak_power_w:.1f}W" if self.peak_power_w > 0 else ""
        print(
            f"[GPU 피크] VRAM: {self.peak_vram_mib:.0f}/{self.total_vram_mib:.0f} MiB ({pct:.1f}%) | "
            f"GPU: {self.peak_gpu_util}% | Temp: {self.peak_temp_c}°C{power_part}"
        )

    def __enter__(self) -> "GPUMonitor":
        self.start()
        return self

    def __exit__(self, exc_type, exc_val, exc_tb) -> None:
        self.stop()


def main() -> None:
    parser = argparse.ArgumentParser(description="Terminal NVML GPU monitor")
    parser.add_argument("-i", "--interval", type=float, default=1.0, help="Refresh interval in seconds (default: 1.0)")
    parser.add_argument("-d", "--device", type=int, default=0, help="GPU device index (default: 0)")
    parser.add_argument("--once", action="store_true", help="Print a single GPU snapshot and exit")
    parser.add_argument("--log", action="store_true", help="Print timestamped lines instead of single-line refresh")
    args = parser.parse_args()

    if args.once:
        backend = _NVMLBackend(device_index=args.device)
        stats = backend.read()
        backend.close()
        if stats is None:
            print("[GPU] NVML unavailable", file=sys.stderr)
            sys.exit(1)
        print(stats.format_line())
        return

    mon = GPUMonitor(interval=args.interval, device_index=args.device, log_mode=args.log, stream=sys.stdout)
    stop_flag = threading.Event()

    def _handle_sig(_signum, _frame):
        stop_flag.set()

    signal.signal(signal.SIGINT, _handle_sig)
    signal.signal(signal.SIGTERM, _handle_sig)

    mon.start()
    try:
        while not stop_flag.is_set():
            stop_flag.wait(0.2)
    finally:
        mon.stop()


if __name__ == "__main__":
    main()
