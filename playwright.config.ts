import { defineConfig } from "@playwright/test";

export default defineConfig({
  fullyParallel: true,
  testDir: "tests/ui",
  timeout: 20000,
  use: {
    baseURL: "http://127.0.0.1:1432",
    channel: process.env.JOYCE_BROWSER,
    screenshot: "only-on-failure",
  },
  webServer: {
    command: "npm run dev -- --host 127.0.0.1 --port 1432",
    url: "http://127.0.0.1:1432",
  },
});
