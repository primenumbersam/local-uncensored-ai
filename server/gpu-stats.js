"use strict";

const { execFile } = require("child_process");

const CACHE_TTL_MS = 1500;
let cachedStats = null;
let cachedAt = 0;

function parseNum(val) {
  const num = parseFloat(String(val || "").trim());
  return Number.isFinite(num) ? num : null;
}

function queryNvidiaSmi() {
  return new Promise((resolve) => {
    execFile(
      "nvidia-smi",
      [
        "--query-gpu=name,memory.used,memory.total,utilization.gpu,utilization.memory,temperature.gpu,power.draw,power.limit",
        "--format=csv,noheader,nounits",
      ],
      { timeout: 2500 },
      (err, stdout) => {
        if (err || !stdout) {
          resolve({ available: false, error: err ? err.message : "No GPU output" });
          return;
        }
        const firstLine = stdout.trim().split("\n")[0];
        if (!firstLine) {
          resolve({ available: false, error: "Empty nvidia-smi output" });
          return;
        }
        const parts = firstLine.split(",").map((s) => s.trim());
        if (parts.length < 6) {
          resolve({ available: false, error: "Unexpected nvidia-smi format" });
          return;
        }
        const memUsedMiB = parseNum(parts[1]) || 0;
        const memTotalMiB = parseNum(parts[2]) || 0;
        const memPct = memTotalMiB > 0 ? Math.round((memUsedMiB / memTotalMiB) * 1000) / 10 : 0;
        resolve({
          available: true,
          name: parts[0],
          memUsedMiB,
          memTotalMiB,
          memPct,
          gpuUtil: parseNum(parts[3]) || 0,
          memUtil: parseNum(parts[4]) || 0,
          tempC: parseNum(parts[5]) || 0,
          powerW: parseNum(parts[6]),
          powerLimitW: parseNum(parts[7]),
        });
      }
    );
  });
}

async function getGpuStats() {
  const now = Date.now();
  if (cachedStats && now - cachedAt < CACHE_TTL_MS) {
    return cachedStats;
  }
  cachedStats = await queryNvidiaSmi();
  cachedAt = Date.now();
  return cachedStats;
}

module.exports = { getGpuStats };
