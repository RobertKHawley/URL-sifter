import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const rootDir = fileURLToPath(new URL(".", import.meta.url));

export default defineConfig(({ mode }) => {
  const browser = mode === "firefox" ? "firefox" : "chrome";

  return {
    root: `${rootDir}src/app`,
    base: "./",
    publicDir: `${rootDir}public`,
    plugins: [react()],
    build: {
      outDir: `${rootDir}dist/${browser}`,
      emptyOutDir: true,
      target: browser === "firefox" ? "firefox121" : "chrome116",
      sourcemap: false,
      rollupOptions: {
        input: `${rootDir}src/app/app.html`,
      },
    },
  };
});
