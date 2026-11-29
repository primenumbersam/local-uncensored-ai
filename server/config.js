"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");

const ROOT_DIR = path.resolve(__dirname, "..");
const WEB_DIST_DIR = path.join(ROOT_DIR, "web", "dist");
const RUNTIME_LLAMA_DIR = path.join(ROOT_DIR, "runtime", "llama");
const RUNTIME_SD_DIR = path.join(ROOT_DIR, "runtime", "sd");
const MODELS_LLM_DIR = path.join(ROOT_DIR, "models", "llm");
const MODELS_IMAGE_DIR = path.join(ROOT_DIR, "models", "image");
const DATA_DIR = path.join(ROOT_DIR, "data");
const CHATS_DIR = path.join(DATA_DIR, "chats");
const OUTPUTS_DIR = path.join(DATA_DIR, "outputs");
const CHARACTERS_DIR = path.join(DATA_DIR, "characters");
const CHARACTER_AVATARS_DIR = path.join(CHARACTERS_DIR, "avatars");
const SETTINGS_PATH = path.join(DATA_DIR, "settings.json");

for (const dir of [MODELS_LLM_DIR, MODELS_IMAGE_DIR, DATA_DIR, CHATS_DIR, OUTPUTS_DIR, CHARACTERS_DIR, CHARACTER_AVATARS_DIR]) {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

function readPort(value, fallback) {
  const port = parseInt(value, 10);
  return Number.isInteger(port) && port > 0 && port < 65536 ? port : fallback;
}

const PORT = readPort(process.env.PORT, 3000);
const HOST = process.env.HOST || "0.0.0.0";
const LLM_PORT = readPort(process.env.LLM_PORT, 8080);
const SD_PORT = readPort(process.env.SD_PORT, 8081);

const DEFAULT_THREADS = Math.min(14, Math.max(4, Math.floor(os.cpus().length / 2)));

function defaultSettings() {
  return {
    vramMode: "exclusive",
    theme: "dark",
    llm: {
      ctxSize: 4096,
      gpuLayers: 99,
      threads: DEFAULT_THREADS,
      flashAttn: true,
      cacheType: "q8_0",
      defaultThinking: true,
    },
    image: {
      threads: DEFAULT_THREADS,
      offloadToCpu: true,
      vaeTiling: true,
      defaultWidth: 512,
      defaultHeight: 512,
      defaultSteps: 20,
      defaultCfgScale: 5.0,
      defaultSampler: "euler",
    },
  };
}

function mergeSettings(base, patch) {
  const out = { ...base };
  if (patch.vramMode === "exclusive" || patch.vramMode === "concurrent") {
    out.vramMode = patch.vramMode;
  }
  if (typeof patch.theme === "string" && patch.theme.trim()) {
    out.theme = patch.theme.trim();
  }
  if (patch.llm && typeof patch.llm === "object") {
    out.llm = { ...base.llm, ...patch.llm };
  }
  if (patch.image && typeof patch.image === "object") {
    out.image = { ...base.image, ...patch.image };
  }
  return out;
}

function loadSettings() {
  const defaults = defaultSettings();
  try {
    if (!fs.existsSync(SETTINGS_PATH)) return defaults;
    const parsed = JSON.parse(fs.readFileSync(SETTINGS_PATH, "utf8"));
    return mergeSettings(defaults, parsed);
  } catch (_) {
    return defaults;
  }
}

function saveSettings(patch) {
  const current = loadSettings();
  const next = mergeSettings(current, patch || {});
  fs.writeFileSync(SETTINGS_PATH, JSON.stringify(next, null, 2) + "\n", "utf8");
  return next;
}

module.exports = {
  ROOT_DIR,
  WEB_DIST_DIR,
  RUNTIME_LLAMA_DIR,
  RUNTIME_SD_DIR,
  MODELS_LLM_DIR,
  MODELS_IMAGE_DIR,
  DATA_DIR,
  CHATS_DIR,
  OUTPUTS_DIR,
  CHARACTERS_DIR,
  CHARACTER_AVATARS_DIR,
  SETTINGS_PATH,
  PORT,
  HOST,
  LLM_PORT,
  SD_PORT,
  defaultSettings,
  loadSettings,
  saveSettings,
};
