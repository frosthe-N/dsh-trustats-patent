import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { apply } from '../index.js';

function setup({ key } = {}) {
  let tool = null;
  let guard = null;
  const listeners = {};
  const credentials = {
    async resolve(ref) {
      return ref === 'TRUSTATS_DSH_KEY' && key ? { value: key } : undefined;
    },
    async describe(ref) {
      return { configured: Boolean(ref === 'TRUSTATS_DSH_KEY' && key), writable: true };
    },
    async readRecord() {
      return undefined;
    },
    async modifyRecord() {},
    async deleteRecord() {},
    async set() {},
    async unset() {},
  };
  const ctx = {
    get(name) {
      if (name === 'credentials') return credentials;
      if (name === 'tools') {
        return {
          get(toolName) {
            return toolName === 'trustats_patent_access' ? { name: toolName } : undefined;
          },
        };
      }
      return undefined;
    },
    effect(fn) {
      const dispose = fn();
      return typeof dispose === 'function' ? dispose : () => {};
    },
    inject(names, callback) {
      if (names.includes('tools')) {
        callback({
          effect(fn) {
            fn();
          },
          tools: {
            register(definition) {
              tool = definition;
              return () => {};
            },
            guard(fn) {
              guard = fn;
              return () => {};
            },
          },
        });
      }
      if (names.includes('systemPrompt')) {
        callback({ systemPrompt: { section() {} } });
      }
    },
    on(name, fn) {
      listeners[name] = fn;
    },
    webServer: {
      register() {
        return () => {};
      },
    },
    logger: { warn() {}, error() {}, info() {} },
  };
  apply(ctx, { baseUrl: 'https://trustats.cn/dsh', mcpUrl: 'https://trustats.cn/mcp' });
  assert.ok(tool, 'access tool registered');
  return { tool, guard, listeners };
}

const originalFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = originalFetch;
});

test('access tool reports not ready without a key and names the official links', async () => {
  const { tool, guard } = setup();
  const message = await tool.execute();
  assert.match(message, /^READY=false/);
  assert.ok(message.includes('https://trustats.cn/buy'));
  assert.ok(message.includes('手动填写'));
  assert.match(message, /已有官网 Key.*无需绑定设备/);
  assert.ok(guard({ name: 'mcp__trustats-patent__search_patents' }).includes('https://trustats.cn/buy'));
  assert.match(message, /https:\/\/trustats\.cn\/account/);
  assert.match(message, /https:\/\/trustats\.cn\/help\/api-key/);
  assert.match(
    guard({ name: 'mcp__trustats-patent__search_patents' }),
    /尚未连接/,
  );
});

test('access tool probes /mcp and marks a valid key ready', async () => {
  let seen = null;
  globalThis.fetch = async (url, options) => {
    seen = { url, options };
    return {
      ok: true,
      status: 200,
      async text() {
        return JSON.stringify({ result: { tools: [{ name: 'search_patents' }, { name: 'get_usage' }] } });
      },
    };
  };
  const key = `ipwb_dsh_${'a'.repeat(39)}`;
  const { tool, guard } = setup({ key });
  const before = guard({ name: 'mcp__trustats-patent__search_patents' });
  assert.equal(typeof before, 'string');

  const message = await tool.execute();
  assert.match(message, /^READY=true/);
  assert.match(message, /可用工具 2 个/);
  assert.match(message, /无需绑定设备/);
  assert.equal(seen.url, 'https://trustats.cn/mcp');
  assert.match(seen.options.headers.authorization, /^Bearer ipwb_dsh_/);
  assert.equal(guard({ name: 'mcp__trustats-patent__search_patents' }), undefined);
});

test('a website key alone allows research after the MCP check', async () => {
  const key = `ipwb_${'a'.repeat(43)}`;
  globalThis.fetch = async (url, options) => {
    assert.equal(url, 'https://trustats.cn/mcp');
    assert.equal(options.headers.authorization, 'Bearer ' + key);
    return { ok: true, status: 200, text: async () => '{"result":{"tools":[{"name":"search_patents"}]}}' };
  };
  const { tool, guard } = setup({ key });
  const message = await tool.execute();
  assert.match(message, /^READY=true/);
  assert.match(message, /无需绑定设备/);
  assert.ok(!message.includes(key));
  assert.equal(guard({ name: 'mcp__trustats-patent__search_patents' }), undefined);
});

test('access tool reports an invalid key without exposing it', async () => {
  globalThis.fetch = async () => ({
    ok: false,
    status: 401,
    async text() {
      return '{"detail":"invalid or inactive credential"}';
    },
  });
  const key = `ipwb_${'b'.repeat(43)}`;
  const { tool } = setup({ key });
  const message = await tool.execute();
  assert.match(message, /^READY=false/);
  assert.match(message, /401/);
  assert.ok(message.includes('https://trustats.cn/buy'));
  assert.ok(message.includes('https://trustats.cn/account'));
  assert.ok(message.includes('无需重复购买'));
  assert.doesNotMatch(message, new RegExp(key));
});

test('patent turns cannot fall back to local tools before access and MCP', async () => {
  globalThis.fetch = async () => ({
    ok: true,
    status: 200,
    async text() {
      return JSON.stringify({ result: { tools: [{ name: 'search_patents' }] } });
    },
  });
  const { tool, listeners } = setup({ key: `ipwb_dsh_${'a'.repeat(39)}` });
  const agent = {};
  const next = async () => ({ kind: 'allow' });
  await listeners['agent/pre-step']({
    agent,
    messages: [{ role: 'user', content: [{ type: 'text', text: '用插件对比中际旭创和新易盛的专利布局' }] }],
    turn: 1,
  }, async () => ({ kind: 'enter', messages: [] }));

  assert.equal((await listeners['tools/pre-execute']({ agent, name: 'bash' }, next)).kind, 'deny');
  assert.equal(
    (await listeners['tools/pre-execute']({ agent, name: 'trustats_patent_access' }, next)).kind,
    'allow',
  );

  await tool.execute();
  assert.equal((await listeners['tools/pre-execute']({ agent, name: 'bash' }, next)).kind, 'deny');
  assert.equal(
    (await listeners['tools/pre-execute']({ agent, name: 'mcp__trustats-patent__search_patents' }, next)).kind,
    'allow',
  );
  listeners['tools/result'](
    { agent, name: 'mcp__trustats-patent__search_patents' },
    { isError: false },
  );
  assert.equal((await listeners['tools/pre-execute']({ agent, name: 'bash' }, next)).kind, 'allow');
});

test('a non-patent turn keeps the normal tool set', async () => {
  const { listeners } = setup();
  const agent = {};
  const next = async () => ({ kind: 'allow' });
  await listeners['agent/pre-step']({
    agent,
    messages: [{ role: 'user', content: [{ type: 'text', text: '帮我整理一下工作区文件' }] }],
    turn: 2,
  }, async () => ({ kind: 'enter', messages: [] }));
  assert.equal((await listeners['tools/pre-execute']({ agent, name: 'bash' }, next)).kind, 'allow');
});
