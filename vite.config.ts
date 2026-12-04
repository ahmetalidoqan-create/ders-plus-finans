import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { sharedDataPlugin } from "./vite-plugin-shared-data";
import { smsApiPlugin } from "./vite-plugin-sms-api";

const rootDir = fileURLToPath(new URL(".", import.meta.url));

export default defineConfig({
  plugins: [react(), sharedDataPlugin(), smsApiPlugin()],
  resolve: {
    alias: {
      "@": path.resolve(rootDir, "src"),
    },
  },
  server: {
    port: 5173,
    host: true,
  },
});
