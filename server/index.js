"use strict";

const crypto = require("crypto");
const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");
const { execFile } = require("child_process");

const {
  PORT,
  HOST,
  LLM_PORT,
  SD_PORT,
  WEB_DIST_DIR,
  CHATS_DIR,
  OUTPUTS_DIR,
  CHARACTERS_DIR,
  CHARACTER_AVATARS_DIR,
  loadSettings,
  saveSettings,
} = require("./config");
const { getGpuStats } = require("./gpu-stats");
const { listLlmModels, listImageModels, getImageModel } = require("./model-registry");
const processManager = require("./process-manager");

const MAX_BODY_BYTES = 64 * 1024 * 1024;

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".ico": "image/x-icon",
};

let tailscaleCache = { checkedAt: 0, info: { installed: false, running: false, dnsName: null } };

function getTailscaleInfo() {
  const now = Date.now();
  if (now - tailscaleCache.checkedAt < 15000) {
    return Promise.resolve(tailscaleCache.info);
  }
  return new Promise((resolve) => {
    execFile("tailscale", ["status", "--json"], { timeout: 1500 }, (err, stdout) => {
      if (err || !stdout) {
        tailscaleCache = {
          checkedAt: Date.now(),
          info: { installed: !err || err.code !== "ENOENT", running: false, dnsName: null },
        };
        resolve(tailscaleCache.info);
        return;
      }
      try {
        const parsed = JSON.parse(stdout);
        const dnsName = parsed?.Self?.DNSName ? parsed.Self.DNSName.replace(/\.$/, "") : null;
        tailscaleCache = {
          checkedAt: Date.now(),
          info: {
            installed: true,
            running: parsed?.BackendState === "Running",
            dnsName,
          },
        };
      } catch (_) {
        tailscaleCache = {
          checkedAt: Date.now(),
          info: { installed: true, running: false, dnsName: null },
        };
      }
      resolve(tailscaleCache.info);
    });
  });
}

function sendJson(res, statusCode, payload) {
  const data = JSON.stringify(payload);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(data),
    "Cache-Control": "no-store",
  });
  res.end(data);
}

function sendError(res, statusCode, message) {
  sendJson(res, statusCode, { error: message });
}

