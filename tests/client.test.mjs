import assert from 'node:assert/strict';
import { test } from 'node:test';

test('client module registers a settings section and both dictionaries', async () => {
  const registrations = [];
  const dictionaries = [];
  let loaded = null;

  globalThis.window = {
    __ModuleLoader__: {
      load(definition) {
        loaded = definition;
      },
    },
  };

  const React = {
    createElement(type, props, ...children) {
      return { type, props, children };
    },
    useState(value) {
      return [value, () => {}];
    },
    useEffect() {},
    useCallback(fn) {
      return fn;
    },
    useRef(value) {
      return { current: value };
    },
  };

  await import('../client.js');
  assert.ok(loaded, 'module loader received a definition');
  assert.equal(loaded.id, 'dsh-trustats-patent');

  const plugin = loaded.factory((specifier) => {
    assert.equal(specifier, 'react');
    return React;
  });

  const ctx = {
    effect(fn) {
      return fn();
    },
    locale: {
      register(namespace, dict) {
        dictionaries.push({ namespace, dict });
      },
      bind() {
        return (key) => key;
      },
    },
    slots: {
      inject(name, callback) {
        assert.equal(name, 'settings.section');
        callback();
      },
      register(options, component) {
        registrations.push({ options, component });
        return () => {};
      },
    },
  };

  plugin.apply(ctx);

  assert.equal(dictionaries.length, 1);
  assert.equal(dictionaries[0].namespace, 'trustats-patent');
  assert.ok(dictionaries[0].dict.zh.nav);
  assert.ok(dictionaries[0].dict.en.nav);

  assert.equal(registrations.length, 1);
  assert.equal(registrations[0].options.name, 'settings.section');
  assert.equal(registrations[0].options.id, 'trustats-patent');
  assert.equal(typeof registrations[0].component, 'function');
});