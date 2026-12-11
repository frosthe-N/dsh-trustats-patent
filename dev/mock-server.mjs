/**
 * Development-only mock of the TruStats DSH API and MCP endpoint.
 *
 * It implements exactly the contract in SERVER.md so the plugin's Host routes,
 * the Settings page and the MCP bridge can be exercised without the production
 * service.  It is not a real server: device approval and payment both happen
 * after two polls, and no real payment or SMS is involved.
 *
 *   node dev/mock-server.mjs
 *   TRUSTATS_DSH_BASE_URL=http://127.0.0.1:8123 TRUSTATS_DSH_MCP_URL=http://127.0.0.1:8123/mcp
 */

import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { pathToFileURL } from 'node:url';

function qrSvg(label) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="220" height="220" viewBox="0 0 220 220">`
    + `<rect width="220" height="220" fill="#ffffff"/>`
    + `<rect x="10" y="10" width="200" height="200" fill="none" stroke="#0E4A5A" stroke-width="4"/>`
    + `<text x="110" y="104" text-anchor="middle" font-family="sans-serif" font-size="18" fill="#0E4A5A">${label}</text>`
    + `<text x="110" y="130" text-anchor="middle" font-family="monospace" font-size="12" fill="#555">mock QR</text>`
    + `</svg>`;
}

function json(response, status, payload) {
  const body = JSON.stringify(payload);
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
  });
  response.end(body);
}

async function readBody(request) {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  if (!chunks.length) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    return {};
  }
}

function keyFor() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz0123456789_-';
  let body = '';
  for (let index = 0; index < 39; index += 1) {
    body += alphabet[randomBytes(1)[0] % alphabet.length];
  }
  return `ipwb_dsh_${body}`;
}

export function createMockServer() {
  const devices = new Map();
  const sessions = new Map();
  const orders = new Map();
  const keys = new Map();
  const accounts = new Map();

  function accountFor(token) {
    const accountId = sessions.get(token);
    if (!accountId) return null;
    if (!accounts.has(accountId)) {
      accounts.set(accountId, { id: accountId, paid: false, paidAt: null, trialUsed: 3 });
    }
    return accounts.get(accountId);
  }

  function planFor(account) {
    if (account.paid) {
      return {
        kind: 'paid',
        name: '月度订阅',
        active: true,
        expires_at: new Date(Date.now() + 30 * 86400 * 1000).toISOString(),
      };
    }
    return {
      kind: 'trial',
      name: '免费试用',
      active: true,
      expires_at: new Date(Date.now() + 30 * 86400 * 1000).toISOString(),
    };
  }

  function meFor(account) {
    // The real server always reports the trial ledger, even after conversion;
    // the plugin decides whether to render it from plan.kind.
    const trial = account.paid
      ? { used: 20, limit: 20, remaining: 0 }
      : { used: account.trialUsed, limit: 20, remaining: Math.max(0, 20 - account.trialUsed) };
    return {
      account: { id: account.id, phone_masked: '138****0000' },
      plan: planFor(account),
      trial,
      usage: {
        tasks_day_used: 2,
        tasks_day_limit: 50,
        records_day_used: 12,
        records_day_limit: 300,
        records_month_used: 42,
        records_month_limit: 2000,
        reset_at: new Date(Date.now() + 12 * 3600 * 1000).toISOString(),
      },
      purchase: { amount_cents: 900, currency: 'CNY', period_days: 30 },
    };
  }

  async function handleApi(request, response, pathname) {
    if (pathname === '/api/device/start' && request.method === 'POST') {
      await readBody(request);
      const deviceCode = `dev_${randomBytes(8).toString('hex')}`;
      const userCode = 'ABCD-1234';
      devices.set(deviceCode, { userCode, polls: 0 });
      json(response, 200, {
        device_code: deviceCode,
        user_code: userCode,
        verification_uri: 'https://trustats.cn/dsh/device',
        verification_uri_complete: `https://trustats.cn/dsh/device?code=${userCode}`,
        qr_svg: qrSvg(userCode),
        expires_in: 600,
        interval: 2,
      });
      return true;
    }

    if (pathname === '/api/device/token' && request.method === 'POST') {
      const body = await readBody(request);
      const device = devices.get(body.device_code);
      if (!device) {
        json(response, 400, { error: { code: 'expired_token', message: '登录码已失效。' } });
        return true;
      }
      device.polls += 1;
      if (device.polls < 2) {
        json(response, 200, { status: 'pending' });
        return true;
      }
      devices.delete(body.device_code);
      const accountId = `dsh_${randomBytes(6).toString('hex')}`;
      const token = `tok_${randomBytes(16).toString('hex')}`;
      sessions.set(token, accountId);
      accountFor(token);
      json(response, 200, {
        status: 'authorized',
        access_token: token,
        expires_in: 30 * 86400,
        account: { id: accountId, phone_masked: '138****0000' },
      });
      return true;
    }

    const token = (request.headers.authorization || '').replace(/^Bearer\s+/i, '');
    const account = accountFor(token);
    if (!account) {
      json(response, 401, { error: { code: 'invalid_token', message: '请重新登录。' } });
      return true;
    }

    if (pathname === '/api/me' && request.method === 'GET') {
      json(response, 200, meFor(account));
      return true;
    }

    if (pathname === '/api/orders' && request.method === 'POST') {
      const orderId = `DSH${randomBytes(6).toString('hex')}`;
      orders.set(orderId, { accountId: account.id, polls: 0, paid: false });
      json(response, 200, {
        order_id: orderId,
        amount_cents: 900,
        currency: 'CNY',
        qr_svg: qrSvg('WeChat Pay'),
        expires_at: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
        poll_after_ms: 1000,
      });
      return true;
    }

    const orderMatch = /^\/api\/orders\/([^/]+)$/.exec(pathname);
    if (orderMatch && request.method === 'GET') {
      const order = orders.get(decodeURIComponent(orderMatch[1]));
      if (!order || order.accountId !== account.id) {
        json(response, 404, { error: { code: 'unknown_order', message: '订单不存在。' } });
        return true;
      }
      order.polls += 1;
      if (order.polls < 2) {
        json(response, 200, { order_id: orderMatch[1], status: 'pending' });
        return true;
      }
      order.paid = true;
      account.paid = true;
      account.paidAt = new Date().toISOString();
      json(response, 200, { order_id: orderMatch[1], status: 'paid', paid_at: account.paidAt });
      return true;
    }

    if (pathname === '/api/key' && request.method === 'POST') {
      const key = keyFor();
      keys.set(account.id, key);
      json(response, 200, {
        key,
        key_id: `kid_${randomBytes(4).toString('hex')}`,
        issued_at: new Date().toISOString(),
      });
      return true;
    }

    if (pathname === '/api/logout' && request.method === 'POST') {
      sessions.delete(token);
      response.writeHead(204);
      response.end();
      return true;
    }

    json(response, 404, { error: { code: 'not_found', message: 'Not found.' } });
    return true;
  }

  async function handleMcp(request, response) {
    if (request.method !== 'POST') {
      response.writeHead(405, { allow: 'POST' });
      response.end();
      return;
    }
    const authorization = request.headers.authorization || '';
    if (!/^Bearer\s+ipwb_dsh_/.test(authorization)) {
      response.writeHead(401, { 'www-authenticate': 'Bearer' });
      response.end();
      return;
    }
    const message = await readBody(request);
    if (message.id === undefined) {
      response.writeHead(202);
      response.end();
      return;
    }
    const reply = (result) => json(response, 200, { jsonrpc: '2.0', id: message.id, result });
    if (message.method === 'initialize') {
      reply({
        protocolVersion: '2025-03-26',
        capabilities: { tools: {} },
        serverInfo: { name: 'TruStats mock', version: 'dev' },
      });
      return;
    }
    if (message.method === 'tools/list') {
      reply({
        tools: [
          {
            name: 'search_patents',
            description: '按公司检索专利（mock）。',
            inputSchema: { type: 'object', properties: { company: { type: 'string' } }, required: ['company'] },
          },
          {
            name: 'get_usage',
            description: '查看额度（mock）。',
            inputSchema: { type: 'object', properties: {}, additionalProperties: false },
          },
        ],
      });
      return;
    }
    if (message.method === 'tools/call') {
      const name = message.params && message.params.name;
      if (name === 'search_patents') {
        reply({
          content: [{ type: 'text', text: 'mock: 找到 2 件专利（开发模拟数据，不代表真实检索结果）。' }],
          structuredContent: { total: 2, mock: true },
        });
        return;
      }
      if (name === 'get_usage') {
        reply({
          content: [{ type: 'text', text: 'mock: 试用 3/20，剩余 17 次。' }],
          structuredContent: { trial: { used: 3, limit: 20, remaining: 17 } },
        });
        return;
      }
      json(response, 200, {
        jsonrpc: '2.0',
        id: message.id,
        error: { code: -32602, message: `unknown tool: ${name}` },
      });
      return;
    }
    json(response, 200, {
      jsonrpc: '2.0',
      id: message.id,
      error: { code: -32601, message: `unknown method: ${message.method}` },
    });
  }

  const server = createServer(async (request, response) => {
    const url = new URL(request.url, 'http://127.0.0.1');
    try {
      if (url.pathname === '/health') {
        json(response, 200, { ok: true });
        return;
      }
      if (url.pathname === '/mcp') {
        await handleMcp(request, response);
        return;
      }
      if (url.pathname.startsWith('/api/')) {
        await handleApi(request, response, url.pathname);
        return;
      }
      json(response, 404, { error: { code: 'not_found' } });
    } catch (error) {
      json(response, 500, { error: { code: 'mock_error', message: String(error && error.message) } });
    }
  });

  return {
    server,
    start(port = 0) {
      return new Promise((resolve) => {
        server.listen(port, '127.0.0.1', () => {
          const address = server.address();
          resolve({ url: `http://127.0.0.1:${address.port}`, port: address.port });
        });
      });
    },
    close() {
      return new Promise((resolve) => server.close(resolve));
    },
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const mock = createMockServer();
  const port = Number(process.env.PORT || 8123);
  const { url } = await mock.start(port);
  console.log(`[mock] DSH API + MCP on ${url}`);
  console.log(`[mock] base: ${url}   mcp: ${url}/mcp`);
}
