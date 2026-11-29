import { MessageSquare, Image as ImageIcon, Boxes, Settings } from "lucide-react";

const NAV_ITEMS = [
  { id: "chat", label: "Chat", icon: MessageSquare },
  { id: "images", label: "Images", icon: ImageIcon },
  { id: "models", label: "Models", icon: Boxes },
  { id: "settings", label: "Settings", icon: Settings },
];

export default function Sidebar({ activeTab, onSelectTab, hostname, tailscale }) {
  return (
    <aside className="sidebar">
      <div className="brand">
        <img src="/icons/icon.svg" alt="Local Uncensored AI" className="brand-icon" />
        <div>
          <div className="brand-title">Local Uncensored AI</div>
          <div className="brand-sub">{hostname || "Linux + NVIDIA"}</div>
        </div>
      </div>

      {NAV_ITEMS.map((item) => {
        const Icon = item.icon;
        return (
          <button
            key={item.id}
            type="button"
            className={`nav-btn ${activeTab === item.id ? "active" : ""}`}
            onClick={() => onSelectTab(item.id)}
          >
            <Icon size={18} />
            <span>{item.label}</span>
          </button>
        );
      })}

      <div className="sidebar-footer">
        <div>Tailscale: {tailscale?.running ? tailscale.dnsName || "Connected" : "Local / Off"}</div>
        <div style={{ marginTop: 4 }}>Phase 1 · Chat &amp; Image PWA</div>
      </div>
    </aside>
  );
}
