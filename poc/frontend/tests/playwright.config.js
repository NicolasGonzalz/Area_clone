import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: ".",
  outputDir: "/tmp/test-results",
  reporter: [["list"], ["json", { outputFile: "/results/e2e.json" }]],
  use: { browserName: "chromium" },
});
