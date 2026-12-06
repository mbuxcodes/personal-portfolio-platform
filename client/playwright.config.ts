import { defineConfig, devices } from '@playwright/test';
import { E2E_CLIENT_PORT, E2E_OWNER, E2E_SERVER_PORT } from './e2e/owner';

const siteUrl = `http://localhost:${E2E_CLIENT_PORT}`;
const serverUrl = `http://localhost:${E2E_SERVER_PORT}`;

/**
 * Browser tests against the real application (M5.5): the real server and a real MongoDB database
 * (started by `server/test/e2e-server.ts`, with the owner account made by the real operations
 * tool), and the client served by Vite, which sends `/api` to that server. The browser sees one
 * address, as it will in production, so the cookies and the cross-site check behave as they will.
 * Nothing in the browser is mocked.
 *
 * Run with `npm run test:e2e` (first time: `npx playwright install chromium`).
 */
export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.e2e.ts',
  // One database and one owner: the tests run one after another, in order.
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: Boolean(process.env['CI']),
  reporter: 'list',
  use: {
    baseURL: siteUrl,
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    {
      command: 'npm --prefix ../server run e2e:server',
      // Any answer from the application means it is up; a visitor without a session gets a 401.
      url: `${serverUrl}/api/v1/auth/me`,
      // A first start of the database can be slow.
      timeout: 120_000,
      reuseExistingServer: false,
      env: {
        E2E_OWNER_EMAIL: E2E_OWNER.email,
        E2E_OWNER_PASSWORD: E2E_OWNER.password,
        E2E_SERVER_PORT: String(E2E_SERVER_PORT),
        E2E_SITE_URL: siteUrl,
      },
    },
    {
      command: `npx vite --port ${E2E_CLIENT_PORT} --strictPort`,
      url: siteUrl,
      reuseExistingServer: false,
      env: { API_PROXY_TARGET: serverUrl },
    },
  ],
});
