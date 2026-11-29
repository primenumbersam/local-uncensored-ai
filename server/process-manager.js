"use strict";

const fs = require("fs");
const http = require("http");
const path = require("path");
const { spawn } = require("child_process");
const {
  RUNTIME_LLAMA_DIR,
  RUNTIME_SD_DIR,
  LLM_PORT,
  SD_PORT,
  loadSettings,
} = require("./config");
const {
  getLlmModel,
  getImageModel,
  buildSdServerArgs,
} = require("./model-registry");

const READY_TIMEOUT_MS = 90000;
const MAX_LOG_LINES = 80;

function createState(port) {
  return {
    status: "stopped", // stopped | starting | ready | error
    modelId: null,
    modelName: null,
    pid: null,
    port,
    error: null,
    startedAt: null,
    logs: [],
    proc: null,
  };
}

const state = {
  llm: createState(LLM_PORT),
  image: createState(SD_PORT),
};

let opLock = Promise.resolve();

function withLock(fn) {
  const next = opLock.then(fn, fn);
  opLock = next.catch(() => {});
  return next;
}

function appendLog(slot, chunk) {
  const lines = String(chunk || "")
    .split(/\r?\n/)
    .map((l) => l.trimEnd())
    .filter(Boolean);
  if (!lines.length) return;
  slot.logs.push(...lines);
  if (slot.logs.length > MAX_LOG_LINES) {
    slot.logs.splice(0, slot.logs.length - MAX_LOG_LINES);
  }
}

function httpGetOk(port, urlPath) {
  return new Promise((resolve) => {
    const req = http.get({ host: "127.0.0.1", port, path: urlPath, timeout: 1500 }, (res) => {
      res.resume();
      resolve(res.statusCode >= 200 && res.statusCode < 300);
    });
    req.on("error", () => resolve(false));
    req.on("timeout", () => {
      req.destroy();
      resolve(false);
    });
  });
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function waitUntilReady(slot, healthPath, timeoutMs = READY_TIMEOUT_MS) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (!slot.proc || slot.status === "stopped" || slot.status === "error") {
      throw new Error(slot.error || "Process exited before becoming ready");
    }
    if (await httpGetOk(slot.port, healthPath)) {
      return;
    }
    await sleep(400);
  }
  throw new Error(`Timed out after ${Math.round(timeoutMs / 1000)}s waiting for ${healthPath}`);
}

function stopSlot(slot) {
  return new Promise((resolve) => {
    const proc = slot.proc;
    if (!proc) {
      slot.status = "stopped";
      slot.modelId = null;
      slot.modelName = null;
      slot.pid = null;
      slot.startedAt = null;
      resolve();
      return;
    }

    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      slot.proc = null;
      slot.status = "stopped";
      slot.modelId = null;
      slot.modelName = null;
      slot.pid = null;
      slot.startedAt = null;
      resolve();
    };

    proc.once("exit", finish);
    try {
      proc.kill("SIGTERM");
    } catch (_) {
      finish();
      return;
    }

    setTimeout(() => {
      if (!settled && slot.proc) {
        try {
          slot.proc.kill("SIGKILL");
        } catch (_) {}
        setTimeout(finish, 400);
      }
    }, 5000);
  });
}

async function loadLlmInternal(modelId) {
  const model = getLlmModel(modelId);
  if (!model) {
    throw new Error(modelId ? `LLM model not found: ${modelId}` : "No GGUF models found in models/llm/");
  }

  if (state.llm.status === "ready" && state.llm.modelId === model.id && state.llm.proc) {
    return getEngineStatus().llm;
  }

  const settings = loadSettings();
  if (settings.vramMode === "exclusive" && state.image.proc) {
    await stopSlot(state.image);
  }
  if (state.llm.proc) {
    await stopSlot(state.llm);
  }

  const binPath = path.join(RUNTIME_LLAMA_DIR, "llama-server");
  if (!fs.existsSync(binPath)) {
    throw new Error(`llama-server binary not found at ${binPath}`);
  }

  const llmCfg = settings.llm || {};
  const args = [
    "-m", model.path,
    "--host", "127.0.0.1",
    "--port", String(LLM_PORT),
    "-c", String(llmCfg.ctxSize || 4096),
    "-ngl", String(llmCfg.gpuLayers ?? 99),
    "-t", String(llmCfg.threads || 8),
    "-fa", llmCfg.flashAttn === false ? "off" : "on",
    "-ctk", String(llmCfg.cacheType || "q8_0"),
    "-ctv", String(llmCfg.cacheType || "q8_0"),
    "--jinja",
  ];

  const slot = state.llm;
  slot.status = "starting";
  slot.modelId = model.id;
  slot.modelName = model.name;
  slot.error = null;
  slot.logs = [];
  slot.startedAt = Date.now();

  const env = {
    ...process.env,
    LD_LIBRARY_PATH: `${RUNTIME_LLAMA_DIR}:${process.env.LD_LIBRARY_PATH || ""}`,
  };

  const proc = spawn(binPath, args, { env, stdio: ["ignore", "pipe", "pipe"] });
  slot.proc = proc;
  slot.pid = proc.pid;

  proc.stdout.on("data", (d) => appendLog(slot, d));
  proc.stderr.on("data", (d) => appendLog(slot, d));
  proc.on("exit", (code, sig) => {
    const wasStarting = slot.status === "starting";
    slot.proc = null;
    slot.pid = null;
    if (wasStarting) {
      slot.status = "error";
      slot.error = `llama-server exited prematurely (code=${code}, signal=${sig})`;
    } else if (slot.status !== "stopped") {
      slot.status = "stopped";
      slot.modelId = null;
      slot.modelName = null;
    }
  });

  try {
    await waitUntilReady(slot, "/health");
    slot.status = "ready";
    return getEngineStatus().llm;
  } catch (err) {
    slot.error = err.message;
    await stopSlot(slot);
    slot.status = "error";
    slot.error = err.message;
    throw err;
  }
}

