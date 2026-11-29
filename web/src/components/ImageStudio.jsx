import { useState, useEffect } from "react";
import { Sparkles, Upload, Trash2, Download, Wand2, X } from "lucide-react";
import {
  generateImage,
  editImage,
  listOutputs,
  deleteOutput,
} from "../services/api";

const SIZE_OPTIONS = ["512x512", "512x1024", "1024x512", "768x768", "1024x1024", "auto"];

export default function ImageStudio({ imageModels, status, onStatusRefresh }) {
  const [selectedModelId, setSelectedModelId] = useState("");
  const [mode, setMode] = useState("t2i"); // t2i | i2i
  const [prompt, setPrompt] = useState("");
  const [size, setSize] = useState("512x512");
  const [refImage, setRefImage] = useState(null); // { dataUrl, name, mime }
  const [outputs, setOutputs] = useState([]);
  const [isGenerating, setIsGenerating] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState("");
  const [previewItem, setPreviewItem] = useState(null);

  useEffect(() => {
    if (!selectedModelId && imageModels.length > 0) {
      setSelectedModelId(status?.engines?.image?.modelId || imageModels[0].id);
    }
  }, [imageModels, selectedModelId, status?.engines?.image?.modelId]);

  const activeModel = imageModels.find((m) => m.id === selectedModelId) || imageModels[0];

  const refreshOutputs = async () => {
    try {
      const res = await listOutputs();
      setOutputs(res.outputs || []);
    } catch (_) {}
  };

  useEffect(() => {
    refreshOutputs();
  }, []);

  useEffect(() => {
    if (!isGenerating) return undefined;
    const t0 = Date.now();
    const timer = setInterval(() => {
      setElapsed(Math.floor((Date.now() - t0) / 1000));
    }, 500);
    return () => clearInterval(timer);
  }, [isGenerating]);

  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setRefImage({
        dataUrl: reader.result,
        name: file.name,
        mime: file.type || "image/png",
      });
    };
    reader.readAsDataURL(file);
  };

  const handleGenerate = async (e) => {
    e.preventDefault();
    if (!prompt.trim() || isGenerating) return;
    if (mode === "i2i" && !refImage) {
      setError("이미지 편집(I2I) 모드에서는 참조 이미지를 선택해야 합니다.");
      return;
    }

    setError("");
    setElapsed(0);
    setIsGenerating(true);
    try {
      if (mode === "i2i") {
        await editImage({
          modelId: selectedModelId,
          prompt: prompt.trim(),
          size,
          imageBase64: refImage.dataUrl,
          imageMime: refImage.mime,
          imageName: refImage.name,
        });
      } else {
        await generateImage({
          modelId: selectedModelId,
          prompt: prompt.trim(),
          size: size === "auto" ? "512x512" : size,
        });
      }
      await refreshOutputs();
      onStatusRefresh?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setIsGenerating(false);
    }
  };

  const handleDelete = async (id) => {
    await deleteOutput(id);
    if (previewItem?.id === id) setPreviewItem(null);
    refreshOutputs();
  };

  const handleUseForEdit = async (item) => {
    try {
      const res = await fetch(item.url);
      const blob = await res.blob();
      const reader = new FileReader();
      reader.onload = () => {
        setRefImage({
          dataUrl: reader.result,
          name: item.filename,
          mime: blob.type || "image/png",
        });
        setMode("i2i");
        setPreviewItem(null);
      };
      reader.readAsDataURL(blob);
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div className="image-studio-layout">
      <form className="card" onSubmit={handleGenerate} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <div>
          <label className="muted" style={{ display: "block", marginBottom: 4 }}>Image Model</label>
          <select
            className="select"
            value={selectedModelId}
            onChange={(e) => setSelectedModelId(e.target.value)}
          >
            {imageModels.length === 0 && <option value="">No models in models/image/</option>}
            {imageModels.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name} ({m.type})
              </option>
            ))}
          </select>
          {activeModel && (
            <div style={{ display: "flex", gap: 6, marginTop: 6, flexWrap: "wrap" }}>
              <span className="badge">{activeModel.type}</span>
              {(activeModel.capabilities || []).map((cap) => (
                <span key={cap} className="badge">
                  {cap.toUpperCase()}
                </span>
              ))}
            </div>
          )}
        </div>

        <div style={{ display: "flex", gap: 6 }}>
          <button
            type="button"
            className={`btn ${mode === "t2i" ? "btn-primary" : ""}`}
            style={{ flex: 1 }}
            onClick={() => setMode("t2i")}
          >
            Text → Image
          </button>
          <button
            type="button"
            className={`btn ${mode === "i2i" ? "btn-primary" : ""}`}
            style={{ flex: 1 }}
            onClick={() => setMode("i2i")}
          >
            Image Edit (I2I)
          </button>
        </div>

        {mode === "i2i" && (
          <div>
            <label className="muted" style={{ display: "block", marginBottom: 4 }}>Reference Image</label>
            <label className="btn" style={{ width: "100%" }}>
              <Upload size={15} /> {refImage ? refImage.name : "Choose Image"}
              <input type="file" accept="image/*" hidden onChange={handleFileChange} />
            </label>
            {refImage && (
              <img
                src={refImage.dataUrl}
                alt="Reference"
                style={{ width: "100%", maxHeight: 180, objectFit: "contain", marginTop: 8, borderRadius: 8 }}
              />
            )}
          </div>
        )}

        <div>
          <label className="muted" style={{ display: "block", marginBottom: 4 }}>Prompt</label>
          <textarea
            className="textarea"
            rows={4}
            placeholder={
              mode === "i2i"
                ? "편집 지시 입력 (예: change outfit to a black leather jacket)"
                : "생성할 이미지 프롬프트 입력..."
            }
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
          />
        </div>

        <div>
          <label className="muted" style={{ display: "block", marginBottom: 4 }}>Output Size</label>
          <select className="select" value={size} onChange={(e) => setSize(e.target.value)}>
            {SIZE_OPTIONS.filter((s) => mode === "i2i" || s !== "auto").map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>

        {error && <div style={{ color: "var(--danger)", fontSize: 13 }}>{error}</div>}

        <button
          type="submit"
          className="btn btn-primary"
          disabled={isGenerating || !prompt.trim() || imageModels.length === 0}
        >
          <Sparkles size={16} />
          {isGenerating ? `Generating... (${elapsed}s)` : mode === "i2i" ? "Run Image Edit" : "Generate Image"}
        </button>
      </form>

      <div>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
          <h3 style={{ margin: 0 }}>Gallery ({outputs.length})</h3>
        </div>
        {outputs.length === 0 ? (
          <div className="card muted">생성된 이미지가 없습니다.</div>
        ) : (
          <div className="gallery-grid">
            {outputs.map((item) => (
              <div key={item.id} className="gallery-card">
                <img
                  src={item.url}
                  alt={item.prompt || item.filename}
                  className="gallery-thumb"
                  onClick={() => setPreviewItem(item)}
                />
                <div className="gallery-meta">
                  <div className="gallery-prompt">{item.prompt || item.filename}</div>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <span className="muted" style={{ fontSize: 11 }}>
                      {item.mode?.toUpperCase()} {item.elapsedSec ? `· ${item.elapsedSec}s` : ""}
                    </span>
                    <div style={{ display: "flex", gap: 4 }}>
                      <button
                        type="button"
                        className="btn btn-sm"
                        style={{ padding: 4 }}
                        title="Use in Image Edit"
                        onClick={() => handleUseForEdit(item)}
                      >
                        <Wand2 size={13} />
                      </button>
                      <a
                        className="btn btn-sm"
                        style={{ padding: 4 }}
                        href={item.url}
                        download={item.filename}
                        title="Download"
                      >
                        <Download size={13} />
                      </a>
                      <button
                        type="button"
                        className="btn btn-sm btn-danger"
                        style={{ padding: 4 }}
                        onClick={() => handleDelete(item.id)}
                        title="Delete"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {previewItem && (
        <div className="modal-backdrop" onClick={() => setPreviewItem(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <strong>{previewItem.filename}</strong>
              <button type="button" className="btn btn-sm" onClick={() => setPreviewItem(null)}>
                <X size={14} />
              </button>
            </div>
            <img src={previewItem.url} alt={previewItem.prompt} className="modal-img" />
            {previewItem.prompt && <div className="muted">{previewItem.prompt}</div>}
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
              <button type="button" className="btn btn-sm" onClick={() => handleUseForEdit(previewItem)}>
                <Wand2 size={14} /> Edit this image
              </button>
              <a className="btn btn-sm btn-primary" href={previewItem.url} download={previewItem.filename}>
                <Download size={14} /> Download
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
