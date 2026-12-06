/**
 * The owner account of the browser tests. The server side creates it with the real operations tool
 * (`server/test/e2e-server.ts`), and the tests sign in with it. Both read these values, so there is
 * one place to change them. The account exists only in a database made for the run.
 */
export const E2E_OWNER = {
  email: 'owner@e2e.example',
  password: 'e2e-correct-horse-battery',
} as const;

export const E2E_SERVER_PORT = 5100;
export const E2E_CLIENT_PORT = 5174;
