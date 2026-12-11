"use strict";

const fs = require("fs");
const path = require("path");
const { MODELS_LLM_DIR, MODELS_IMAGE_DIR } = require("./config");

const SINGLE_IMAGE_EXTS = new Set([".safetensors", ".gguf", ".ckpt"]);

function formatDisplayName(raw) {
  return String(raw || "")
    .replace(/\.(gguf|safetensors|ckpt)$/i, "")
    .replace(/[_]+/g, " ");
}

function listLlmModels() {
  if (!fs.existsSync(MODELS_LLM_DIR)) return [];
  const entries = fs.readdirSync(MODELS_LLM_DIR, { withFileTypes: true });
  const models = [];
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const lower = entry.name.toLowerCase();
    if (!lower.endsWith(".gguf")) continue;
    if (lower.startsWith("mmproj")) continue;
    const fullPath = path.join(MODELS_LLM_DIR, entry.name);
    const stat = fs.statSync(fullPath);
    models.push({
      id: entry.name,
      name: formatDisplayName(entry.name),
      filename: entry.name,
      path: fullPath,
      sizeBytes: stat.size,
      supportsThinking: /deepseek|qwen3|gemma-?4|think|r1|reasoning/i.test(entry.name),
    });
  }
  return models.sort((a, b) => a.name.localeCompare(b.name));
}

function autoDetectMultiFiles(dirPath) {
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  const fileNames = entries.filter((e) => e.isFile()).map((e) => e.name);
  const files = {};
  let totalSize = 0;

  for (const name of fileNames) {
    const lower = name.toLowerCase();
    if (!/\.(gguf|safetensors|ckpt|bin)$/i.test(lower)) continue;
    totalSize += fs.statSync(path.join(dirPath, name)).size;

    if (lower.includes("mmproj")) {
      files.llm_vision = files.llm_vision || name;
    } else if (lower.includes("vae") || lower.includes("ae.safetensors")) {
      if (lower.includes("taesd")) {
        files.taesd = files.taesd || name;
      } else {
        files.vae = files.vae || name;
      }
    } else if (lower.includes("t5xxl")) {
      files.t5xxl = files.t5xxl || name;
    } else if (lower.includes("clip_l") || lower.includes("clip-l")) {
      files.clip_l = files.clip_l || name;
    } else if (lower.includes("clip_g") || lower.includes("clip-g")) {
      files.clip_g = files.clip_g || name;
    } else if (
      (lower.includes("qwen3vl") || lower.includes("qwenvl") || lower.includes("qwen2.5-vl") || lower.includes("gemma") || lower.includes("llama")) &&
      !lower.includes("qwen-image") &&
      !lower.includes("qwen_image")
    ) {
      files.llm = files.llm || name;
    } else if (
      lower.includes("diffusion") ||
      lower.includes("flux") ||
      lower.includes("qwen-image") ||
      lower.includes("qwen_image") ||
      lower.includes("z-image") ||
      lower.includes("z_image") ||
      lower.includes("sd3") ||
      lower.includes("hidream") ||
      lower.includes("wan") ||
      lower.includes("chroma") ||
      lower.includes("lumina") ||
      lower.endsWith(".gguf") ||
      lower.endsWith(".safetensors")
    ) {
      files.diffusion_model = files.diffusion_model || name;
    }
  }

  return { files, totalSize };
}

