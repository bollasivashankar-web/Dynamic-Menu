import { defineConfig } from "vite";
import tailwind from "@tailwindcss/vite";
export default defineConfig(({ mode }) => ({
  plugins: [tailwind()],
  server: { proxy: { "/api": "http://127.0.0.1:8000" } },
  preview:
    mode === "browser-test"
      ? { proxy: { "/api": "http://127.0.0.1:8029" } }
      : undefined,
  test: { environment: "jsdom", include: ["src/**/*.test.tsx"] },
}));
