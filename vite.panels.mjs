import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "path";
import { fileURLToPath } from "url";
const __dirname = path.dirname(fileURLToPath(import.meta.url));
export default defineConfig({
  plugins: [react(), tailwindcss()],
  base: "./",
  resolve: { alias: { "@": path.resolve(__dirname, "./src") } },
  build: { target: "esnext", outDir: "dist-panels", emptyOutDir: true,
    rollupOptions: { input: "measure-panels.html", output: { inlineDynamicImports: true, entryFileNames: "app.js" } } },
});
