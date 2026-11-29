import { useState, useEffect, useCallback } from "react";
import Sidebar from "./components/Sidebar";
import TopStatusBar from "./components/TopStatusBar";
import ChatView from "./components/ChatView";
import ImageStudio from "./components/ImageStudio";
import ModelManager from "./components/ModelManager";
import SettingsView from "./components/SettingsView";
import {
  getStatus,
  getModels,
  getSettings,
  unloadLlmModel,
  unloadImageModel,
} from "./services/api";

const VALID_TABS = new Set(["chat", "images", "models", "settings"]);

function readTabFromHash() {
  const raw = window.location.hash.replace(/^#\/?/, "").split("/")[0];
  return VALID_TABS.has(raw) ? raw : "chat";
}

export default function App() {
  const [activeTab, setActiveTab] = useState(readTabFromHash);
  const [theme, setTheme] = useState(() => localStorage.getItem("theme") || "dark");
  const [status, setStatus] = useState(null);
  const [models, setModels] = useState({ llm: [], image: [] });
  const [settings, setSettings] = useState(null);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    localStorage.setItem("theme", theme);
  }, [theme]);

  useEffect(() => {
    const onHash = () => setActiveTab(readTabFromHash());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const selectTab = (tab) => {
    setActiveTab(tab);
    window.location.hash = `#/${tab}`;
  };

  const refreshStatus = useCallback(async () => {
    try {
      const s = await getStatus();
      setStatus(s);
    } catch (_) {}
  }, []);

  const refreshAll = useCallback(async () => {
    try {
      const [s, m, cfg] = await Promise.all([getStatus(), getModels(), getSettings()]);
      setStatus(s);
      setModels(m);
      setSettings(cfg);
      if (cfg?.theme && !localStorage.getItem("theme")) {
        setTheme(cfg.theme);
      }
    } catch (_) {}
  }, []);

  useEffect(() => {
    refreshAll();
    const timer = setInterval(refreshStatus, 3000);
    return () => clearInterval(timer);
  }, [refreshAll, refreshStatus]);

  return (
    <div className="app-shell">
      <Sidebar
        activeTab={activeTab}
        onSelectTab={selectTab}
        hostname={status?.hostname}
        tailscale={status?.tailscale}
      />

      <div className="main-area">
        <TopStatusBar
          status={status}
          onUnloadLlm={async () => {
            await unloadLlmModel();
            refreshStatus();
          }}
          onUnloadImage={async () => {
            await unloadImageModel();
            refreshStatus();
          }}
        />

        <main className="content-body">
          {activeTab === "chat" && (
            <ChatView
              llmModels={models.llm}
              settings={settings}
              status={status}
              onStatusRefresh={refreshStatus}
            />
          )}
          {activeTab === "images" && (
            <ImageStudio
              imageModels={models.image}
              status={status}
              onStatusRefresh={refreshStatus}
            />
          )}
          {activeTab === "models" && (
            <ModelManager
              llmModels={models.llm}
              imageModels={models.image}
              status={status}
              onRefresh={refreshAll}
            />
          )}
          {activeTab === "settings" && (
            <SettingsView
              settings={settings}
              theme={theme}
              onThemeChange={setTheme}
              status={status}
              onSettingsSaved={(updated) => {
                setSettings(updated);
                refreshStatus();
              }}
            />
          )}
        </main>
      </div>
    </div>
  );
}
