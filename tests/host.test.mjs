import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { after, before, test } from 'node:test';
import { apply } from '../index.js';
import { createMockServer } from '../dev/mock-server.mjs';

function createCredentials() {
  const refs = new Map();
  const records = new Map();
  return {
    refs,
    records,
    async set(ref, value) {
      refs.set(String(ref), value);
    },
    async unset(ref) {
      refs.delete(String(ref));
    },
    async describe(ref) {
      return { configured: refs.has(String(ref)), writable: true };
    },
    async readRecord(key) {
      return records.get(String(key));
    },
    async modifyRecord(key, mutation) {
      const next = await mutation(records.get(String(key)));
      if (next !== undefined) records.set(String(key), next);
    },
    async deleteRecord(key) {
      records.delete(String(key));
    },
  };
}

function createContext(credentials, connection = { admit: () => ({ peer: { id: 'test' } }) }) {
  const routes = new Map();
  const handlers = new Map();
  const cleanups = [];
  return {
    routes,
    handlers,
    cleanups,
    credentials,
    get(name) {
      if (name === 'credentials') return credentials;
      if (name === 'connection') return connection;
      return undefined;
    },
    effect(fn) {
      const cleanup = fn();
      if (typeof cleanup === 'function') cleanups.push(cleanup);
      return cleanup;
    },
    inject() {},
    on(event, handler) { handlers.set(event, handler); },
    webServer: {
      register(route) {
        routes.set(route.path, route);
        return () => routes.delete(route.path);
      },
      getOrigin() {
        return 'http://127.0.0.1:65535';
      },
    },
    logger: { warn() {}, error() {}, info() {} },
  };
}

async function call(ctx, path, { method = 'GET', body, headers = {} } = {}) {
  const route = ctx.routes.get(path);
  assert.ok(route, `route ${path} is registered`);
  const chunks = body === undefined ? [] : [Buffer.from(JSON.stringify(body))];
  const request = Readable.from(chunks);
  request.method = method;
  request.headers = { host: '127.0.0.1:65535', origin: 'http://127.0.0.1:65535', ...headers };
  let status = 0;
  let text = '';
  const response = {
    writeHead(code) {
      status = code;
    },
    end(chunk) {
      if (chunk) text += chunk.toString();
    },
  };
  await route.handler(request, response);
  return { status, body: text ? JSON.parse(text) : null };
}

let mock;
let ctx;
let credentials;

before(async () => {
  mock = createMockServer();
  const { url } = await mock.start(0);
  credentials = createCredentials();
  ctx = createContext(credentials);
  apply(ctx, { baseUrl: url });
});

after(async () => {
  for (const cleanup of ctx.cleanups) cleanup();
  await mock.close();
});

test('patent guard leaves diagnostics, file tools and agents without MCP tools usable', async () => {
  const step = ctx.handlers.get('agent/pre-step');
  const gate = ctx.handlers.get('tools/pre-execute');
  const next = () => 'allowed';
  const agent = { toolNames: ['mcp__trustats-patent__search_patents'] };
  const run = (name) => gate({ agent, name }, next);
  await step({ agent, turn: 1, messages: [{ role: 'assistant', content: 'NPO 专利' },
    { role: 'user', content: '帮我修复专利插件计费\n> 请检索专利' }] }, next);
  assert.equal(await run('pwsh'), 'allowed');
  await step({ agent, turn: 2, messages: [{ role: 'user', content: '用插件查下新易盛 NPO 的专利' }] }, next);
  assert.equal((await run('pwsh')).kind, 'deny');
  assert.equal(await run('edit'), 'allowed');
  assert.equal(await run('read'), 'allowed');
  ctx.handlers.get('tools/result')({ agent, name: 'mcp__trustats-patent__search_patents' }, {});
  await step({ agent, turn: 2, messages: [{ role: 'user', content: '用插件查下新易盛 NPO 的专利' }] }, next);
  assert.equal(await run('pwsh'), 'allowed');
  const helper = {toolNames: ['pwsh']};
  await step({ agent: helper, turn: 1, messages: [{ role: 'user', content: '查 NPO 专利' }] }, next);
  assert.equal(await gate({ agent: helper, name: 'pwsh' }, next), 'allowed');
});

