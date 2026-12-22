import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

/**
 * A deliberately tiny hook runtime: enough to call the Settings component and
 * inspect the tree it produces. Effects are not executed, so no network is
 * involved.
 */
function createHooks() {
  const slots = [];
  let index = 0;
  const React = {
    createElement(type, props, ...children) {
      return { type, props, children };
    },
    useState(initial) {
      const at = index;
      index += 1;
      if (!(at in slots)) slots[at] = initial;
      return [slots[at], (value) => { slots[at] = value; }];
    },
    useEffect() {
      index += 1;
    },
    useCallback(fn) {
      index += 1;
      return fn;
    },
    useRef(value) {
      const at = index;
      index += 1;
      if (!(at in slots)) slots[at] = { current: value };
      return slots[at];
    },
    __slots: slots,
    __reset() {
      index = 0;
    },
  };
  return React;
}

let cachedDefinition = null;

async function loadFactory() {
  if (cachedDefinition) return cachedDefinition.factory;
  globalThis.window = {
    __ModuleLoader__: {
      load(value) {
        cachedDefinition = value;
      },
    },
  };
  await import('../client.js');
  assert.ok(cachedDefinition, 'client module loaded');
  return cachedDefinition.factory;
}

function render(factory, React, props = { t: (key) => key }, language) {
  const plugin = factory(() => React);
  let component = null;
  let messages;
  plugin.apply({
    effect(fn) {
      return fn();
    },
    locale: {
      register(_ns, dictionaries) { messages = dictionaries[language]; },
      bind: () => (key) => messages ? messages[key] : key,
    },
    slots: {
      inject(name, callback) {
        callback();
      },
      register(options, value) {
        component = value;
        return () => {};
      },
    },
  });
  assert.ok(component, 'settings component is registered');
  const renderWithHooks = () => {
    React.__reset();
    const outer = component(props);
    if (outer && typeof outer.type === 'function') return outer.type(outer.props);
    return outer;
  };
  return { component, renderWithHooks };
}

test('Settings keeps website links when status is unavailable', async () => {
  const factory = await loadFactory();
  const React = createHooks();
  const { renderWithHooks } = render(factory, React);
  const tree = renderWithHooks();
  const text = JSON.stringify(tree);
  assert.match(text, /loading/);
  assert.ok(text.includes('https://trustats.cn/buy'));
});

test('Website links survive closing key entry without a plugin checkout in every account state', async () => {
  const factory = await loadFactory();
  for (const logged_in of [true, false]) {
    for (const configured of [true, false]) {
      const React = createHooks();
      React.__slots[0] = { logged_in, configured };
      const { renderWithHooks } = render(factory, React);
      function find(node, predicate) {
        if (!node || typeof node !== 'object') return;
        if (predicate(node)) return node;
        for (const child of Array.isArray(node) ? node : node.children || []) {
          const match = find(child, predicate);
          if (match) return match;
        }
      }
      const click = (label) => find(renderWithHooks(), (n) => n.props?.label === label).props.onClick();
      click('manualKey');
      assert.equal(find(renderWithHooks(), (n) => n.type === 'input').props.type, 'password');
      click(logged_in ? 'manualKey' : 'cancel');
      assert.equal(find(renderWithHooks(), n => n.props?.label === 'buy'), undefined);
      const tree = renderWithHooks();
      const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
      assert.ok(JSON.stringify(tree).includes('TruStats · v' + version));
      for (const path of ['/buy', '/account', '/help/api-key']) {
        const link = find(tree, (n) => n.props?.href === 'https://trustats.cn' + path);
        assert.equal(link.type, 'a');
        assert.equal(link.props.target, '_blank');
        assert.equal(link.props.onClick, undefined);
      }
    }
  }
});

