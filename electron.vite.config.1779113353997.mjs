// electron.vite.config.ts
import path from "node:path";
import { defineConfig, externalizeDepsPlugin } from "electron-vite";
import react from "@vitejs/plugin-react";
var __electron_vite_injected_dirname = "D:\\DataGen-main";
var electron_vite_config_default = defineConfig({
  main: {
    build: {
      outDir: "out/main",
      lib: {
        entry: "electron/main/index.ts",
        formats: ["cjs"],
        fileName: () => "index.cjs"
      },
      rollupOptions: {
        external: ["electron"]
      }
    },
    plugins: [externalizeDepsPlugin()]
  },
  preload: {
    build: {
      outDir: "out/preload",
      lib: {
        entry: "electron/preload/index.ts",
        formats: ["cjs"],
        fileName: () => "index.cjs"
      },
      rollupOptions: {
        external: ["electron"]
      }
    },
    plugins: [externalizeDepsPlugin()]
  },
  renderer: {
    root: ".",
    server: {
      port: 5174,
      strictPort: true
    },
    build: {
      outDir: "out/renderer",
      rollupOptions: {
        input: "index.html"
      }
    },
    resolve: {
      alias: {
        "@": path.resolve(__electron_vite_injected_dirname, "src")
      }
    },
    plugins: [react()]
  }
});
export {
  electron_vite_config_default as default
};
