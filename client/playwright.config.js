import { defineConfig } from '@playwright/test';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const api = 'http://127.0.0.1:5102';
const baseURL = 'http://127.0.0.1:5182';

// Use new, loopback-only processes. A running development API may be
// connected to real data, so it is never reused for these journeys.
export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.pw.js',
  outputDir: join(tmpdir(), 'samadhan-playwright'),
  timeout: 60_000,
  expect: { timeout: 10_000 },
  workers: 1,
  reporter: 'line',
  use: {
    baseURL, browserName: 'chromium', reducedMotion: 'reduce',
    channel: process.env.BROWSER_CHANNEL || (process.platform === 'win32' ? 'msedge' : undefined),
    screenshot: 'only-on-failure',
  },
  webServer: [
    { command: 'node scripts/preview.mjs 5102 5182 --accepted-visit', cwd: '../server', env: { INIT_CWD: resolve('../server') }, url: api + '/api/health', timeout: 120_000 },
    { command: 'npm run dev -- --port 5182 --host 127.0.0.1 --strictPort', url: baseURL,
      env: { VITE_API_URL: api + '/api' }, timeout: 60_000 },
  ],
});