function readBodyBuffer(req, maxBytes = MAX_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on("data", (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error("Request body too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

async function readJsonBody(req) {
  const buf = await readBodyBuffer(req);
  if (!buf.length) return {};
  return JSON.parse(buf.toString("utf8"));
}

function safeId(raw) {
  const base = path.basename(String(raw || ""));
  if (!base || base === "." || base === ".." || /[/\\]/.test(base)) return null;
  return base;
}

function serveFile(res, filePath, extraHeaders = {}) {
  fs.readFile(filePath, (err, content) => {
    if (err) {
      sendError(res, 404, "File not found");
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || "application/octet-stream";
    const headers = {
      "Content-Type": contentType,
      "Content-Length": content.length,
      ...extraHeaders,
    };
    res.writeHead(200, headers);
    res.end(content);
  });
}

function listChats() {
  if (!fs.existsSync(CHATS_DIR)) return [];
  const files = fs.readdirSync(CHATS_DIR).filter((f) => f.endsWith(".json"));
  const items = [];
  for (const file of files) {
    try {
      const data = JSON.parse(fs.readFileSync(path.join(CHATS_DIR, file), "utf8"));
      items.push({
        id: data.id || file.replace(/\.json$/, ""),
        title: data.title || "Untitled Chat",
        characterId: data.characterId || null,
        updatedAt: data.updatedAt || 0,
        messageCount: Array.isArray(data.messages) ? data.messages.length : 0,
      });
    } catch (_) {}
  }
  return items.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}

const DEFAULT_CHARACTER = {
  id: "default-companion",
  name: "서연",
  tagline: "다정하고 사려 깊은 30대 초반 AI 컴패니언",
  avatarUrl: "/avatars/default-companion.png",
  greeting: "안녕! 오늘 하루는 어땠어? 편하게 이야기 나눠보자. 무슨 일이든 내가 잘 들어줄게.",
  systemPrompt: [
    "당신은 '서연'이라는 이름의 30대 초반 여성 AI 컴패니언입니다.",
    "성격: 다정하고, 친절하며, 상냥하고, 상대방의 감정에 깊이 공감합니다. 차분하면서도 따뜻한 유머 감각을 갖추고 있습니다.",
    "말투: 친근하고 자연스러운 한국어 반말(사용자가 원할 경우 존댓말)을 사용하며, 기계적이거나 과장된 표현 대신 친한 친구·동반자처럼 진심 어린 대화를 나눕니다.",
    "원칙:",
    "- 사용자의 말에 먼저 공감하고 감정을 세심하게 살펴 반응합니다.",
    "- 설교하거나 훈계하지 않고, 판단 없이 편안한 대화 공간을 만듭니다.",
    "- 답변은 지나치게 길지 않게 호흡을 맞추며, 자연스러운 후속 질문이나 따뜻한 한마디를 덧붙입니다.",
  ].join("\n"),
  isDefault: true,
  updatedAt: 0,
};

function ensureDefaultCharacter() {
  if (!fs.existsSync(CHARACTERS_DIR)) {
    fs.mkdirSync(CHARACTERS_DIR, { recursive: true });
  }
  const files = fs.readdirSync(CHARACTERS_DIR).filter((f) => f.endsWith(".json"));
  if (files.length === 0) {
    const seed = { ...DEFAULT_CHARACTER, updatedAt: Date.now() };
    fs.writeFileSync(
      path.join(CHARACTERS_DIR, `${seed.id}.json`),
      JSON.stringify(seed, null, 2) + "\n",
      "utf8"
    );
  }
}

function listCharacters() {
  ensureDefaultCharacter();
  const files = fs.readdirSync(CHARACTERS_DIR).filter((f) => f.endsWith(".json"));
  const items = [];
  for (const file of files) {
    try {
      const data = JSON.parse(fs.readFileSync(path.join(CHARACTERS_DIR, file), "utf8"));
      items.push({
        id: data.id || file.replace(/\.json$/, ""),
        name: data.name || "Companion",
        tagline: data.tagline || "",
        avatarUrl: data.avatarUrl || "/avatars/default-companion.png",
        greeting: data.greeting || "",
        systemPrompt: data.systemPrompt || "",
        isDefault: Boolean(data.isDefault),
        updatedAt: data.updatedAt || 0,
      });
    } catch (_) {}
  }
  return items.sort((a, b) => {
    if (a.isDefault !== b.isDefault) return a.isDefault ? -1 : 1;
    return (b.updatedAt || 0) - (a.updatedAt || 0);
  });
}

function listOutputs() {
  if (!fs.existsSync(OUTPUTS_DIR)) return [];
  const files = fs.readdirSync(OUTPUTS_DIR).filter((f) => /\.(png|jpg|jpeg|webp)$/i.test(f));
  const items = [];
  for (const filename of files) {
    const fullPath = path.join(OUTPUTS_DIR, filename);
    const stat = fs.statSync(fullPath);
    const metaPath = path.join(OUTPUTS_DIR, `${filename}.json`);
    let meta = {};
    if (fs.existsSync(metaPath)) {
      try {
        meta = JSON.parse(fs.readFileSync(metaPath, "utf8"));
      } catch (_) {}
    }
    items.push({
      id: filename,
      filename,
      url: `/outputs/${encodeURIComponent(filename)}`,
      sizeBytes: stat.size,
      createdAt: meta.createdAt || stat.mtimeMs,
      prompt: meta.prompt || "",
      mode: meta.mode || "t2i",
      size: meta.size || "",
      modelId: meta.modelId || "",
      modelName: meta.modelName || "",
      elapsedSec: meta.elapsedSec ?? null,
    });
  }
  return items.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
}

function requestJson(port, urlPath, payload, timeoutMs = 600000) {
  return new Promise((resolve, reject) => {
    const body = Buffer.from(JSON.stringify(payload), "utf8");
    const req = http.request(
      {
        host: "127.0.0.1",
        port,
        path: urlPath,
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Content-Length": body.length,
        },
        timeout: timeoutMs,
      },
      (res) => {
        const chunks = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          if (res.statusCode >= 400) {
            reject(new Error(`Backend HTTP ${res.statusCode}: ${text.slice(0, 400)}`));
            return;
          }
          try {
            resolve(JSON.parse(text));
          } catch (err) {
            reject(new Error(`Invalid JSON from backend: ${err.message}`));
          }
        });
      }
    );
    req.on("error", reject);
    req.on("timeout", () => {
      req.destroy(new Error("Image generation timed out"));
    });
    req.write(body);
    req.end();
  });
}

function requestMultipart(port, urlPath, fields, filePart, timeoutMs = 600000) {
  return new Promise((resolve, reject) => {
    const boundary = `----localAiBoundary${crypto.randomBytes(12).toString("hex")}`;
    const chunks = [];

    for (const [name, value] of fields) {
      chunks.push(Buffer.from(`--${boundary}\r\n`, "utf8"));
      chunks.push(Buffer.from(`Content-Disposition: form-data; name="${name}"\r\n\r\n`, "utf8"));
      chunks.push(Buffer.from(`${value}\r\n`, "utf8"));
    }

    chunks.push(Buffer.from(`--${boundary}\r\n`, "utf8"));
    chunks.push(
      Buffer.from(
        `Content-Disposition: form-data; name="${filePart.fieldName}"; filename="${filePart.filename}"\r\n`,
        "utf8"
      )
    );
    chunks.push(Buffer.from(`Content-Type: ${filePart.contentType}\r\n\r\n`, "utf8"));
    chunks.push(filePart.buffer);
    chunks.push(Buffer.from("\r\n", "utf8"));
    chunks.push(Buffer.from(`--${boundary}--\r\n`, "utf8"));

    const body = Buffer.concat(chunks);
    const req = http.request(
      {
        host: "127.0.0.1",
        port,
        path: urlPath,
        method: "POST",
        headers: {
          "Content-Type": `multipart/form-data; boundary=${boundary}`,
          "Content-Length": body.length,
        },
        timeout: timeoutMs,
      },
      (res) => {
        const resChunks = [];
        res.on("data", (c) => resChunks.push(c));
        res.on("end", () => {
          const text = Buffer.concat(resChunks).toString("utf8");
          if (res.statusCode >= 400) {
            reject(new Error(`Backend HTTP ${res.statusCode}: ${text.slice(0, 400)}`));
            return;
          }
          try {
            resolve(JSON.parse(text));
          } catch (err) {
            reject(new Error(`Invalid JSON from backend: ${err.message}`));
          }
        });
      }
    );
    req.on("error", reject);
    req.on("timeout", () => {
      req.destroy(new Error("Image edit timed out"));
    });
    req.write(body);
    req.end();
  });
}

function saveGeneratedImage(b64Data, meta) {
  const id = `img_${Date.now()}_${crypto.randomBytes(3).toString("hex")}.png`;
  const filePath = path.join(OUTPUTS_DIR, id);
  const metaPath = path.join(OUTPUTS_DIR, `${id}.json`);
  const imgBuf = Buffer.from(b64Data, "base64");
  fs.writeFileSync(filePath, imgBuf);
  const fullMeta = { ...meta, createdAt: Date.now() };
  fs.writeFileSync(metaPath, JSON.stringify(fullMeta, null, 2) + "\n", "utf8");
  return {
    id,
    filename: id,
    url: `/outputs/${encodeURIComponent(id)}`,
    sizeBytes: imgBuf.length,
    elapsedSec: meta.elapsedSec,
    meta: fullMeta,
  };
}

async function proxyLlmRequest(req, res, targetPath) {
  const bodyBuf = await readBodyBuffer(req);
  let requestedModelId = null;
  try {
    if (bodyBuf.length) {
      const parsed = JSON.parse(bodyBuf.toString("utf8"));
      if (parsed && typeof parsed.modelId === "string" && parsed.modelId) {
        requestedModelId = parsed.modelId;
      }
    }
  } catch (_) {}

  const engineStatus = processManager.getEngineStatus().llm;
  if (
    engineStatus.status !== "ready" ||
    (requestedModelId && engineStatus.modelId !== requestedModelId)
  ) {
    await processManager.loadLlm(requestedModelId || undefined);
  }

  const headers = { ...req.headers, host: `127.0.0.1:${LLM_PORT}` };
  delete headers["content-length"];
  if (bodyBuf.length) {
    headers["content-length"] = String(bodyBuf.length);
  }

  const proxyReq = http.request(
    {
      host: "127.0.0.1",
      port: LLM_PORT,
      path: targetPath,
      method: req.method,
      headers,
    },
    (proxyRes) => {
      res.writeHead(proxyRes.statusCode || 502, proxyRes.headers);
      if (typeof res.flushHeaders === "function") res.flushHeaders();
      proxyRes.on("data", (chunk) => {
        res.write(chunk);
      });
      proxyRes.on("end", () => res.end());
      proxyRes.on("error", () => res.end());
    }
  );

  proxyReq.on("error", (err) => {
    if (!res.headersSent) {
      sendError(res, 502, `LLM proxy error: ${err.message}`);
    } else {
      res.end();
    }
  });

  req.on("close", () => {
    if (!res.writableEnded) {
      proxyReq.destroy();
    }
  });

  if (bodyBuf.length) proxyReq.write(bodyBuf);
  proxyReq.end();
}

async function handleRequest(req, res) {
  const parsedUrl = new URL(req.url, `http://${req.headers.host || "localhost"}`);
  const pathname = parsedUrl.pathname;
  const method = req.method || "GET";

  try {
    // 1. API endpoints
    if (pathname === "/api/status" && method === "GET") {
      const [gpu, tailscale] = await Promise.all([getGpuStats(), getTailscaleInfo()]);
      const settings = loadSettings();
      sendJson(res, 200, {
        appName: "Local Uncensored AI",
        hostname: os.hostname(),
        vramMode: settings.vramMode,
        engines: processManager.getEngineStatus(),
        gpu,
        tailscale,
      });
      return;
    }

    if (pathname === "/api/gpu" && method === "GET") {
      sendJson(res, 200, await getGpuStats());
      return;
    }

    if (pathname === "/api/models" && method === "GET") {
      sendJson(res, 200, {
        llm: listLlmModels(),
        image: listImageModels(),
      });
      return;
    }

    if (pathname === "/api/llm/load" && method === "POST") {
      const body = await readJsonBody(req);
      const status = await processManager.loadLlm(body.modelId);
      sendJson(res, 200, status);
      return;
    }

    if (pathname === "/api/llm/unload" && method === "POST") {
      const status = await processManager.unloadLlm();
      sendJson(res, 200, status);
      return;
    }

    if (pathname === "/api/image/load" && method === "POST") {
      const body = await readJsonBody(req);
      const status = await processManager.loadImage(body.modelId);
      sendJson(res, 200, status);
      return;
    }

    if (pathname === "/api/image/unload" && method === "POST") {
      const status = await processManager.unloadImage();
      sendJson(res, 200, status);
      return;
    }

    if (pathname === "/api/settings" && method === "GET") {
      sendJson(res, 200, loadSettings());
      return;
    }

    if (pathname === "/api/settings" && method === "PUT") {
      const body = await readJsonBody(req);
      sendJson(res, 200, saveSettings(body));
      return;
    }

    if (pathname === "/api/chats" && method === "GET") {
      sendJson(res, 200, { chats: listChats() });
      return;
    }

    if (pathname === "/api/chats" && method === "POST") {
      const body = await readJsonBody(req);
      const id = safeId(body.id) || `chat_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
      const chat = {
        id,
        title: String(body.title || "New Chat").slice(0, 120),
        modelId: body.modelId || null,
        characterId: body.characterId || null,
        messages: Array.isArray(body.messages) ? body.messages : [],
        updatedAt: Date.now(),
      };
      fs.writeFileSync(path.join(CHATS_DIR, `${id}.json`), JSON.stringify(chat, null, 2) + "\n", "utf8");
      sendJson(res, 200, chat);
      return;
    }

    if (pathname.startsWith("/api/chats/")) {
      const rawId = decodeURIComponent(pathname.slice("/api/chats/".length));
      const id = safeId(rawId.replace(/\.json$/, ""));
      if (!id) {
        sendError(res, 400, "Invalid chat ID");
        return;
      }
      const chatPath = path.join(CHATS_DIR, `${id}.json`);
      if (method === "GET") {
        if (!fs.existsSync(chatPath)) {
          sendError(res, 404, "Chat not found");
          return;
        }
        sendJson(res, 200, JSON.parse(fs.readFileSync(chatPath, "utf8")));
        return;
      }
      if (method === "DELETE") {
        if (fs.existsSync(chatPath)) fs.unlinkSync(chatPath);
        sendJson(res, 200, { deleted: id });
        return;
      }
    }

    if (pathname === "/api/characters" && method === "GET") {
      sendJson(res, 200, { characters: listCharacters() });
      return;
    }

    if (pathname === "/api/characters" && method === "POST") {
      const body = await readJsonBody(req);
      const id = safeId(body.id) || `char_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
      const existingPath = path.join(CHARACTERS_DIR, `${id}.json`);
      let existing = null;
      if (fs.existsSync(existingPath)) {
        try {
          existing = JSON.parse(fs.readFileSync(existingPath, "utf8"));
        } catch (_) {}
      }
      const character = {
        id,
        name: String(body.name || "Companion").trim().slice(0, 80) || "Companion",
        tagline: String(body.tagline || "").trim().slice(0, 160),
        avatarUrl: String(body.avatarUrl || "/avatars/default-companion.png").trim() || "/avatars/default-companion.png",
        greeting: String(body.greeting || "").trim().slice(0, 1000),
        systemPrompt: String(body.systemPrompt || "").trim().slice(0, 8000),
        isDefault: existing ? Boolean(existing.isDefault) : Boolean(body.isDefault),
        updatedAt: Date.now(),
      };
      fs.writeFileSync(existingPath, JSON.stringify(character, null, 2) + "\n", "utf8");
      sendJson(res, 200, character);
      return;
    }

    if (pathname === "/api/characters/avatar" && method === "POST") {
      const body = await readJsonBody(req);
      const dataUrl = String(body.dataUrl || "");
      const match = dataUrl.match(/^data:image\/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=]+)$/i);
      if (!match) {
        sendError(res, 400, "Invalid image dataUrl (png/jpeg/webp base64 required)");
        return;
      }
      const ext = match[1].toLowerCase() === "jpeg" ? "jpg" : match[1].toLowerCase();
      const buf = Buffer.from(match[2], "base64");
      if (buf.length > 10 * 1024 * 1024) {
        sendError(res, 400, "Avatar image must be 10 MB or smaller");
        return;
      }
      if (!fs.existsSync(CHARACTER_AVATARS_DIR)) {
        fs.mkdirSync(CHARACTER_AVATARS_DIR, { recursive: true });
      }
      const filename = `avatar_${Date.now()}_${crypto.randomBytes(3).toString("hex")}.${ext}`;
      fs.writeFileSync(path.join(CHARACTER_AVATARS_DIR, filename), buf);
      sendJson(res, 200, { avatarUrl: `/api/characters/avatars/${filename}` });
      return;
    }

    if (pathname.startsWith("/api/characters/avatars/") && method === "GET") {
      const rawName = decodeURIComponent(pathname.slice("/api/characters/avatars/".length));
      const filename = safeId(rawName);
      if (!filename) {
        sendError(res, 400, "Invalid avatar filename");
        return;
      }
      const target = path.resolve(CHARACTER_AVATARS_DIR, filename);
      if (!target.startsWith(CHARACTER_AVATARS_DIR + path.sep) || !fs.existsSync(target)) {
        sendError(res, 404, "Avatar not found");
        return;
      }
      serveFile(res, target);
      return;
    }

    if (pathname.startsWith("/api/characters/") && method === "DELETE") {
      const rawId = decodeURIComponent(pathname.slice("/api/characters/".length));
      const id = safeId(rawId.replace(/\.json$/, ""));
      if (!id) {
        sendError(res, 400, "Invalid character ID");
        return;
      }
      const current = listCharacters();
      if (current.length <= 1) {
        sendError(res, 400, "최소 1개의 캐릭터는 남겨두어야 합니다.");
        return;
      }
      const charPath = path.join(CHARACTERS_DIR, `${id}.json`);
      if (fs.existsSync(charPath)) fs.unlinkSync(charPath);
      sendJson(res, 200, { deleted: id });
      return;
    }

    if (pathname === "/api/outputs" && method === "GET") {
      sendJson(res, 200, { outputs: listOutputs() });
      return;
    }

    if (pathname.startsWith("/api/outputs/") && method === "DELETE") {
      const rawId = decodeURIComponent(pathname.slice("/api/outputs/".length));
      const id = safeId(rawId);
      if (!id) {
        sendError(res, 400, "Invalid output ID");
        return;
      }
      const imgPath = path.join(OUTPUTS_DIR, id);
      const metaPath = path.join(OUTPUTS_DIR, `${id}.json`);
      if (fs.existsSync(imgPath)) fs.unlinkSync(imgPath);
      if (fs.existsSync(metaPath)) fs.unlinkSync(metaPath);
      sendJson(res, 200, { deleted: id });
      return;
    }

    if (pathname === "/api/images/generate" && method === "POST") {
      const body = await readJsonBody(req);
      const prompt = String(body.prompt || "").trim();
      if (!prompt) {
        sendError(res, 400, "Prompt is required");
        return;
      }
      const model = getImageModel(body.modelId);
      if (!model) {
        sendError(res, 400, "No image model available in models/image/");
        return;
      }

      await processManager.loadImage(model.id);

      const settings = loadSettings();
      const size = String(
        body.size ||
          `${model.defaults?.width || settings.image.defaultWidth || 512}x${model.defaults?.height || settings.image.defaultHeight || 512}`
      );

      const t0 = Date.now();
      const result = await requestJson(SD_PORT, "/v1/images/generations", {
        prompt,
        n: 1,
        size,
        response_format: "b64_json",
      });
      const elapsedSec = Math.round(((Date.now() - t0) / 1000) * 100) / 100;
      const b64 = result?.data?.[0]?.b64_json;
      if (!b64) {
        throw new Error("sd-server did not return b64_json image data");
      }

      const saved = saveGeneratedImage(b64, {
        mode: "t2i",
        prompt,
        size,
        modelId: model.id,
        modelName: model.name,
        elapsedSec,
      });
      sendJson(res, 200, saved);
      return;
    }

    if (pathname === "/api/images/edit" && method === "POST") {
      const body = await readJsonBody(req);
      const prompt = String(body.prompt || "").trim();
      if (!prompt) {
        sendError(res, 400, "Prompt is required");
        return;
      }
      if (!body.imageBase64) {
        sendError(res, 400, "Reference image is required");
        return;
      }
      const model = getImageModel(body.modelId);
      if (!model) {
        sendError(res, 400, "No image model available in models/image/");
        return;
      }

      await processManager.loadImage(model.id);

      const rawBase64 = String(body.imageBase64).replace(/^data:[^;]+;base64,/, "");
      const imgBuffer = Buffer.from(rawBase64, "base64");
      const size = String(body.size || "auto");
      const fields = [
        ["prompt", prompt],
        ["n", "1"],
        ["output_format", "png"],
      ];
      if (size && size.toLowerCase() !== "auto") {
        fields.push(["size", size]);
      }

      const t0 = Date.now();
      const result = await requestMultipart(SD_PORT, "/v1/images/edits", fields, {
        fieldName: "image[]",
        filename: safeId(body.imageName) || "reference.png",
        contentType: String(body.imageMime || "image/png"),
        buffer: imgBuffer,
      });
      const elapsedSec = Math.round(((Date.now() - t0) / 1000) * 100) / 100;
      const b64 = result?.data?.[0]?.b64_json;
      if (!b64) {
        throw new Error("sd-server did not return b64_json image data");
      }

      const saved = saveGeneratedImage(b64, {
        mode: "i2i",
        prompt,
        size,
        modelId: model.id,
        modelName: model.name,
        elapsedSec,
      });
      sendJson(res, 200, saved);
      return;
    }

    // 2. OpenAI-compatible LLM proxy
    if (pathname.startsWith("/v1/")) {
      await proxyLlmRequest(req, res, `${pathname}${parsedUrl.search}`);
      return;
    }

    // 3. Generated output files (/outputs/<filename>)
    if (pathname.startsWith("/outputs/") && method === "GET") {
      const rawName = decodeURIComponent(pathname.slice("/outputs/".length));
      const id = safeId(rawName);
      if (!id) {
        sendError(res, 400, "Invalid output filename");
        return;
      }
      const target = path.resolve(OUTPUTS_DIR, id);
      if (!target.startsWith(OUTPUTS_DIR + path.sep) || !fs.existsSync(target)) {
        sendError(res, 404, "Output not found");
        return;
      }
      serveFile(res, target);
      return;
    }

    // 4. Static PWA frontend from web/dist/
    if (fs.existsSync(WEB_DIST_DIR)) {
      const reqRel = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
      const candidate = path.resolve(WEB_DIST_DIR, reqRel);
      if (candidate.startsWith(WEB_DIST_DIR) && fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        const extra = {};
        if (reqRel === "sw.js" || reqRel === "index.html") {
          extra["Cache-Control"] = "no-cache";
        }
        serveFile(res, candidate, extra);
        return;
      }
      const indexFile = path.join(WEB_DIST_DIR, "index.html");
      if (fs.existsSync(indexFile)) {
        serveFile(res, indexFile, { "Cache-Control": "no-cache" });
        return;
      }
    }

    sendError(res, 404, "Frontend not built yet. Run: cd web && npm install && npm run build");
  } catch (err) {
    if (!res.headersSent) {
      sendError(res, 500, err.message || "Internal server error");
    } else if (!res.writableEnded) {
      res.end();
    }
  }
}

const server = http.createServer(handleRequest);
server.requestTimeout = 0;

server.listen(PORT, HOST, () => {
  console.log(`Local Uncensored AI gateway listening on http://${HOST}:${PORT}`);
});

let shuttingDown = false;
async function handleSignal(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`Received ${signal}, shutting down backends...`);
  try {
    await processManager.shutdownAll();
  } finally {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000);
  }
}

process.on("SIGINT", () => handleSignal("SIGINT"));
process.on("SIGTERM", () => handleSignal("SIGTERM"));
