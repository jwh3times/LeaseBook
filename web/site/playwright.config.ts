import { defineConfig } from '@playwright/test';

const baseURL = 'http://127.0.0.1:4373';

export default defineConfig({
  testMatch: 'preview.spec.ts',
  outputDir: '../test-results/site',
  use: { baseURL },
  webServer: { command: 'npm run site:preview', url: baseURL, cwd: '..' },
});
