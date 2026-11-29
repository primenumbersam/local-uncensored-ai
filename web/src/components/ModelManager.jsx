import { useState } from "react";
import { Play, Square, FileCode2 } from "lucide-react";
import { formatBytes, loadLlmModel, unloadLlmModel, loadImageModel, unloadImageModel } from "../services/api";

export default function ModelManager({ llmModels, imageModels, status, onRefresh }) {
  const [busyId, setBusyId] = useState(null);
  const [error, setError] = useState("");

  const activeLlm = status?.engines?.llm;
  const activeImage = status?.engines?.image;

  const handleAction = async (id, fn) => {
    setError("");
    setBusyId(id);
    try {
      await fn();
      await onRefresh();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {error && (
        <div className="card" style={{ borderColor: "var(--danger)", color: "var(--danger)" }}>
          {error}
        </div>
      )}

      <section className="card">
        <h3 style={{ marginTop: 0 }}>LLM Models (models/llm/)</h3>
        {llmModels.length === 0 ? (
          <p className="muted">No .gguf models found in models/llm/.</p>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {llmModels.map((m) => {
              const isActive = activeLlm?.status === "ready" && activeLlm?.modelId === m.id;
              return (
                <div
                  key={m.id}
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: 12,
                    padding: 12,
                    borderRadius: 8,
                    background: "var(--surface-2)",
                    flexWrap: "wrap",
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 600 }}>{m.name}</div>
                    <div className="muted">
                      {m.filename} · {formatBytes(m.sizeBytes)}
                      {m.supportsThinking ? " · Thinking supported" : ""}
                    </div>
                  </div>
                  {isActive ? (
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      disabled={busyId === m.id}
                      onClick={() => handleAction(m.id, unloadLlmModel)}
                    >
                      <Square size={14} /> Unload
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={busyId === m.id}
                      onClick={() => handleAction(m.id, () => loadLlmModel(m.id))}
                    >
                      <Play size={14} /> {busyId === m.id ? "Loading..." : "Load"}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section className="card">
        <h3 style={{ marginTop: 0 }}>Image Models (models/image/)</h3>
        {imageModels.length === 0 ? (
          <p className="muted">No image models found in models/image/.</p>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {imageModels.map((m) => {
              const isActive = activeImage?.status === "ready" && activeImage?.modelId === m.id;
              return (
                <div
                  key={m.id}
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: 12,
                    padding: 12,
                    borderRadius: 8,
                    background: "var(--surface-2)",
                    flexWrap: "wrap",
                  }}
                >
                  <div style={{ flex: 1, minWidth: 220 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                      <strong>{m.name}</strong>
                      <span className="badge">{m.type}</span>
                      {(m.capabilities || []).map((c) => (
                        <span key={c} className="badge">
                          {c.toUpperCase()}
                        </span>
                      ))}
                      {m.hasManifest && <span className="badge">model.json</span>}
                    </div>
                    <div className="muted" style={{ marginTop: 4 }}>
                      {formatBytes(m.sizeBytes)}
                      {m.files
                        ? ` · Components: ${Object.entries(m.files)
                            .map(([k, v]) => `${k}=${v}`)
                            .join(", ")}`
                        : ` · ${m.id}`}
                    </div>
                  </div>
                  {isActive ? (
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      disabled={busyId === m.id}
                      onClick={() => handleAction(m.id, unloadImageModel)}
                    >
                      <Square size={14} /> Unload
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={busyId === m.id}
                      onClick={() => handleAction(m.id, () => loadImageModel(m.id))}
                    >
                      <Play size={14} /> {busyId === m.id ? "Loading..." : "Load"}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section className="card">
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
          <FileCode2 size={16} />
          <strong>Adding Custom / Multi-File Image Models</strong>
        </div>
        <p className="muted" style={{ marginTop: 0 }}>
          단일 체크포인트(<code>.safetensors</code>, <code>.gguf</code>, <code>.ckpt</code>)는{" "}
          <code>models/image/</code> 아래에 바로 두고, Flux / Qwen-Image / Z-Image / SD3.5 등 멀티파일 모델은
          하위 폴더에 파일들과 함께 <code>model.json</code>을 넣으면 자동으로 매핑됩니다.
        </p>
      </section>
    </div>
  );
}
