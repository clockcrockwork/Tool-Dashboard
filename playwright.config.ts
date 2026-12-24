import { defineConfig, devices } from '@playwright/test';

/**
 * Chromium: the fake microphone (録音の e2e, e2e/records.spec.ts). `--use-fake-ui-for-media-stream` is left out on purpose: it
 * allows every request, so the refusal could not be tested. Without it the request follows the context's permissions (the test
 * grants `microphone`, or not to see the refusal).
 */
/**
 * The full Chromium (`channel: 'chromium'`, its new headless mode), not the headless shell Playwright uses by default: the shell
 * refuses `getUserMedia` (NotSupportedError), so the recording e2e failed on CI (seen 2026-12-09, the first CI run of the
 * stacked PRs). `npx playwright install chromium` installs both.
 */
const chromiumChannel = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ? {} : { channel: 'chromium' };
const chromiumLaunch = {
  ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH } : {}),
  args: ['--use-fake-device-for-media-stream'],
};

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: 'list',
  use: { baseURL: 'http://127.0.0.1:4173', trace: 'retain-on-failure' },
  projects: [
    { name: 'desktop-chromium', use: { ...devices['Desktop Chrome'], ...chromiumChannel, launchOptions: chromiumLaunch } },
    { name: 'mobile-chromium', use: { ...devices['Pixel 7'], ...chromiumChannel, launchOptions: chromiumLaunch } },
    // WebKit on the hosted runner is 2〜3 times slower than Chromium, and the runner itself varies by about 1.7 times (measured
    // 2026-12-24 over three runs of the same app): tests that take 15 s there passed 30 s on a slow day.
    { name: 'mobile-webkit', timeout: 60_000, use: { ...devices['iPhone 13'] } },
  ],
  webServer: [
    { command: 'npm run dev -- --host 127.0.0.1 --port 4173 --strictPort', url: 'http://127.0.0.1:4173', reuseExistingServer: !process.env.CI },
    // The production build (e2e/production.spec.ts, e2e/pwa.spec.ts): the Service Worker exists only there (P3c).
    // Never reused: a server left from an earlier run would serve an old build.
    { command: 'npm run build && node e2e/support/prod-server.mjs 4191 4192 4193 4194', url: 'http://127.0.0.1:4191', reuseExistingServer: false, timeout: 180_000 },
  ],
});
