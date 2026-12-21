import { defineConfig } from '@playwright/test';

// Keep Electron (BRUNO_DEV_PORT) and the rsbuild dev server on the same port during e2e.
const brunoDevPort = process.env.BRUNO_DEV_PORT || '3099';
process.env.BRUNO_DEV_PORT = brunoDevPort;

const reporter: any[] = [['list'], ['html'], ['json', { outputFile: 'playwright-report/results.json' }]];

if (process.env.CI) {
  // omitTags: To avoid GitHub rendering playwright tags as a @-mention in the report (eg @sanity mentions github.com/sanity).
  reporter.push(['github', { omitTags: true }]);
  // Blob reports are mergeable across shards (see tests-linux.yml e2e-test-report).
  reporter.push(['blob']);
}

export default defineConfig({
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: undefined,
  reporter,
  globalSetup: './e2e/playwright/setup.ts',

  use: {
    trace: process.env.CI ? 'on-first-retry' : 'on'
  },

  projects: [
    {
      name: 'default',
      testDir: './e2e/tests',
      testIgnore: [
        'ssl/**', // custom CA certificate tests require separate server setup and certificate generation
        'auth/**', // auth tests have their own project
        'benchmarks/**',
        'proxy/system-pac/**', // shares ports with proxy/pac — runs in its own project after default
        'mock-server/**', // own project; workerIndex ports + per-worker Electron state
        'http2/**' // own project; needs generated certs and the HTTP/2 testbed server
      ]
    },
    {
      name: 'auth',
      testDir: './e2e/tests/auth',
      testIgnore: ['oauth2/**'] // oauth2 specs run in their own project (needs a Keycloak IdP)
    },
    {
      name: 'oauth2',
      testDir: './e2e/tests/auth/oauth2'
    },
    {
      name: 'ssl',
      testDir: './e2e/tests/ssl'
    },
    {
      // system-pac and pac specs share the same PAC/proxy/target ports.
      name: 'system-pac',
      testDir: './e2e/tests/proxy/system-pac',
    },
    {
      name: 'mock-server',
      testDir: './e2e/tests/mock-server'
    },
    {
      name: 'http2',
      testDir: './e2e/tests/http2'
    }
  ],

  webServer: [
    {
      command: `cross-env BRUNO_DEV_PORT=${brunoDevPort} npm run dev --workspace=packages/bruno-app -- --port ${brunoDevPort}`,
      stdout: 'pipe',
      wait: { stdout: /ready\s+built in/i },
      reuseExistingServer: !process.env.CI,
      timeout: 10 * 60 * 1000
    },
    {
      command: 'npm start --workspace=packages/bruno-tests',
      url: 'http://localhost:8081/ping',
      reuseExistingServer: !process.env.CI,
      timeout: 10 * 60 * 1000
    }
  ]
});
