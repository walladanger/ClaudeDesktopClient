import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
export default defineConfig({
  plugins: [react()],
  base: "./",
  build: { target: "esnext", outDir: "dist-preview", emptyOutDir: true, rollupOptions: { input: "preview.html", output: { inlineDynamicImports: true, entryFileNames: "app.js" } } },
});