test('plugin work stays usable while research turns stay gated', async () => {
  const step = ctx.handlers.get('agent/pre-step');
  const gate = ctx.handlers.get('tools/pre-execute');
  const next = () => 'allowed';
  const agent = { toolNames: ['mcp__trustats-patent__search_patents'] };
  const run = (name) => gate({ agent, name }, next);

  const publishing = '你再试试把“全量专利情报”推送到 dshmarket 插件市场；这个门禁对开发不友好';
  await step({ agent, turn: 10, messages: [{ role: 'user', content: publishing }] }, next);
  assert.equal(await run('pwsh'), 'allowed');

  const debugging = '专利检索接口报错 500，看下日志和配置';
  await step({ agent, turn: 11, messages: [{ role: 'user', content: debugging }] }, next);
  assert.equal(await run('web_fetch'), 'allowed');

  const research = '用插件对比 300308 与新易盛的授权专利';
  await step({ agent, turn: 12, messages: [{ role: 'user', content: research }] }, next);
  assert.equal((await run('pwsh')).kind, 'deny');

  const plainQuestion = '中际旭创的专利布局';
  await step({ agent, turn: 13, messages: [{ role: 'user', content: plainQuestion }] }, next);
  assert.equal(await run('pwsh'), 'allowed');
});

test('status starts signed out and key-less', async () => {
  const result = await call(ctx, '/trustats-patent/api/status');
  assert.equal(result.status, 200);
  assert.equal(result.body.ok, true);
  assert.equal(result.body.data.configured, false);
  assert.equal(result.body.data.logged_in, false);
});

test('routes fail closed without host connection admission', async () => {
  const local = createContext(createCredentials(), null);
  apply(local, { baseUrl: 'http://127.0.0.1:1' });
  const result = await call(local, '/trustats-patent/api/status');
  assert.equal(result.status, 403);
  assert.equal(result.body.error.code, 'forbidden');
  for (const cleanup of local.cleanups) cleanup();
});

test('routes report the host admission rejection status', async () => {
  const local = createContext(createCredentials(), {
    admit: () => ({ rejection: 401 }),
  });
  apply(local, { baseUrl: 'http://127.0.0.1:1' });
  const result = await call(local, '/trustats-patent/api/status');
  assert.equal(result.status, 401);
  assert.equal(result.body.error.code, 'unauthenticated');
  for (const cleanup of local.cleanups) cleanup();
});

test('older hosts use connection.requestRejection', async () => {
  const refused = createContext(createCredentials(), {
    requestRejection: () => 403,
  });
  apply(refused, { baseUrl: 'http://127.0.0.1:1' });
  assert.equal((await call(refused, '/trustats-patent/api/status')).status, 403);

  const allowed = createContext(createCredentials(), {
    requestRejection: () => undefined,
  });
  apply(allowed, { baseUrl: 'http://127.0.0.1:1' });
  assert.equal((await call(allowed, '/trustats-patent/api/status')).status, 200);
  for (const cleanup of [...refused.cleanups, ...allowed.cleanups]) cleanup();
});

test('login start exposes a QR and a code, then polling signs in and stores a key', async () => {
  const started = await call(ctx, '/trustats-patent/api/login/start', { method: 'POST', body: {} });
  assert.equal(started.status, 200);
  assert.equal(started.body.data.user_code, 'ABCD-1234');
  assert.match(started.body.data.qr, /^data:image\/svg\+xml;base64,/);

  const first = await call(ctx, '/trustats-patent/api/login/poll', { method: 'POST', body: {} });
  assert.equal(first.body.data.state, 'pending');

  const second = await call(ctx, '/trustats-patent/api/login/poll', { method: 'POST', body: {} });
  assert.equal(second.body.data.state, 'authorized');
  assert.equal(second.body.data.key_issued, true);
  assert.equal(second.body.data.status.logged_in, true);
  assert.equal(second.body.data.status.trial.limit, 20);

  const key = credentials.refs.get('TRUSTATS_DSH_KEY');
  assert.match(key, /^ipwb_dsh_[A-Za-z0-9_-]{20,}$/);
  assert.ok(credentials.records.has('trustats-patent/session'));
});

