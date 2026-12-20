import { defineConfig } from "@playwright/test";
import { randomBytes } from "node:crypto";
process.env.ADMIN_PASSWORD ??= randomBytes(20).toString("hex");
process.env.JWT_SECRET ??= randomBytes(40).toString("hex");
export default defineConfig({
  testDir: "e2e",
  timeout: 65000,
  use: {
    baseURL: "http://127.0.0.1:5189",
    channel: process.env.BROWSER_CHANNEL || "msedge",
  },
  webServer: [
    {
      cwd: "../backend",
      command:
        "python -m tests.browser_users && python -m uvicorn main:app --port 8029",
      url: "http://127.0.0.1:8029/health",
      env: {
        APP_ENV: "testing",
        TABLE_NAME: "MenuBrowserTests",
        TENANT: randomBytes(8).toString("hex"),
        ADMIN_USER: "admin",
        DYNAMODB_ENDPOINT: "http://127.0.0.1:8100",
        ORIGIN: "http://127.0.0.1:5189",
        REDIS_URL: "redis://127.0.0.1:6381/1",
      },
    },
    {
      command:
        "npm run build && npx vite preview --mode browser-test --host 127.0.0.1 --strictPort --port 5189",
      url: "http://127.0.0.1:5189",
    },
  ],
});