test('Website key users can query without a device session in both locales', async () => {
  const factory = await loadFactory();
  for (const language of ['zh', 'en']) {
    const React = createHooks();
    React.__slots[0] = { logged_in: false, configured: false };
    const { renderWithHooks } = render(factory, React, undefined, language);
    const zh = language === 'zh';
    const initial = JSON.stringify(renderWithHooks());
    assert.match(initial, zh ? /已有官网 Key.*保存后即可直接发起查询，无需绑定设备/ : /Save it to start querying/);
    assert.doesNotMatch(initial, /中芯国际|SMIC/);
    React.__slots[0] = { logged_in: false, configured: true };
    const saved = JSON.stringify(renderWithHooks());
    assert.match(saved, zh ? /已配置 Key，可直接发起查询，无需绑定设备/ : /Start querying directly. No device linking required/);
    assert.match(saved, zh ? /用全量专利情报查询中芯国际的研发简报/ : /SMIC/);
    assert.doesNotMatch(saved, /还没有登录|Not signed in|server is disconnected|还没有 Key|Need a key/);
    const binding = zh ? '扫码绑定官网账户（可选）' : 'Link website account (optional)';
    assert.ok(saved.indexOf(binding) > saved.indexOf(zh ? '中芯国际' : 'SMIC'));
  }
});

test('Settings renders a signed-in paid plan with amount and usage', async () => {
  const factory = await loadFactory();
  const React = createHooks();
  React.__slots[0] = {
    configured: true,
    logged_in: true,
    account: { id: 'dsh_1', phone_masked: '138****0000' },
    plan: { kind: 'paid', active: true, expires_at: '2027-01-01T00:00:00.000Z' },
    trial: { used: 20, limit: 20, remaining: 0 },
    usage: {
      tasks_day_used: 2,
      tasks_day_limit: 50,
      records_day_used: 12,
      records_day_limit: 300,
      records_month_used: 42,
      records_month_limit: 2000,
      reset_at: '2026-12-10T00:00:00.000Z',
    },
    purchase: { amount_cents: 900, currency: 'CNY' },
  };
  const { renderWithHooks } = render(factory, React);
  const text = JSON.stringify(renderWithHooks());
  assert.match(text, /138\*\*\*\*0000/);
  assert.match(text, /firstQuery/);
  assert.doesNotMatch(text, /9\.00/);
  assert.match(text, /2\/50/);
  assert.match(text, /12\/300/);
  assert.match(text, /42\/2000/);
  // The trial ledger is reported by the server even after conversion; it must not be shown.
  assert.doesNotMatch(text, /remaining/);
  assert.match(text, /--dsw-alias-state-success-primary/);
});

test('Settings offers a key re-issue action when logged in without a key', async () => {
  const factory = await loadFactory();
  const React = createHooks();
  React.__slots[0] = {
    configured: false,
    logged_in: true,
    account: { id: 'dsh_1', phone_masked: '138****0000' },
    plan: { kind: 'paid', active: true, expires_at: '2027-01-01T00:00:00.000Z' },
    trial: null,
    usage: null,
    purchase: { amount_cents: 900, currency: 'CNY' },
  };
  const { renderWithHooks } = render(factory, React);
  const text = JSON.stringify(renderWithHooks());
  assert.match(text, /reissueKey/);
  assert.match(text, /--dsw-alias-state-idle-primary/);
});

test('Settings renders the login QR and code', async () => {
  const factory = await loadFactory();
  const React = createHooks();
  React.__slots[0] = { configured: false, logged_in: false };
  React.__slots[4] = {
    user_code: 'ABCD2345',
    verification_uri: 'https://trustats.cn/dsh/device',
    qr: 'data:image/svg+xml;base64,PHN2Zy8+',
  };
  const { renderWithHooks } = render(factory, React);
  const text = JSON.stringify(renderWithHooks());
  assert.match(text, /ABCD2345/);
  assert.match(text, /https:\/\/trustats\.cn\/dsh\/device\?code=ABCD2345/);
  assert.match(text, /data:image\/svg\+xml/);
});
