async function apiFetch(url, options = {}) {
  const res = await fetch(url, {
    headers: {
      ...(options.body && !(options.body instanceof FormData) ? { "Content-Type": "application/json" } : {}),
      ...(options.headers || {}),
    },
    ...options,
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch (_) {
    data = { raw: text };
  }
  if (!res.ok) {
    throw new Error(data?.error || `HTTP ${res.status}`);
  }
  return data;
}

export function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const idx = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const val = bytes / 1024 ** idx;
  return `${val.toFixed(idx >= 3 ? 2 : 1)} ${units[idx]}`;
}

export const getStatus = () => apiFetch("/api/status");
export const getModels = () => apiFetch("/api/models");
export const getSettings = () => apiFetch("/api/settings");
export const updateSettings = (patch) =>
  apiFetch("/api/settings", { method: "PUT", body: JSON.stringify(patch) });

export const loadLlmModel = (modelId) =>
  apiFetch("/api/llm/load", { method: "POST", body: JSON.stringify({ modelId }) });
export const unloadLlmModel = () => apiFetch("/api/llm/unload", { method: "POST" });

export const loadImageModel = (modelId) =>
  apiFetch("/api/image/load", { method: "POST", body: JSON.stringify({ modelId }) });
export const unloadImageModel = () => apiFetch("/api/image/unload", { method: "POST" });

export const listChats = () => apiFetch("/api/chats");
export const getChat = (id) => apiFetch(`/api/chats/${encodeURIComponent(id)}`);
export const saveChat = (chat) =>
  apiFetch("/api/chats", { method: "POST", body: JSON.stringify(chat) });
export const deleteChat = (id) =>
  apiFetch(`/api/chats/${encodeURIComponent(id)}`, { method: "DELETE" });

export const listCharacters = () => apiFetch("/api/characters");
export const saveCharacter = (character) =>
  apiFetch("/api/characters", { method: "POST", body: JSON.stringify(character) });
export const deleteCharacter = (id) =>
  apiFetch(`/api/characters/${encodeURIComponent(id)}`, { method: "DELETE" });
export const uploadCharacterAvatar = (dataUrl) =>
  apiFetch("/api/characters/avatar", { method: "POST", body: JSON.stringify({ dataUrl }) });

export const listOutputs = () => apiFetch("/api/outputs");
export const deleteOutput = (id) =>
  apiFetch(`/api/outputs/${encodeURIComponent(id)}`, { method: "DELETE" });

export const generateImage = (payload) =>
  apiFetch("/api/images/generate", { method: "POST", body: JSON.stringify(payload) });

export const editImage = (payload) =>
  apiFetch("/api/images/edit", { method: "POST", body: JSON.stringify(payload) });

/**
 * Streams OpenAI-compatible SSE chat completions from /v1/chat/completions.
 */
export async function streamChatCompletion({
  modelId,
  messages,
  enableThinking = true,
  temperature = 0.7,
  maxTokens = 2048,
  signal,
  onDelta,
}) {
  const res = await fetch("/v1/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    signal,
    body: JSON.stringify({
      model: modelId || "local-llm",
      modelId: modelId || undefined,
      messages,
      temperature,
      max_tokens: maxTokens,
      stream: true,
      chat_template_kwargs: { enable_thinking: enableThinking },
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    let msg = `HTTP ${res.status}`;
    try {
      const parsed = JSON.parse(errText);
      msg = parsed.error?.message || parsed.error || msg;
    } catch (_) {
      if (errText) msg = errText;
    }
    throw new Error(msg);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder("utf-8");
  let buffer = "";
  let content = "";
  let reasoning = "";
  let usage = null;
  let timings = null;

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const lines = buffer.split("\n");
    buffer = lines.pop() || "";

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line.startsWith("data:")) continue;
      const dataStr = line.slice(5).trim();
      if (!dataStr || dataStr === "[DONE]") continue;
      try {
        const chunk = JSON.parse(dataStr);
        const delta = chunk.choices?.[0]?.delta || {};
        if (typeof delta.reasoning_content === "string") {
          reasoning += delta.reasoning_content;
        }
        if (typeof delta.content === "string") {
          content += delta.content;
        }
        if (chunk.usage) usage = chunk.usage;
        if (chunk.timings) timings = chunk.timings;
        onDelta?.({ content, reasoning, usage, timings });
      } catch (_) {}
    }
  }

  return { content, reasoning, usage, timings };
}
