const { defineConfig } = require('../../.runtime/browser-qa/node_modules/@playwright/test');
const path = require('node:path');
const root = path.resolve(__dirname, '../..');
const qaRoot = path.join(root, '.runtime/browser-qa');
const ci = process.env.HEALTHLINK_BROWSER_CI === '1';
const baseURL = 'http://127.0.0.1:3001';
module.exports = defineConfig({
  testDir: __dirname, testMatch: 'healthlink.spec.cjs', globalSetup: require.resolve('./global-setup.cjs'),
  workers: 1, retries: 0, timeout: 240000, expect: { timeout: 15000 },
  outputDir: path.join(qaRoot, 'results'),
  reporter: ci ? 'list' : [['list'], ['html', { outputFolder: path.join(qaRoot, 'report'), open: 'never' }],
    ['json', { outputFile: path.join(qaRoot, 'results.json') }]],
  ...(ci ? { webServer: [
    { command: 'python -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8001',
      cwd: root, url: 'http://127.0.0.1:8001/api/v1/ready', timeout: 45_000 },
    { command: 'node node_modules/next/dist/bin/next start --hostname 127.0.0.1 --port 3003',
      cwd: path.join(root, 'frontend'), url: 'http://127.0.0.1:3003/citizen/login', timeout: 45_000 },
    { command: 'node scripts/browser-qa/services-proxy.cjs',
      cwd: root, url: baseURL + '/citizen/login', timeout: 45_000 },
  ] } : {}),
  use: { baseURL, ...(ci ? {} : { channel: 'msedge' }), headless: true,
    viewport: { width: 1366, height: 900 }, timezoneId: 'Asia/Dhaka', locale: 'en-GB',
    screenshot: 'only-on-failure', trace: 'off', actionTimeout: 15000, navigationTimeout: 30000 },
});
