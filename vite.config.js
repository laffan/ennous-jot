import { defineConfig } from "vite";

// `tauri ios dev` sets TAURI_DEV_HOST to the Mac's address on the network
// and fetches the page from there. Port 5183, so Ennous's 5173 can run too.
const host = process.env.TAURI_DEV_HOST;

export default defineConfig({
  clearScreen: false,
  server: host
    ? { host, port: 5183, strictPort: true, hmr: { protocol: "ws", host, port: 5184 } }
    : { port: 5183, strictPort: true },
  envPrefix: ["VITE_", "TAURI_"],
  build: {
    target: ["es2021", "chrome100", "safari15"],
    minify: !process.env.TAURI_DEBUG ? "esbuild" : false,
    sourcemap: !!process.env.TAURI_DEBUG,
    chunkSizeWarningLimit: 1500,
  },
});