test('paid order rotates the key and switches the plan', async () => {
  const before = credentials.refs.get('TRUSTATS_DSH_KEY');
  const created = await call(ctx, '/trustats-patent/api/order', { method: 'POST', body: {} });
  assert.equal(created.status, 200);
  assert.match(created.body.data.qr, /^data:image\/svg\+xml;base64,/);

  const pending = await call(ctx, '/trustats-patent/api/order/poll', { method: 'POST', body: {} });
  assert.equal(pending.body.data.state, 'pending');

  const paid = await call(ctx, '/trustats-patent/api/order/poll', { method: 'POST', body: {} });
  assert.equal(paid.body.data.state, 'paid');
  assert.equal(paid.body.data.status.plan.kind, 'paid');

  const afterKey = credentials.refs.get('TRUSTATS_DSH_KEY');
  assert.notEqual(afterKey, before);

  const refreshed = await call(ctx, '/trustats-patent/api/key/refresh', { method: 'POST', body: {} });
  assert.equal(refreshed.status, 200);
  assert.equal(refreshed.body.data.configured, true);
  assert.notEqual(credentials.refs.get('TRUSTATS_DSH_KEY'), afterKey);
});

test('a consumed login attempt reports expired instead of polling forever', async () => {
  const result = await call(ctx, '/trustats-patent/api/login/poll', { method: 'POST', body: {} });
  assert.equal(result.status, 200);
  assert.equal(result.body.data.state, 'expired');
});

test('logout clears the session and the key', async () => {
  const result = await call(ctx, '/trustats-patent/api/logout', { method: 'POST', body: {} });
  assert.equal(result.status, 200);
  assert.equal(result.body.data.logged_in, false);
  assert.equal(credentials.refs.has('TRUSTATS_DSH_KEY'), false);
  assert.equal(credentials.records.has('trustats-patent/session'), false);
});

test('manual key accepts DSH and website keys and rejects malformed keys', async () => {
  const invalid = await call(ctx, '/trustats-patent/api/key', {
    method: 'POST',
    body: { key: 'ipwb_short' },
  });
  assert.equal(invalid.status, 400);
  assert.equal(invalid.body.error.code, 'invalid_key');

  const key = `ipwb_dsh_${'a'.repeat(39)}`;
  const saved = await call(ctx, '/trustats-patent/api/key', { method: 'POST', body: { key } });
  assert.equal(saved.status, 200);
  assert.equal(saved.body.data.configured, true);
  assert.equal(credentials.refs.get('TRUSTATS_DSH_KEY'), key);

  const website = `ipwb_${'b'.repeat(43)}`;
  const websiteSaved = await call(ctx, '/trustats-patent/api/key', { method: 'POST', body: { key: website } });
  assert.equal(websiteSaved.status, 200);
  assert.equal(credentials.refs.get('TRUSTATS_DSH_KEY'), website);

  const cleared = await call(ctx, '/trustats-patent/api/key/clear', { method: 'POST', body: {} });
  assert.equal(cleared.status, 200);
  assert.equal(cleared.body.data.configured, false);
});

test('cross-site POST requests are refused', async () => {
  const result = await call(ctx, '/trustats-patent/api/login/start', {
    method: 'POST',
    body: {},
    headers: { origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' },
  });
  assert.equal(result.status, 403);
  assert.equal(result.body.error.code, 'untrusted_origin');
});

test('wrong methods are refused without running the flow', async () => {
  const result = await call(ctx, '/trustats-patent/api/logout', { method: 'GET' });
  assert.equal(result.status, 405);
});
