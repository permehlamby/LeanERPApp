import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// The core's HTTP API sends no CORS headers, so a browser app cannot call it cross-origin.
// In development the dev server forwards /core/* to the core (same origin for the browser). The core stays untouched.
// For production, serve the app and a reverse proxy for /core on one origin (see SETUP.md).
const target = process.env.CORE_PROXY_TARGET ?? "http://localhost:5000";

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: { "/core": { target, changeOrigin: true, rewrite: (p: string) => p.replace(/^\/core/, "") } },
  },
  test: { include: ["tests/**/*.test.ts"] },
} as never);
