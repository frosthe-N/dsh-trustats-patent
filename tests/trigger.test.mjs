import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isPatentResearchRequest } from '../index.js';

const asUser = (text) => ({ role: 'user', content: text });

test('rule 1: 插件/plugin + 专利/patent + a query ask', () => {
  const research = [
    '用插件查下中际旭创的专利',
    '插件查一下宁德时代专利',
    '用 plugin 对比 300308 和新易盛的 patent',
    'plugin: list patents of CATL',
    '用插件检索一下大唐电信的专利公开申请',
    'plugin 查 patent 申请号',
  ];
  for (const text of research) {
    assert.equal(isPatentResearchRequest(asUser(text)), true, text);
  }
});

test('rule 2: the product name 全量专利情报 / Comprehensive Patent Intelligence', () => {
  const research = [
    '用全量专利情报看一下宁德时代的研发简报',
    '全量专利情报帮我对比两家公司',
    '用 Comprehensive Patent Intelligence 查宁德时代',
    'Comprehensive Patent Intelligence: search patents',
  ];
  for (const text of research) {
    assert.equal(isPatentResearchRequest(asUser(text)), true, text);
  }
});

test('content parts are joined before matching', () => {
  const message = {
    role: 'user',
    content: [
      { type: 'text', text: '用插件查下' },
      { type: 'image', data: 'x' },
      { type: 'text', text: '300308 的专利' },
    ],
  };
  assert.equal(isPatentResearchRequest(message), true);
});

test('naming the plugin without a query ask is ordinary work', () => {
  const work = [
    '把“全量专利情报”推送到 dshmarket 插件市场',
    '你先把门禁问题解决下，对于非查询类 query，不要强制打开插件',
    '帮我修复插件专利计费',
    '改下插件里专利工具的提示词',
    'README 里的专利插件文档更新一下',
    '插件市场的专利条目怎么提交',
    '测试插件专利功能',
    '把专利工具的提示词改短一点',
  ];
  for (const text of work) {
    assert.equal(isPatentResearchRequest(asUser(text)), false, text);
  }
});

test('plain patent questions no longer start the gate', () => {
  const plain = [
    '中际旭创的专利布局',
    '对比 300308 与新易盛的授权专利',
    '为什么新易盛 NPO 的专利多？',
    'AI 光模块相关专利',
    '宁德时代近两年有哪些疑似外部受让的专利？',
  ];
  for (const text of plain) {
    assert.equal(isPatentResearchRequest(asUser(text)), false, text);
  }
});

test('non-patent messages, empty content and quoted transcripts are ignored', () => {
  assert.equal(isPatentResearchRequest(asUser('今天天气怎么样')), false);
  assert.equal(isPatentResearchRequest(asUser('')), false);
  assert.equal(isPatentResearchRequest(undefined), false);
  assert.equal(isPatentResearchRequest({ role: 'user', content: [{ type: 'image' }] }), false);

  const logQuote = '修一下插件报错\n> 用插件查专利';
  assert.equal(isPatentResearchRequest(asUser(logQuote)), false);

  const fenced = '把插件专利文案改一下\n```\n用插件查专利\n```';
  assert.equal(isPatentResearchRequest(asUser(fenced)), false);
});