async function loadImageInternal(modelId) {
  const model = getImageModel(modelId);
  if (!model) {
    throw new Error(modelId ? `Image model not found: ${modelId}` : "No image models found in models/image/");
  }

  if (state.image.status === "ready" && state.image.modelId === model.id && state.image.proc) {
    return getEngineStatus().image;
  }

  const settings = loadSettings();
  if (settings.vramMode === "exclusive" && state.llm.proc) {
    await stopSlot(state.llm);
  }
  if (state.image.proc) {
    await stopSlot(state.image);
  }

  const binPath = path.join(RUNTIME_SD_DIR, "sd-server");
  if (!fs.existsSync(binPath)) {
    throw new Error(`sd-server binary not found at ${binPath}`);
  }

  const args = buildSdServerArgs(model, settings, SD_PORT);
  const slot = state.image;
  slot.status = "starting";
  slot.modelId = model.id;
  slot.modelName = model.name;
  slot.error = null;
  slot.logs = [];
  slot.startedAt = Date.now();

  const env = {
    ...process.env,
    LD_LIBRARY_PATH: `${RUNTIME_SD_DIR}:${process.env.LD_LIBRARY_PATH || ""}`,
  };

  const proc = spawn(binPath, args, { env, stdio: ["ignore", "pipe", "pipe"] });
  slot.proc = proc;
  slot.pid = proc.pid;

  proc.stdout.on("data", (d) => appendLog(slot, d));
  proc.stderr.on("data", (d) => appendLog(slot, d));
  proc.on("exit", (code, sig) => {
    const wasStarting = slot.status === "starting";
    slot.proc = null;
    slot.pid = null;
    if (wasStarting) {
      slot.status = "error";
      slot.error = `sd-server exited prematurely (code=${code}, signal=${sig})`;
    } else if (slot.status !== "stopped") {
      slot.status = "stopped";
      slot.modelId = null;
      slot.modelName = null;
    }
  });

  try {
    await waitUntilReady(slot, "/v1/models");
    slot.status = "ready";
    return getEngineStatus().image;
  } catch (err) {
    slot.error = err.message;
    await stopSlot(slot);
    slot.status = "error";
    slot.error = err.message;
    throw err;
  }
}

function sanitizeSlot(slot) {
  return {
    status: slot.status,
    modelId: slot.modelId,
    modelName: slot.modelName,
    pid: slot.pid,
    port: slot.port,
    error: slot.error,
    startedAt: slot.startedAt,
    logs: slot.logs.slice(-20),
  };
}

function getEngineStatus() {
  return {
    llm: sanitizeSlot(state.llm),
    image: sanitizeSlot(state.image),
  };
}

function loadLlm(modelId) {
  return withLock(() => loadLlmInternal(modelId));
}

function unloadLlm() {
  return withLock(() => stopSlot(state.llm).then(() => getEngineStatus().llm));
}

function loadImage(modelId) {
  return withLock(() => loadImageInternal(modelId));
}

function unloadImage() {
  return withLock(() => stopSlot(state.image).then(() => getEngineStatus().image));
}

function shutdownAll() {
  return withLock(async () => {
    await Promise.all([stopSlot(state.llm), stopSlot(state.image)]);
  });
}

module.exports = {
  getEngineStatus,
  loadLlm,
  unloadLlm,
  loadImage,
  unloadImage,
  shutdownAll,
};
