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
  assert.match(prompt, /BOTH chat and Markdown.*专利数据概览.*研发进展评估.*xychart-beta.*pie showData/);
  assert.doesNotMatch(prompt, /one `search_patent_topic` call per company/);
  const overview = skill.content.replaceAll("\r\n", "\n").split('\n## 专利数据概览\n')[1].split('\n## 研发进展评估\n')[0];
  const sections = overview.split(/^### /m);
  for (const [index, count] of [[1, 7], [2, 6], [3, 5]]) {
    const ids = [...sections[index].matchAll(/(?:^|[、写] ?)([1-7]) /gm)].map(m => Number(m[1]));
    assert.deepEqual(ids, Array.from({ length: count }, (_, n) => n + 1));
  }
  assert.match(overview, /分类命中次数.*去重申请数/);
  assert.match(overview, /法律状态.*权属.*时效.*类型.*地域.*质量/);
  assert.match(overview, /等宽文本条形图/);
  assert.match(skill.content, /"schema_version":"2.0","results":\[\],"limitations":\[\]/);
  assert.doesNotMatch(skill.content, /聊天给简短数据|第一部分要点|第二部分判断/);
  const charts = [...overview.matchAll(/```mermaid\n([\s\S]*?)\n```/g)].map(m => m[1]);
  assert.equal(charts.length, 2);
  const labels = JSON.parse(charts[0].match(/x-axis (\[.*\])/)[1]);
  const bars = JSON.parse(charts[0].match(/bar (\[.*\])/)[1]);
  assert.equal(labels.length, bars.length);
  assert.ok(Math.max(...bars) <= Number(charts[0].match(/0 --> (\d+)/)[1]));
  assert.match(charts[1], /^pie showData\n/);
  assert.equal(skill.name, 'trustats-patent-research-report');
  assert.equal(skill.invocation.modelInvocable, true);
  assert.match(skill.content, /当前专利最多方向/);
  assert.match(skill.content, /最近一年公开申请最多方向/);
  assert.match(skill.content, /申请中方向/);
  assert.match(skill.content, /聊天回复必须是可独立阅读的正文/);
  assert.match(skill.content, /不输出 `\.docx`/);
  assert.match(skill.content, /JSON 专利检索数据/);
  assert.match(prompt, /专利 JSON 未取全/);
  assert.match(skill.content, /scripts\/brief_export\.py/);
  assert.doesNotMatch(skill.content, /<本技能目录>/);
  for (const rule of ['patent_page.next_offset', 'application_publications.next_offset',
    'next_request', 'complete=true', '--stop quota', '--reset-at', '新会话附上原 JSON', '请用全量专利情报续查']) {
    assert.ok(skill.content.includes(rule), rule);
  }
  assert.doesNotMatch(prompt, /a-share-patent-research/);
});
