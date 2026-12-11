import { useState, useEffect, useRef } from "react";
import katex from "katex";
import {
  Plus,
  Trash2,
  Send,
  Square,
  History,
  Brain,
  Settings2,
  UserPlus,
} from "lucide-react";
import {
  listChats,
  getChat,
  saveChat,
  deleteChat,
  listCharacters,
  streamChatCompletion,
} from "../services/api";
import CharacterModal from "./CharacterModal";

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

  const [characters, setCharacters] = useState([]);
  const [activeCharacterId, setActiveCharacterId] = useState("");
  const [modalCharacter, setModalCharacter] = useState(undefined); // undefined = closed, null = new, object = edit

  const abortRef = useRef(null);
  const bottomRef = useRef(null);

  const activeCharacter =
    characters.find((c) => c.id === activeCharacterId) || characters[0] || null;

  useEffect(() => {
    if (!selectedModelId && llmModels.length > 0) {
      const preferred =
        llmModels.find((m) => /qwen/i.test(m.id || m.name)) || llmModels[0];
      setSelectedModelId(status?.engines?.llm?.modelId || preferred.id);
    }
  }, [llmModels, selectedModelId, status?.engines?.llm?.modelId]);

  const refreshChats = async () => {
    try {
      const res = await listChats();
      setChats(res.chats || []);
    } catch (_) {}
  };

  const refreshCharacters = async (preferId) => {
    try {
      const res = await listCharacters();
      const list = res.characters || [];
      setCharacters(list);
      if (preferId && list.some((c) => c.id === preferId)) {
        setActiveCharacterId(preferId);
      } else if (list.length > 0) {
        setActiveCharacterId((prev) =>
          prev && list.some((c) => c.id === prev) ? prev : list[0].id
        );
      }
    } catch (_) {}
  };

  useEffect(() => {
    refreshChats();
    refreshCharacters();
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
      if (data.characterId && characters.some((c) => c.id === data.characterId)) {
        setActiveCharacterId(data.characterId);
      }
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

  const handleCharacterChange = (newId) => {
    setActiveCharacterId(newId);
    if (messages.length > 0) {
      setCurrentChatId(null);
      setMessages([]);
    }
    setError("");
  };

  const handleSend = async (e) => {
    e?.preventDefault();
    const text = input.trim();
    if (!text || isStreaming) return;
    setError("");

    const baseMessages =
      messages.length === 0 && activeCharacter?.greeting
        ? [{ role: "assistant", content: activeCharacter.greeting }]
        : messages;

    const userMsg = { role: "user", content: text };
    const nextMessages = [...baseMessages, userMsg];
    setMessages([...nextMessages, { role: "assistant", content: "", reasoning: "" }]);
    setInput("");
    setIsStreaming(true);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const systemContent =
        activeCharacter?.systemPrompt?.trim() || "You are a helpful AI assistant.";
      const apiMessages = [
        { role: "system", content: systemContent },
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

      const titlePrefix = activeCharacter?.name ? `[${activeCharacter.name}] ` : "";
      const saved = await saveChat({
        id: currentChatId || undefined,
        title: `${titlePrefix}${userMsg.content}`.slice(0, 48),
        modelId: selectedModelId,
        characterId: activeCharacter?.id || null,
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

  const avatarSrc = activeCharacter?.avatarUrl || "/avatars/default-companion.png";
  const charName = activeCharacter?.name || "AI Companion";

  return (
    <div className="chat-layout">
      <div className={`chat-history-panel ${historyOpen ? "open-mobile" : ""}`}>
        <button type="button" className="btn btn-primary" onClick={startNewChat}>
          <Plus size={16} /> New Chat
        </button>
        <div className="chat-list">
          {chats.length === 0 && (
            <div className="muted" style={{ padding: 8 }}>
              No saved chats yet.
            </div>
          )}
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

            <div className="char-bar-pill">
              <img src={avatarSrc} alt={charName} className="char-avatar-sm" />
              <select
                className="select char-select"
                value={activeCharacter?.id || ""}
                onChange={(e) => handleCharacterChange(e.target.value)}
                title="대화할 캐릭터 선택"
              >
                {characters.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="btn btn-sm char-icon-btn"
                onClick={() => activeCharacter && setModalCharacter(activeCharacter)}
                title="현재 캐릭터 설정 편집"
                disabled={!activeCharacter}
              >
                <Settings2 size={14} />
              </button>
              <button
                type="button"
                className="btn btn-sm char-icon-btn"
                onClick={() => setModalCharacter(null)}
                title="새 캐릭터 만들기"
              >
                <UserPlus size={14} />
              </button>
            </div>
          </div>

          <div className="topbar-group chat-model-group">
            <select
              className="select chat-model-select"
              value={selectedModelId}
              onChange={(e) => setSelectedModelId(e.target.value)}
            >
              {llmModels.length === 0 && (
                <option value="">No GGUF models in models/llm/</option>
              )}
              {llmModels.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>

            <button
              type="button"
              className={`btn btn-sm chat-thinking-btn ${enableThinking ? "btn-primary" : ""}`}
              onClick={() => setEnableThinking((v) => !v)}
              title="Toggle model reasoning/thinking output"
            >
              <Brain size={14} /> Thinking: {enableThinking ? "ON" : "OFF"}
            </button>
          </div>
        </div>

        <div className="chat-messages">
          {messages.length === 0 && (
            <div className="char-hero">
              <img src={avatarSrc} alt={charName} className="char-avatar-hero" />
              <h3 className="char-hero-name">{charName}</h3>
              {activeCharacter?.tagline && (
                <p className="muted char-hero-tagline">{activeCharacter.tagline}</p>
              )}
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => activeCharacter && setModalCharacter(activeCharacter)}
                style={{ marginTop: 4 }}
              >
                <Settings2 size={13} /> 캐릭터 프롬프트 · 프로필 편집
              </button>

              {activeCharacter?.greeting && (
                <div className="char-greeting-wrap">
                  <div className="msg-row assistant" style={{ maxWidth: "100%" }}>
                    <div className="msg-assistant-layout">
                      <img src={avatarSrc} alt={charName} className="char-avatar-msg" />
                      <div className="msg-assistant-body">
                        <span className="char-msg-name">{charName}</span>
                        <div className="msg-bubble">{activeCharacter.greeting}</div>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {messages.map((m, idx) => (
            <div key={idx} className={`msg-row ${m.role}`}>
              {m.role === "assistant" ? (
                <div className="msg-assistant-layout">
                  <img src={avatarSrc} alt={charName} className="char-avatar-msg" />
                  <div className="msg-assistant-body">
                    <span className="char-msg-name">{charName}</span>
                    {m.reasoning && (
                      <details className="thinking-box">
                        <summary>Thinking Process</summary>
                        <div className="thinking-text">{m.reasoning}</div>
                      </details>
                    )}
                    <div className="msg-bubble">
                      {m.content ? (
                        renderFormattedText(m.content)
                      ) : (
                        <span className="muted">
                          {isStreaming && idx === messages.length - 1
                            ? "생각하고 답장을 적는 중..."
                            : ""}
                        </span>
                      )}
                    </div>
                    {m.timings?.predicted_per_second && (
                      <span className="muted" style={{ fontSize: 11 }}>
                        {m.timings.predicted_per_second.toFixed(1)} tok/s
                      </span>
                    )}
                  </div>
                </div>
              ) : (
                <div className="msg-bubble">{renderFormattedText(m.content)}</div>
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
            placeholder={`${charName}에게 메시지 보내기... (Enter 전송, Shift+Enter 줄바꿈)`}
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
            <button
              type="submit"
              className="btn btn-primary chat-send-btn"
              disabled={!input.trim() || llmModels.length === 0}
              aria-label="Send"
              title="Send"
            >
              <Send size={16} />
            </button>
          )}
        </form>
      </div>

      {modalCharacter !== undefined && (
        <CharacterModal
          character={modalCharacter}
          canDelete={characters.length > 1}
          onClose={() => setModalCharacter(undefined)}
          onSaved={(saved) => {
            setModalCharacter(undefined);
            refreshCharacters(saved.id);
          }}
          onDeleted={() => {
            setModalCharacter(undefined);
            setCurrentChatId(null);
            setMessages([]);
            refreshCharacters();
          }}
        />
      )}
    </div>
  );
}
