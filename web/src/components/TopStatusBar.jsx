import { Cpu, PowerOff } from "lucide-react";

export default function TopStatusBar({ status, onUnloadLlm, onUnloadImage }) {
  const llm = status?.engines?.llm;
  const image = status?.engines?.image;
  const gpu = status?.gpu;

  const activeEngine =
    llm?.status === "ready" || llm?.status === "starting"
      ? { kind: "LLM", slot: llm, onUnload: onUnloadLlm }
      : image?.status === "ready" || image?.status === "starting"
        ? { kind: "Image", slot: image, onUnload: onUnloadImage }
        : null;

  return (
    <header className="topbar">
      <div className="topbar-group">
        {activeEngine ? (
          <div className="pill">
            <span className={`dot ${activeEngine.slot.status}`} />
            <span>
              <strong>{activeEngine.kind}:</strong> {activeEngine.slot.modelName || activeEngine.slot.modelId}
              {activeEngine.slot.status === "starting" ? " (Loading...)" : ""}
            </span>
            <button
              type="button"
              className="btn btn-sm"
              style={{ padding: "2px 6px", marginLeft: 4 }}
              onClick={activeEngine.onUnload}
              title="Unload active model from VRAM"
            >
              <PowerOff size={12} />
            </button>
          </div>
        ) : (
          <div className="pill">
            <span className="dot" />
            <span>Idle (VRAM Free)</span>
          </div>
        )}

        <span className="badge">
          VRAM: {status?.vramMode === "concurrent" ? "Concurrent" : "Exclusive"}
        </span>
      </div>

      <div className="topbar-group">
        {gpu?.available ? (
          <div className="pill" title={gpu.name}>
            <Cpu size={14} />
            <span>{gpu.name.replace("NVIDIA GeForce ", "")}</span>
            <div className="vram-bar-wrap">
              <div className="vram-bar-fill" style={{ width: `${Math.min(100, gpu.memPct || 0)}%` }} />
            </div>
            <span>
              {Math.round(gpu.memUsedMiB)}/{Math.round(gpu.memTotalMiB)} MiB
            </span>
            <span>· {gpu.gpuUtil}%</span>
            <span>· {gpu.tempC}°C</span>
            {gpu.powerW != null && <span>· {gpu.powerW.toFixed(0)}W</span>}
          </div>
        ) : (
          <div className="pill">
            <Cpu size={14} />
            <span>GPU N/A</span>
          </div>
        )}
      </div>
    </header>
  );
}
