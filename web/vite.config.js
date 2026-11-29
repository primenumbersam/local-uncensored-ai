import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  build: {
    outDir: "dist",
    emptyOutDir: true,
  },
  server: {
    port: 5173,
    host: true,
    proxy: {
      "/api": { target: "http://127.0.0.1:3000", changeOrigin: true },
      "/v1": { target: "http://127.0.0.1:3000", changeOrigin: true },
      "/outputs": { target: "http://127.0.0.1:3000", changeOrigin: true },
    },
  },
});
