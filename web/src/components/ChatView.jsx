import { useState, useEffect, useRef } from "react";
import katex from "katex";
import { Plus, Trash2, Send, Square, History, Brain } from "lucide-react";
import {
  listChats,
  getChat,
  saveChat,
  deleteChat,
  streamChatCompletion,
} from "../services/api";

function renderFormattedText(text) {
  if (!text) return null;
  const parts = String(text).split(/(```[\s\S]*?```|\$\$[\s\S]*?\$\$)/g);
  return parts.map((part, idx) => {
    if (part.startsWith("```") && part.endsWith("```")) {
      const inner = part.slice(3, -3).replace(/^[a-zA-Z0-9_-]+\n/, "");
      return (
        <pre key={idx}>
          <code>{inner}</code>
        </pre>
      );
    }
    if (part.startsWith("$$") && part.endsWith("$$")) {
      const expr = part.slice(2, -2).trim();
      try {
        const html = katex.renderToString(expr, { displayMode: true, throwOnError: false });
        return <div key={idx} dangerouslySetInnerHTML={{ __html: html }} />;
      } catch (_) {}
    }
    return (
      <span key={idx} style={{ whiteSpace: "pre-wrap" }}>
        {part}
      </span>
    );
  });
}

export default function ChatView({ llmModels, settings, status, onStatusRefresh }) {
  const [chats, setChats] = useState([]);
  const [currentChatId, setCurrentChatId] = useState(null);
  const [messages, setMessages] = useState([]);
  const [selectedModelId, setSelectedModelId] = useState("");
  const [enableThinking, setEnableThinking] = useState(
    settings?.llm?.defaultThinking !== false
  );
  const [input, setInput] = useState("");
  const [isStreaming, setIsStreaming] = useState(false);
  const [error, setError] = useState("");
  const [historyOpen, setHistoryOpen] = useState(false);

  const abortRef = useRef(null);
  const bottomRef = useRef(null);

  useEffect(() => {
    if (!selectedModelId && llmModels.length > 0) {
      setSelectedModelId(status?.engines?.llm?.modelId || llmModels[0].id);
    }
  }, [llmModels, selectedModelId, status?.engines?.llm?.modelId]);

  const refreshChats = async () => {
    try {
      const res = await listChats();
      setChats(res.chats || []);
    } catch (_) {}
  };

  useEffect(() => {
    refreshChats();
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, isStreaming]);

  const startNewChat = () => {
    setCurrentChatId(null);
    setMessages([]);
    setError("");
    setHistoryOpen(false);
  };

  const openChat = async (id) => {
    try {
      const data = await getChat(id);
      setCurrentChatId(data.id);
      setMessages(data.messages || []);
      if (data.modelId) setSelectedModelId(data.modelId);
      setHistoryOpen(false);
    } catch (err) {
      setError(err.message);
    }
  };

  const handleDeleteChat = async (e, id) => {
    e.stopPropagation();
    await deleteChat(id);
    if (currentChatId === id) {
      startNewChat();
    }
    refreshChats();
  };

  const handleSend = async (e) => {
    e?.preventDefault();
    const text = input.trim();
    if (!text || isStreaming) return;
    setError("");

    const userMsg = { role: "user", content: text };
    const nextMessages = [...messages, userMsg];
    setMessages([...nextMessages, { role: "assistant", content: "", reasoning: "" }]);
    setInput("");
    setIsStreaming(true);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const apiMessages = [
        { role: "system", content: "You are a helpful AI assistant." },
        ...nextMessages.map((m) => ({ role: m.role, content: m.content })),
      ];

      const result = await streamChatCompletion({
        modelId: selectedModelId,
        messages: apiMessages,
        enableThinking,
        signal: controller.signal,
        onDelta: ({ content, reasoning }) => {
          setMessages((prev) => {
            const copy = [...prev];
            copy[copy.length - 1] = { role: "assistant", content, reasoning };
            return copy;
          });
        },
      });

      const finalMessages = [
        ...nextMessages,
        {
          role: "assistant",
          content: result.content,
          reasoning: result.reasoning,
          timings: result.timings,
        },
      ];
      setMessages(finalMessages);

      const saved = await saveChat({
        id: currentChatId || undefined,
        title: nextMessages[0]?.content?.slice(0, 48) || "New Chat",
        modelId: selectedModelId,
        messages: finalMessages,
      });
      setCurrentChatId(saved.id);
      refreshChats();
      onStatusRefresh?.();
    } catch (err) {
      if (err.name !== "AbortError") {
        setError(err.message);
      }
    } finally {
      abortRef.current = null;
      setIsStreaming(false);
    }
  };

  const handleStop = () => {
    abortRef.current?.abort();
  };

  return (
    <div className="chat-layout">
      <div className={`chat-history-panel ${historyOpen ? "open-mobile" : ""}`}>
        <button type="button" className="btn btn-primary" onClick={startNewChat}>
          <Plus size={16} /> New Chat
        </button>
        <div className="chat-list">
          {chats.length === 0 && <div className="muted" style={{ padding: 8 }}>No saved chats yet.</div>}
          {chats.map((c) => (
            <div
              key={c.id}
              className={`chat-item ${currentChatId === c.id ? "active" : ""}`}
              onClick={() => openChat(c.id)}
            >
              <span className="chat-item-title">{c.title}</span>
              <button
                type="button"
                className="btn btn-sm"
                style={{ padding: 3 }}
                onClick={(e) => handleDeleteChat(e, c.id)}
                title="Delete chat"
              >
                <Trash2 size={12} />
              </button>
            </div>
          ))}
        </div>
      </div>

      <div className="chat-main">
        <div className="chat-toolbar">
          <div className="topbar-group">
            <button
              type="button"
              className="btn btn-sm mobile-only"
              onClick={() => setHistoryOpen((v) => !v)}
            >
              <History size={14} /> Chats
            </button>
            <select
              className="select"
              style={{ width: "auto", minWidth: 200, maxWidth: 340, padding: "6px 10px" }}
              value={selectedModelId}
              onChange={(e) => setSelectedModelId(e.target.value)}
            >
              {llmModels.length === 0 && <option value="">No GGUF models in models/llm/</option>}
              {llmModels.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            className={`btn btn-sm ${enableThinking ? "btn-primary" : ""}`}
            onClick={() => setEnableThinking((v) => !v)}
            title="Toggle model reasoning/thinking output"
          >
            <Brain size={14} /> Thinking: {enableThinking ? "ON" : "OFF"}
          </button>
        </div>

        <div className="chat-messages">
          {messages.length === 0 && (
            <div style={{ margin: "auto", textAlign: "center", maxWidth: 420 }}>
              <h3 style={{ marginBottom: 6 }}>Local Uncensored AI</h3>
              <p className="muted">
                프롬프트를 입력하면 선택된 로컬 GGUF 모델이 자동으로 로드되어 스트리밍으로 응답합니다.
              </p>
            </div>
          )}

          {messages.map((m, idx) => (
            <div key={idx} className={`msg-row ${m.role}`}>
              {m.role === "assistant" && m.reasoning && (
                <details className="thinking-box">
                  <summary>Thinking Process</summary>
                  <div className="thinking-text">{m.reasoning}</div>
                </details>
              )}
              <div className="msg-bubble">
                {m.content ? (
                  renderFormattedText(m.content)
                ) : (
                  <span className="muted">{isStreaming && idx === messages.length - 1 ? "Thinking / Generating..." : ""}</span>
                )}
              </div>
              {m.timings?.predicted_per_second && (
                <span className="muted" style={{ fontSize: 11 }}>
                  {m.timings.predicted_per_second.toFixed(1)} tok/s
                </span>
              )}
            </div>
          ))}
          <div ref={bottomRef} />
        </div>

        {error && (
          <div style={{ padding: "8px 14px", color: "var(--danger)", fontSize: 13 }}>
            Error: {error}
          </div>
        )}

        <form className="chat-composer" onSubmit={handleSend}>
          <textarea
            className="textarea"
            style={{ minHeight: 44, maxHeight: 160 }}
            rows={2}
            placeholder="메시지를 입력하세요... (Enter 전송, Shift+Enter 줄바꿈)"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                handleSend();
              }
            }}
          />
          {isStreaming ? (
            <button type="button" className="btn btn-danger" onClick={handleStop}>
              <Square size={16} /> Stop
            </button>
          ) : (
            <button type="submit" className="btn btn-primary" disabled={!input.trim() || llmModels.length === 0}>
              <Send size={16} /> Send
            </button>
          )}
        </form>
      </div>
    </div>
  );
}
