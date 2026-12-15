import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createApi, ApiError } from '../lib/api.js';
import { createMockServer } from '../dev/mock-server.mjs';

let mock;
let api;

before(async () => {
  mock = createMockServer();
  const { url } = await mock.start(0);
  api = createApi({ baseUrl: url });
});

after(async () => {
  await mock.close();
});

test('device flow returns pending and then an authorized session', async () => {
  const started = await api.deviceStart({ clientId: 'test', clientVersion: '0.0.0' });
  assert.equal(typeof started.device_code, 'string');
  assert.equal(started.user_code, 'ABCD-1234');
  assert.match(started.qr_svg, /<svg/);

  const first = await api.deviceToken(started.device_code);
  assert.equal(first.status, 'pending');

  const second = await api.deviceToken(started.device_code);
  assert.equal(second.status, 'authorized');
  assert.match(second.access_token, /^tok_/);

  const me = await api.me(second.access_token);
  assert.equal(me.account.phone_masked, '138****0000');
  assert.equal(me.trial.limit, 20);
  assert.equal(me.purchase.amount_cents, 900);
});

test('a bound session issues a key without creating plugin orders', async () => {
  const started = await api.deviceStart({});
  await api.deviceToken(started.device_code);
  const session = await api.deviceToken(started.device_code);
  assert.equal(session.status, 'authorized');

  assert.equal(api.createOrder, undefined);
  assert.equal(api.orderStatus, undefined);

  const issued = await api.issueKey(session.access_token);
  assert.match(issued.key, /^ipwb_dsh_[A-Za-z0-9_-]{20,}$/);
});

test('an invalid session token maps to a 401 ApiError', async () => {
  await assert.rejects(
    () => api.me('not-a-token'),
    (error) => error instanceof ApiError && error.status === 401 && error.code === 'invalid_token',
  );
});

test('device start validates the base URL', () => {
  assert.throws(() => createApi({ baseUrl: 'ftp://example.com' }), /absolute http/);
});