function listImageModels() {
  if (!fs.existsSync(MODELS_IMAGE_DIR)) return [];
  const entries = fs.readdirSync(MODELS_IMAGE_DIR, { withFileTypes: true });
  const models = [];

  for (const entry of entries) {
    const fullPath = path.join(MODELS_IMAGE_DIR, entry.name);
    if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if (!SINGLE_IMAGE_EXTS.has(ext)) continue;
      const stat = fs.statSync(fullPath);
      models.push({
        id: entry.name,
        name: formatDisplayName(entry.name),
        type: "single-file",
        capabilities: ["t2i", "i2i"],
        path: fullPath,
        sizeBytes: stat.size,
        hasManifest: false,
        defaults: {
          width: 512,
          height: 512,
          steps: 20,
          cfg_scale: 7.0,
          sampler: "euler",
          negative_prompt: "",
        },
        extra_args: [],
      });
    } else if (entry.isDirectory()) {
      const manifestPath = path.join(fullPath, "model.json");
      let manifest = null;
      if (fs.existsSync(manifestPath)) {
        try {
          manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
        } catch (_) {
          manifest = null;
        }
      }

      const detected = autoDetectMultiFiles(fullPath);
      const files = manifest && manifest.files ? manifest.files : detected.files;
      if (!files || (!files.diffusion_model && !files.model)) continue;

      let totalSize = 0;
      for (const rel of Object.values(files)) {
        if (!rel) continue;
        const p = path.join(fullPath, rel);
        if (fs.existsSync(p)) totalSize += fs.statSync(p).size;
      }

      const capabilities = Array.isArray(manifest?.capabilities) && manifest.capabilities.length
        ? manifest.capabilities
        : files.llm_vision || files.diffusion_model
          ? ["t2i", "i2i"]
          : ["t2i"];

      models.push({
        id: entry.name,
        name: manifest?.name || formatDisplayName(entry.name),
        type: manifest?.type || (files.model ? "single-file" : "multi-file"),
        capabilities,
        dir: fullPath,
        files,
        sizeBytes: totalSize || detected.totalSize,
        hasManifest: Boolean(manifest),
        defaults: manifest?.defaults || {
          width: 512,
          height: 512,
          steps: 20,
          cfg_scale: 5.0,
          sampler: "euler",
          negative_prompt: " ",
        },
        extra_args: Array.isArray(manifest?.extra_args) ? manifest.extra_args : [],
      });
    }
  }

  return models.sort((a, b) => a.name.localeCompare(b.name));
}

function pickDefaultLlmModel(models) {
  if (!models || models.length === 0) return null;
  return models.find((m) => /qwen/i.test(m.id || m.name)) || models[0];
}

function getLlmModel(id) {
  const models = listLlmModels();
  if (!id) return pickDefaultLlmModel(models);
  return models.find((m) => m.id === id) || null;
}

function getImageModel(id) {
  const models = listImageModels();
  if (!id) return models[0] || null;
  return models.find((m) => m.id === id) || null;
}

const SD_FILE_FLAGS = {
  model: "-m",
  diffusion_model: "--diffusion-model",
  vae: "--vae",
  llm: "--llm",
  llm_vision: "--llm_vision",
  clip_l: "--clip_l",
  clip_g: "--clip_g",
  t5xxl: "--t5xxl",
  taesd: "--taesd",
};

function buildSdServerArgs(model, settings, port) {
  const imgCfg = (settings && settings.image) || {};
  const defaults = model.defaults || {};
  const args = [
    "--listen-ip", "127.0.0.1",
    "--listen-port", String(port),
  ];

  if (model.type === "single-file" && model.path) {
    args.push("-m", model.path);
  } else if (model.files && model.dir) {
    for (const [key, flag] of Object.entries(SD_FILE_FLAGS)) {
      const rel = model.files[key];
      if (!rel) continue;
      const resolved = path.join(model.dir, rel);
      if (!fs.existsSync(resolved)) {
        throw new Error(`Missing model component (${key}): ${resolved}`);
      }
      args.push(flag, resolved);
    }
  } else {
    throw new Error(`Invalid image model configuration: ${model.id}`);
  }

  const width = defaults.width || imgCfg.defaultWidth || 512;
  const height = defaults.height || imgCfg.defaultHeight || 512;
  const steps = defaults.steps || imgCfg.defaultSteps || 20;
  const cfgScale = defaults.cfg_scale ?? imgCfg.defaultCfgScale ?? 5.0;
  const sampler = defaults.sampler || imgCfg.defaultSampler || "euler";
  const threads = imgCfg.threads || 8;

  args.push(
    "-W", String(width),
    "-H", String(height),
    "--steps", String(steps),
    "--cfg-scale", String(cfgScale),
    "--sampling-method", String(sampler),
    "-t", String(threads)
  );

  if (typeof defaults.negative_prompt === "string" && defaults.negative_prompt.length > 0) {
    args.push("-n", defaults.negative_prompt);
  }

  const extra = Array.isArray(model.extra_args) ? [...model.extra_args] : [];
  const hasFlag = (flag) => extra.includes(flag);

  if (imgCfg.offloadToCpu && !hasFlag("--offload-to-cpu")) {
    args.push("--offload-to-cpu");
  }
  if (imgCfg.vaeTiling && !hasFlag("--vae-tiling")) {
    args.push("--vae-tiling");
  }

  for (const item of extra) {
    args.push(String(item));
  }

  args.push("-v");
  return args;
}

module.exports = {
  listLlmModels,
  listImageModels,
  getLlmModel,
  getImageModel,
  buildSdServerArgs,
};
