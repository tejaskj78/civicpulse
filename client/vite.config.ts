import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const api = process.env.VITE_DEV_API_PROXY ?? "http://localhost:4000";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5180,
    strictPort: true, // fail loudly instead of silently using another port
    proxy: {
      "/api": { target: api, changeOrigin: true },
      "/socket.io": { target: api, ws: true, changeOrigin: true },
      "/uploads": { target: api, changeOrigin: true },
    },
  },
  build: {
    sourcemap: true,
    // deck.gl (heatmap mode) is split automatically via dynamic import().
    chunkSizeWarningLimit: 1100,
  },
  test: {
    environment: "jsdom",
  },
});
