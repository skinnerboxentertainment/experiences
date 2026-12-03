import { defineConfig, devices } from '@playwright/test';

const PORT = 4173;

/**
 * Render check run before every deploy: each experience must load in a phone-sized
 * browser, draw something, start and survive a few taps without an error.
 */
export default defineConfig({
  testDir: 'smoke',
  testMatch: '**/*.smoke.ts',
  fullyParallel: true,
  // Software WebGL is CPU-heavy; more browsers at once than this starve each other.
  workers: process.env.CI ? 2 : 3,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['github']] : 'list',
  use: {
    baseURL: `http://localhost:${PORT}/`,
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'phone',
      use: {
        ...devices['Pixel 7'],
        launchOptions: {
          // Cloud Claude Code sessions cannot download Playwright's browser but ship
          // Chrome for Testing at CHROME_PATH.
          executablePath: process.env.CLAUDE_CODE_REMOTE === 'true' ? process.env.CHROME_PATH : undefined,
          // Software WebGL, so the check also runs on build machines without a GPU.
          args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
        },
      },
    },
  ],
  webServer: {
    command: `npx vite preview --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}/`,
    reuseExistingServer: !process.env.CI,
  },
});
