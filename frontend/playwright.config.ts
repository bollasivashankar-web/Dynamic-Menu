import { defineConfig } from "@playwright/test";
import { randomBytes } from "node:crypto";
process.env.ADMIN_PASSWORD ??= randomBytes(20).toString("hex");
process.env.JWT_SECRET ??= randomBytes(40).toString("hex");
export default defineConfig({
  testDir: "e2e",
  timeout: 65000,
  use: {
    baseURL: "http://127.0.0.1:5173",
    channel: process.env.BROWSER_CHANNEL || "msedge",
  },
  webServer: [
    {
      cwd: "../backend",
      command: "python -m app.auth && python -m uvicorn main:app --port 8000",
      url: "http://127.0.0.1:8000/health",
      env: {
        APP_ENV: "testing",
        TABLE_NAME: "MenuBrowserTests",
        TENANT: randomBytes(8).toString("hex"),
        ADMIN_USER: "admin",
        DYNAMODB_ENDPOINT: "http://127.0.0.1:8100",
        ORIGIN: "http://127.0.0.1:5173",
        REDIS_URL: "redis://127.0.0.1:6381/1",
      },
    },
    {
      command: "npm run dev -- --host 127.0.0.1 --strictPort",
      url: "http://127.0.0.1:5173",
    },
  ],
});
