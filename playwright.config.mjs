import { existsSync } from 'node:fs';
import { defineConfig } from '@playwright/test';

const brave =
  process.env.BRAVE_PATH ??
  'C:/Program Files/BraveSoftware/Brave-Browser/Application/brave.exe';

export default defineConfig({
  testDir: './tests/browser',
  workers: 1,
  use: {
    baseURL: 'http://127.0.0.1:4173',
    launchOptions: existsSync(brave) ? { executablePath: brave } : {},
  },
  webServer: [
    {
      command: 'npm run preview -- --host 127.0.0.1 --port 4173 --strictPort',
      url: 'http://127.0.0.1:4173',
      reuseExistingServer: false,
    },
    {
      command:
        'npm run dev -- --host 127.0.0.1 --port 4174 --strictPort --bypass-lock',
      url: 'http://127.0.0.1:4174',
      reuseExistingServer: false,
    },
  ],
});
