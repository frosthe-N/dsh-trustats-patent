import assert from 'node:assert/strict';
import { test } from 'node:test';
import { apply } from '../index.js';

test('system prompt and runtime skill enforce the two-part report', () => {
  let prompt = '';
  let skill = null;
  const ctx = {
    get() {
      return undefined;
    },
    effect(fn) {
      const dispose = fn();
      return typeof dispose === 'function' ? dispose : () => {};
    },
    inject(names, callback) {
      if (names.includes('systemPrompt')) {
        callback({
          systemPrompt: {
            section(definition) {
              prompt = definition.text;
            },
          },
        });
      }
      if (names.includes('tools')) {
        callback({
          effect(fn) {
            fn();
          },
          tools: {
            register() {
              return () => {};
            },
            guard() {
              return () => {};
            },
          },
        });
      }
      if (names.includes('skills')) {
        callback({
          effect(fn) {
            fn();
          },
          skills: {
            register(definition) {
              skill = definition;
              return () => {};
            },
          },
        });
      }
    },
    on() {},
    webServer: {
      register() {
        return () => {};
      },
      getOrigin() {
        return 'http://127.0.0.1:65535';
      },
    },
    logger: { warn() {}, error() {}, info() {} },
  };

  apply(ctx, { baseUrl: 'https://trustats.cn/dsh' });

  assert.match(prompt, /For `search_patent_topic`, explicitly pass the boolean `include_fulltext=false` by default/);
  assert.match(prompt, /Set `include_fulltext=true` only when the user explicitly asks/);
  assert.match(prompt, /Only if a full-text topic call \(`include_fulltext=true`\).*timeout, retry once with `include_fulltext=false`/);
  assert.match(prompt, /title-and-abstract topic call \(`include_fulltext=false`\) times out, stop automatic retries/);
  assert.match(prompt, /For tools other than `search_patent_topic`, after a gateway timeout/);
  assert.match(prompt, /retain A-class published-application coverage/);
  assert.match(prompt, /Never expose internal tool names/);
  assert.match(prompt, /plain-language/);
  assert.match(prompt, /list_research_signals/);
  assert.match(prompt, /publication_as_of/);
  assert.match(prompt, /supplement_covered/);
  assert.match(prompt, /Call `trustats_patent_access` once only in these two cases/);
  assert.match(prompt, /用插件查下中际旭创的专利/);
  assert.match(prompt, /Comprehensive Patent Intelligence/);
  assert.match(prompt, /Do not run the access check and do not block local tools/);
  assert.match(prompt, /include_applications=true/);
  assert.match(prompt, /do not stop to ask for a topic/);
  assert.match(prompt, /trustats-patent-research-report/);
  assert.match(prompt, /Do not wait for user confirmation/);
  assert.match(prompt, /a substantive chat answer/);
  assert.doesNotMatch(prompt, /ask for a topic before claiming application coverage/);
  assert.match(prompt, /Never rank a sample/);
  assert.match(skill.content, /direction_counts/);
  assert.match(skill.content, /第一部分和 JSON 只用本次专利数据库结果/);
  assert.match(skill.content, /只在第二部分调用联网检索/);
  assert.equal(skill.name, 'trustats-patent-research-report');
  assert.equal(skill.invocation.modelInvocable, true);
  assert.match(skill.content, /当前专利最多方向/);
  assert.match(skill.content, /最近一年公开申请最多方向/);
  assert.match(skill.content, /申请中方向/);
  assert.match(skill.content, /聊天回复必须是可独立阅读的正文/);
  assert.match(skill.content, /不输出 `\.docx`/);
  assert.match(skill.content, /JSON 专利检索数据/);
  assert.doesNotMatch(prompt, /a-share-patent-research/);
});
