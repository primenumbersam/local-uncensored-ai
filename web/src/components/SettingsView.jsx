import { useState, useEffect } from "react";
import { Save, ShieldCheck } from "lucide-react";
import { THEMES } from "../themes";
import { updateSettings } from "../services/api";

export default function SettingsView({ settings, theme, onThemeChange, status, onSettingsSaved }) {
  const [form, setForm] = useState(settings);
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState("");

  useEffect(() => {
    if (settings) setForm(settings);
  }, [settings]);

  if (!form) return null;

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    setSavedMsg("");
    try {
      const updated = await updateSettings({ ...form, theme });
      onSettingsSaved?.(updated);
      setSavedMsg("저장되었습니다. 백엔드 옵션은 다음 모델 로드 시 반영됩니다.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSave} style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <section className="card">
        <h3 style={{ marginTop: 0 }}>VRAM &amp; Engine Policy</h3>
        <div className="grid-2">
          <div>
            <label className="muted" style={{ display: "block", marginBottom: 4 }}>VRAM Management Mode</label>
            <select
              className="select"
              value={form.vramMode}
              onChange={(e) => setForm({ ...form, vramMode: e.target.value })}
            >
              <option value="exclusive">Exclusive (8GB GPU 권장 — 전환 시 자동 언로드)</option>
              <option value="concurrent">Concurrent (16GB+ GPU — LLM/Image 동시 상주)</option>
            </select>
          </div>
          <div>
            <label className="muted" style={{ display: "block", marginBottom: 4 }}>Default Thinking Mode</label>
            <select
              className="select"
              value={form.llm?.defaultThinking ? "on" : "off"}
              onChange={(e) =>
                setForm({ ...form, llm: { ...form.llm, defaultThinking: e.target.value === "on" } })
              }
            >
              <option value="on">ON</option>
              <option value="off">OFF</option>
            </select>
          </div>
        </div>
      </section>

      <section className="card">
        <h3 style={{ marginTop: 0 }}>LLM Engine Defaults (llama-server)</h3>
        <div className="grid-2">
          <div>
            <label className="muted" style={{ display: "block", marginBottom: 4 }}>Context Size</label>
            <input
              type="number"
              className="input"
              value={form.llm?.ctxSize ?? 4096}
              onChange={(e) => setForm({ ...form, llm: { ...form.llm, ctxSize: Number(e.target.value) } })}
            />
          </div>
          <div>
            <label className="muted" style={{ display: "block", marginBottom: 4 }}>GPU Layers (-ngl)</label>
            <input
              type="number"
              className="input"
              value={form.llm?.gpuLayers ?? 99}
              onChange={(e) => setForm({ ...form, llm: { ...form.llm, gpuLayers: Number(e.target.value) } })}
            />
          </div>
          <div>
            <label className="muted" style={{ display: "block", marginBottom: 4 }}>CPU Threads</label>
            <input
              type="number"
              className="input"
              value={form.llm?.threads ?? 8}
              onChange={(e) => setForm({ ...form, llm: { ...form.llm, threads: Number(e.target.value) } })}
            />
          </div>
          <div>
            <label className="muted" style={{ display: "block", marginBottom: 4 }}>KV Cache Quantization</label>
            <select
              className="select"
              value={form.llm?.cacheType || "q8_0"}
              onChange={(e) => setForm({ ...form, llm: { ...form.llm, cacheType: e.target.value } })}
            >
              <option value="q8_0">q8_0</option>
              <option value="f16">f16</option>
              <option value="q4_0">q4_0</option>
            </select>
          </div>
        </div>
      </section>

      <section className="card">
        <h3 style={{ marginTop: 0 }}>Image Engine Defaults (sd-server)</h3>
        <div className="grid-2">
          <div>
            <label className="muted" style={{ display: "block", marginBottom: 4 }}>Default Steps</label>
            <input
              type="number"
              className="input"
              value={form.image?.defaultSteps ?? 20}
              onChange={(e) =>
                setForm({ ...form, image: { ...form.image, defaultSteps: Number(e.target.value) } })
              }
            />
          </div>
          <div>
            <label className="muted" style={{ display: "block", marginBottom: 4 }}>CFG Scale</label>
            <input
              type="number"
              step="0.5"
              className="input"
              value={form.image?.defaultCfgScale ?? 5.0}
              onChange={(e) =>
                setForm({ ...form, image: { ...form.image, defaultCfgScale: Number(e.target.value) } })
              }
            />
          </div>
          <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <input
              type="checkbox"
              checked={Boolean(form.image?.offloadToCpu)}
              onChange={(e) =>
                setForm({ ...form, image: { ...form.image, offloadToCpu: e.target.checked } })
              }
            />
            <span>--offload-to-cpu (8GB VRAM 권장)</span>
          </label>
          <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <input
              type="checkbox"
              checked={Boolean(form.image?.vaeTiling)}
              onChange={(e) =>
                setForm({ ...form, image: { ...form.image, vaeTiling: e.target.checked } })
              }
            />
            <span>--vae-tiling</span>
          </label>
        </div>
      </section>

      <section className="card">
        <h3 style={{ marginTop: 0 }}>Theme</h3>
        <div className="theme-grid">
          {THEMES.map((t) => (
            <button
              key={t.id}
              type="button"
              className={`theme-card ${theme === t.id ? "active" : ""}`}
              onClick={() => onThemeChange(t.id)}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
                <span
                  style={{
                    width: 14,
                    height: 14,
                    borderRadius: "50%",
                    background: t.bg,
                    border: `2px solid ${t.primary}`,
                  }}
                />
                <strong style={{ fontSize: 13 }}>{t.name}</strong>
              </div>
              <span className="muted" style={{ fontSize: 11 }}>{t.type}</span>
            </button>
          ))}
        </div>
      </section>

      <section className="card">
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
          <ShieldCheck size={16} />
          <strong>Tailscale VPN &amp; PWA Guide</strong>
        </div>
        <div className="muted" style={{ lineHeight: 1.6 }}>
          <div>
            Tailscale 상태:{" "}
            {status?.tailscale?.running
              ? `Connected (${status.tailscale.dnsName || "active"})`
              : "Not connected on host"}
          </div>
          <div>
            호스트에서 <code>./scripts/setup-tailscale.sh</code> 실행 후 발급되는{" "}
            <code>https://&lt;hostname&gt;.&lt;tailnet&gt;.ts.net</code> 주소로 모바일/PC 브라우저에서 접속해
            &quot;홈 화면에 추가(Install App)&quot;를 누르면 PWA로 바로 사용할 수 있습니다.
          </div>
        </div>
      </section>

      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <button type="submit" className="btn btn-primary" disabled={saving}>
          <Save size={16} /> {saving ? "Saving..." : "Save Settings"}
        </button>
        {savedMsg && <span className="muted">{savedMsg}</span>}
      </div>
    </form>
  );
}
