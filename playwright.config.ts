import { defineConfig, devices } from '@playwright/test';

/*
  Two suites, never mixed:

  - `demo`  runs against a local Vite server in demo mode (in-memory sample
            data, no backend). It proves the UI and its flows work. It says
            nothing about compatibility with the real API.

  - `live`  runs against a real deployment, signed in with a disposable test
            account. It only runs when E2E_LIVE_BASE_URL, E2E_LIVE_EMAIL and
            E2E_LIVE_PASSWORD are set, and it only reads: it never creates,
            edits or deletes records. Point it at staging, never production.

  The browser is the locally installed Chrome (`channel: 'chrome'`), so no
  Playwright browser download is needed.
*/
const DEMO_PORT = 5175;
const liveBaseURL = process.env.E2E_LIVE_BASE_URL;
/*
  The demo server accepts attachment paths unless told otherwise, so the path
  flow (create → list → copy) runs end to end; the in-memory demo backend has
  no version to wait for. `E2E_ATTACHMENT_LINK_PATHS=false` runs the suite as
  a build pointed at an API older than 5b962b8. Set on process.env so the
  specs, which run in workers that inherit it, know which one they face.
*/
process.env.E2E_ATTACHMENT_LINK_PATHS = process.env.E2E_ATTACHMENT_LINK_PATHS === 'false' ? 'false' : 'true';
/* The same for the five new roles (5b962b8 and 144564a): offered unless `E2E_NEW_ROLES=false`, which runs the suite as a production build before those migrations. */
process.env.E2E_NEW_ROLES = process.env.E2E_NEW_ROLES === 'false' ? 'false' : 'true';

export default defineConfig({
  testDir: './e2e',
  outputDir: './e2e/.artifacts/test-results',
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  timeout: 45_000,
  expect: { timeout: 8_000 },
  reporter: [['list'], ['html', { outputFolder: 'e2e/.artifacts/report', open: 'never' }]],
  use: {
    channel: 'chrome',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'demo',
      testDir: './e2e/demo',
      use: { ...devices['Desktop Chrome'], channel: 'chrome', baseURL: `http://localhost:${DEMO_PORT}`, viewport: { width: 1440, height: 900 } },
    },
    ...(liveBaseURL
      ? [{
        name: 'live',
        testDir: './e2e/live',
        use: { ...devices['Desktop Chrome'], channel: 'chrome', baseURL: liveBaseURL, viewport: { width: 1440, height: 900 } },
      }]
      : []),
  ],
  webServer: {
    command: `npx vite --port ${DEMO_PORT} --strictPort`,
    url: `http://localhost:${DEMO_PORT}`,
    env: {
      VITE_DEMO_MODE: 'true',
      VITE_ATTACHMENT_LINK_PATHS: process.env.E2E_ATTACHMENT_LINK_PATHS,
      VITE_VIDEO_ROLES: process.env.E2E_NEW_ROLES,
      VITE_SUPPORT_MARKETING_DEV_ROLES: process.env.E2E_NEW_ROLES,
    },
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
