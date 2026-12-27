// Start the real production entry point with a disposable replica set, a
// private environment and an empty working directory (no developer .env).
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, rmdirSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { MongoMemoryReplSet } from 'mongodb-memory-server';

const probe = createServer().listen(0, '127.0.0.1');
await once(probe, 'listening');
const port = probe.address().port;
await new Promise(resolve => probe.close(resolve));

const replica = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
const cwd = mkdtempSync(join(tmpdir(), 'samadhan-boot-'));
const env = {
  PATH: process.env.PATH, SystemRoot: process.env.SystemRoot,
  NODE_ENV: 'production', PORT: String(port), ENABLE_CRON: 'false',
  MONGO_URI: replica.getUri('boot'), JWT_SECRET: randomBytes(48).toString('hex'),
  CLIENT_URL: 'https://app.example.org', PUBLIC_SHARE_BASE_URL: 'https://api.example.org',
  ADMIN_EMAIL: 'admin@boot.test', ADMIN_PHONE: '9549311938',
};
const start = file => spawn(process.execPath, [resolve(file)], {
  cwd, env, stdio: 'inherit', windowsHide: true,
});

let server;
try {
  for (let i = 0; i < 2; i++) {
    env.ADMIN_PASSWORD = randomBytes(16).toString('hex');
    const [code] = await once(start('src/seed/admin.seed.js'), 'exit');
    assert.equal(code, 0, 'Admin creation or rotation failed');
  }
  server = start('src/server.js');
  const root = 'http://127.0.0.1:' + port + '/api';
  let ready = false;
  for (let i = 0; i < 60 && server.exitCode === null; i++) {
    try {
      const health = await fetch(root + '/health/ready', { signal: AbortSignal.timeout(1000) });
      ready = health.ok && (await health.json()).data.ready;
      if (ready) break;
    } catch { /* entry point is still starting */ }
    await pause(400);
  }
  assert.ok(ready, 'Production server did not become ready');
  const response = await fetch(root + '/auth/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: env.ADMIN_EMAIL, password: env.ADMIN_PASSWORD }),
    signal: AbortSignal.timeout(5000),
  });
  const data = await response.json();
  assert.equal(data?.data?.user?.role, 'ADMIN');
  console.log('PASS: production startup, database readiness, admin creation, rotation and sign-in.');
} finally {
  if (server?.exitCode === null) {
    server.kill();
    await once(server, 'exit');
  }
  await replica.stop();
  rmdirSync(cwd);
}
