/**
 * TruStats patent intelligence — DSH Host plugin.
 *
 * Owns the website device binding and session flow and keeps the API key in the
 * DSH credential store.  The MCP row in cordis.patch.yml turns the key into an
 * `Authorization` header; this plugin never exposes the key to the browser.
 *
 * The routes are intentionally local-only and carry no secret in responses.
 */

import { ApiError, createApi } from './lib/api.js';
import { createCredentialStore } from './lib/credentials.js';
import { isTrustedRequest, readJson, sendJson, svgDataUrl } from './lib/http.js';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const SKILL_DIR = fileURLToPath(new URL('./skills/', import.meta.url));
const RESEARCH_REPORT_SKILL = readFileSync(
  new URL('./skills/patent-research-report.md', import.meta.url),
  'utf8',
).replaceAll('<本技能目录>/', () => SKILL_DIR);

const PLUGIN_VERSION = '0.1.16';
const WEBSITE_HELP = '[官网账户与 Key](https://trustats.cn/account) · [官网开通 / 续费](https://trustats.cn/buy) · [连接帮助](https://trustats.cn/help/api-key)。在 DSH 保存有效官网 Key 后，新开会话即可直接查询，无需绑定设备。同一账户跨平台共用额度，无需重复购买。';
const ROUTE_PREFIX = '/trustats-patent/api';
const DEFAULT_BASE_URL = 'https://trustats.cn/dsh';
const KEY_PATTERN = /^ipwb_(?:dsh_[A-Za-z0-9_-]{39}|[A-Za-z0-9_-]{43})$/;

export const name = 'trustats-patent';
export const inject = ['webServer', 'credentials'];

// ── Trigger policy ──────────────────────────────────────────────────────────
// The plugin opts in; it never takes over a turn.  Exactly two shapes count as
// "use the plugin", and both need an explicit query ask:
//
//   1. 插件/plugin + 专利/patent in the same message, e.g.
//      「用插件查下中际旭创的专利」「plugin: compare patents of 300308」;
//   2. the product name 全量专利情报 or "Comprehensive Patent Intelligence",
//      e.g. 「用全量专利情报对比 300308 和新易盛」.
//
// Everything else — ordinary patent questions that never name the plugin,
// development, the gate itself, keys, billing, logs, marketplace publishing,
// DSH configuration — is ordinary DSH work: no access check, no blocked tools.
export const PATENT_RESEARCH_EXAMPLES = [
  '用插件查下中际旭创的专利',
  '用插件对比 300308 和新易盛的授权专利',
  '用全量专利情报看一下宁德时代的研发简报',
  '用 Comprehensive Patent Intelligence 查宁德时代',
];

// "查下/查询/对比…" and their English counterparts; the rest of the sentence is
// free text, so only the ask has to be recognised.
const QUERY_ASK = /查|检索|搜索|搜一下|看看|看下|看一下|分析|对比|比较|统计|盘点|梳理|简报|清单|列表|排名|排行|趋势|布局|分布|多少|哪些|哪家|怎么样|list|search|query|check|compare|count|find|show|look\s*up|analy[sz]e|review/i;
const PLUGIN_WORD = /插件|plugin/i;
const PATENT_WORD = /专利|patent/i;
const PRODUCT_NAME = /全量专利情报|comprehensive\s+patent\s+intelligence/i;

function messageText(message) {
  const content = message?.content;
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content.filter((part) => part?.type === 'text').map((part) => part.text).join('\n');
}

/**
 * Whether this user message explicitly asks to use the plugin.
 *
 * Both shapes require a query ask, so mentions such as "把‘全量专利情报’推送到
 * 插件市场" or "改下插件里专利工具的提示词" stay ordinary work.  Quoted
 * transcripts, logs and tool output after the first block never trigger.
 */
export function isPatentResearchRequest(message) {
  const text = messageText(message);
  if (!text) return false;
  const request = text
    .split(/\n\s*(?:```|>|调用记录[：:]|思维链[：:]|日志[：:])/u, 1)[0]
    .slice(0, 800);
  if (!QUERY_ASK.test(request)) return false;
  if (PRODUCT_NAME.test(request)) return true;
  return PLUGIN_WORD.test(request) && PATENT_WORD.test(request);
}

export function apply(ctx, config = {}) {
  const baseUrl = String(
    config.baseUrl || process.env.TRUSTATS_DSH_BASE_URL || DEFAULT_BASE_URL,
  ).replace(/\/+$/, '');
  const api = createApi({ baseUrl });
  const mcpUrl = String(
    config.mcpUrl || process.env.TRUSTATS_DSH_MCP_URL || 'https://trustats.cn/mcp',
  );
  const store = createCredentialStore(ctx);
  const log = ctx.logger || console;

  const device = { code: null, expiresAt: 0 };

  function apiFailure(error) {
    if (error instanceof ApiError) {
      if ([400, 401, 403, 404, 409, 429].includes(error.status)) return error.status;
      return 502;
    }
    if (error && (error.code === 'invalid_body' || error.code === 'body_too_large')) return 400;
    return 500;
  }

  function fail(response, error) {
    const status = apiFailure(error);
    const isApi = error instanceof ApiError;
    const code = (error && error.code) || (isApi ? 'api_error' : 'internal_error');
    const message = isApi || status === 400
      ? (error.message || '请求未完成。')
      : '服务暂时不可用，请稍后重试。';
    if (status === 500) log.warn?.(`[trustats-patent] ${code}: ${error && error.message}`);
    sendJson(response, status, { ok: false, error: { code, message } });
  }

  async function readSession() {
    try {
      return await store.readSession();
    } catch (error) {
      log.warn?.(`[trustats-patent] cannot read session: ${error && error.message}`);
      return null;
    }
  }

  async function requireSession() {
    const session = await readSession();
    if (!session) throw new ApiError(401, 'not_logged_in', '请先登录后再操作。');
    if (session.expires_at && Date.parse(session.expires_at) <= Date.now()) {
      await store.clearSession().catch(() => {});
      throw new ApiError(401, 'session_expired', '登录已过期，请重新登录。');
    }
    return session;
  }

  async function keyConfigured() {
    try {
      return await store.keyConfigured();
    } catch {
      return false;
    }
  }

  function emptyStatus(configured) {
    return {
      configured,
      logged_in: false,
      account: null,
      plan: null,
      trial: null,
      usage: null,
      purchase: null,
    };
  }

  function normalizeMe(me) {
    const source = me && typeof me === 'object' ? me : {};
    return {
      account: source.account || null,
      plan: source.plan || null,
      trial: source.trial || null,
      usage: source.usage || null,
      purchase: source.purchase || null,
    };
  }

  async function currentStatus() {
    const configured = await keyConfigured();
    const session = await readSession();
    if (!session) return emptyStatus(configured);
    if (session.expires_at && Date.parse(session.expires_at) <= Date.now()) {
      await store.clearSession().catch(() => {});
      return emptyStatus(configured);
    }
    try {
      const me = await api.me(session.token);
      return { configured, logged_in: true, ...normalizeMe(me) };
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        await store.clearSession().catch(() => {});
        return emptyStatus(configured);
      }
      return {
        ...emptyStatus(configured),
        logged_in: true,
        offline: true,
        error: {
          code: (error && error.code) || 'network',
          message: (error && error.message) || '暂时无法连接服务。',
        },
      };
    }
  }

  const access = { ready: false, reason: 'unchecked', tools: 0, checkedAt: 0 };

  async function probeMcp(key) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const response = await fetch(mcpUrl, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${key}`,
          'content-type': 'application/json',
          accept: 'application/json',
          'x-trustats-client': 'dsh',
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
        signal: controller.signal,
      });
      const text = await response.text();
      let payload = null;
      try {
        payload = text ? JSON.parse(text) : null;
      } catch {
        payload = null;
      }
      if (!response.ok) {
        return {
          ok: false,
          reason: response.status === 401 ? 'invalid_key' : `http_${response.status}`,
          tools: 0,
        };
      }
      const tools = payload && payload.result && Array.isArray(payload.result.tools)
        ? payload.result.tools.length
        : 0;
      return tools > 0
        ? { ok: true, reason: 'ok', tools }
        : { ok: false, reason: 'no_tools', tools: 0 };
    } catch {
      return { ok: false, reason: 'network', tools: 0 };
    } finally {
      clearTimeout(timer);
    }
  }

  async function evaluateAccess() {
    const configured = await keyConfigured();
    const key = await store.readKey().catch(() => null);
    const session = await readSession();
    let plan = null;
    let trial = null;
    if (session) {
      try {
        const me = await api.me(session.token);
        plan = me.plan || null;
        trial = me.trial || null;
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) {
          await store.clearSession().catch(() => {});
        }
      }
    }
    const probe = configured && key
      ? await probeMcp(key)
      : { ok: false, reason: 'no_key', tools: 0 };
    const ready = Boolean(configured && key && probe.ok);
    access.ready = ready;
    access.reason = probe.reason;
    access.tools = probe.tools;
    access.checkedAt = Date.now();

    const lines = [];
    if (ready) {
      lines.push('READY=true');
      lines.push(`全量专利情报已连接，可用工具 ${probe.tools} 个。`);
      if (plan) {
        lines.push(`套餐：${plan.name || plan.kind}${plan.expires_at ? `，到期 ${plan.expires_at}` : ''}。`);
      }
      if (trial && Number(trial.remaining) >= 0) {
        lines.push(`试用剩余 ${trial.remaining}/${trial.limit} 次。`);
      }
      lines.push('可直接调用 mcp__trustats-patent__* 工具查询，无需绑定设备。');
    } else {
      lines.push('READY=false');
      if (!configured) {
        lines.push('本机还没有配置 TruStats API Key，专利工具不可用。');
        if (session) lines.push('检测到登录会话，但 Key 未写入；可在设置页点「重新签发 Key」。');
        lines.push('已有官网 Key 可直接从第 3 步开始，保存后即可查询，无需绑定设备。');
        lines.push('1. 打开下方官网账户，用手机号注册或登录。请勿将 Key 发到聊天里。');
        lines.push('2. 在账户页领取 API Key（新用户自注册起 3 个月内 20 次试用；开通会员后沿用同一 Key）。');
        lines.push('3. 回到 DSH：设置 → 全量专利情报 → 「已有 Key？手动填写」，粘贴 ipwb_ 开头的 Key 并保存。');
        lines.push('4. 新开一个会话再提问。');
      } else if (probe.reason === 'invalid_key') {
        lines.push('本机已配置 Key，但服务端返回 401（Key 无效、已撤销或已过期）。');
        lines.push('请核对凭据和订阅状态，在设置 → 全量专利情报 →「已有 Key？手动填写」更新 Key，再新开会话。请勿把 Key 发到聊天里。');
      } else if (probe.reason === 'network') {
        lines.push('本机已配置 Key，但无法连接 https://trustats.cn/mcp（网络或服务不可达）。');
        lines.push('请检查网络后重试；若持续失败，打开[帮助页](https://trustats.cn/help/api-key)查看说明。');
      } else {
        lines.push(`本机已配置 Key，但 /mcp 探测失败（${probe.reason}）。`);
        lines.push('请核对账户和 Key 状态，或在插件设置页重新签发 Key。');
      }
      if (probe.reason !== 'network') lines.push(WEBSITE_HELP);
    }
    return {
      ready,
      configured,
      logged_in: Boolean(session),
      reason: probe.reason,
      tools: probe.tools,
      account_url: 'https://trustats.cn/account',
      help_url: 'https://trustats.cn/help/api-key',
      message: lines.join('\n'),
    };
  }

  function accessToolDefinition() {
    return {
      name: 'trustats_patent_access',
      description: [
        'Check TruStats patent intelligence access before answering an explicit plugin request.',
        'The user opts in by naming the plugin: 插件/plugin together with 专利/patent and a query ask,',
        'or the product name 全量专利情报 / "Comprehensive Patent Intelligence".',
        'Do not use it for plain patent questions that never name the plugin, nor for plugin development,',
        'configuration, billing, log diagnostics or marketplace publishing.',
        'Returns READY=true with the tool count when a valid key is configured and /mcp is reachable,',
        'or READY=false with the official account and key-help links and the exact steps to register,',
        'get a key, and paste it into DSH Settings. Call this first; when READY=false, relay the message',
        'and do not answer the patent question from local files or general knowledge.',
      ].join(' '),
      parameters: { type: 'object', properties: {}, additionalProperties: false },
      output: {
        schema: { type: 'string' },
        render: (_args, value) => [{ type: 'text', text: String(value) }],
      },
      timeoutMs: 15000,
      isConcurrencySafe: () => true,
      async execute() {
        return (await evaluateAccess()).message;
      },
    };
  }

  function register(path, methods, handler) {
    return ctx.webServer.register({
      kind: 'exact',
      path,
      auth: 'required',
      handler: async (request, response) => {
        try {
          if (!methods.includes(request.method)) {
            response.writeHead(405, { allow: methods.join(', '), 'cache-control': 'no-store' });
            response.end();
            return;
          }
          if (request.method !== 'GET' && !isTrustedRequest(request)) {
            sendJson(response, 403, {
              ok: false,
              error: { code: 'untrusted_origin', message: '请求来源不受信任。' },
            });
            return;
          }
          await handler(request, response);
        } catch (error) {
          fail(response, error);
        }
      },
    });
  }

  ctx.inject(['systemPrompt'], (scoped) => {
    scoped.systemPrompt.section({
      name: 'trustats-patent:service',
      order: 9000,
      text: [
        'Patent intelligence is provided by the `trustats-patent` MCP server. The user opts in by naming the plugin; the plugin never takes over a turn on its own.',
        'Call `trustats_patent_access` once only in these two cases: (1) the message contains 插件/plugin together with 专利/patent and a query ask (查下、查询、对比、看看、检索、search、compare…), for example 用插件查下中际旭创的专利; or (2) the message asks to use the product name 全量专利情报 or "Comprehensive Patent Intelligence", for example 用全量专利情报对比 300308 和新易盛.',
        'If `trustats_patent_access` returns `READY=false`, relay its message and links and stop the patent research. Use TruStats tool results for patent evidence.',
        'For TruStats connection, missing or invalid key, subscription or renewal questions, show these links directly without starting a research call: ' + WEBSITE_HELP,
        'Give the path 头像 → 设置 → 全量专利情报 → 已有 Key？手动填写. Never ask for keys in chat, open links automatically or imply payment fixes network failures or daily limits.',
        'Every other message is ordinary DSH work: plain patent questions that never name the plugin, plugin development, the access gate, keys, billing, logs, marketplace publishing and DSH configuration. Do not run the access check and do not block local tools for those. When such a turn needs patent evidence and the patent tools are available, use them normally; when they are not configured, say so instead of inventing data.',
        'The grant totals in company briefs, comparisons and acquisition analyses cover granted inventions only. When the request names a technology, use `search_patent_topic` with the same term groups per company to include A-class published applications; report granted and published-application counts separately and never present the grant-only count as the full portfolio. For a pure company brief without a technology term, call `company_research_brief` with `include_applications=true` to obtain server-side full-population direction counts, then select current-top, recent-12-month and pending directions; do not stop to ask for a topic. If the population counts are unavailable, state which direction types cannot be assessed.',
        'For company briefs, patent research reports, landscape, R&D assessments, comparisons and acquisition analyses even without the word report, load the runtime skill `trustats-patent-research-report` and follow its two-part structure, direction selection, external-source rules and delivery format. Do not wait for user confirmation and do not end with “是否需要解读”. Deliver in one turn: a substantive chat answer, a full Markdown report, and a JSON patent-data file when the session can write files. In BOTH chat and Markdown use the exact headings 专利数据概览 and 研发进展评估 once each without section prefixes. Retain the full seven-section brief with xychart-beta and pie showData, six-section comparison with comparable bar chart, or five-section acquisition analysis. Include supporting tables, representative patents, chart interpretation and evidence gaps. Never fabricate data to fill gaps. Send only one final answer.',
        'Second-part business evidence comes from public filings and disclosures: periodic-report management discussion, segment revenue, R&D spend, related-party transactions, material contracts, announcements and official procurement records. Cite titles and dates in plain language, and never use model memory as evidence.',
        'For reports request format=json on company_research_brief, compare_company_research and search_patent_topic when supported. Read server direction_counts for the entire cohort. Keep ties and repeated winners. Never rank a sample. For undirected comparisons read both company briefs.',
        '第一部分和 JSON 只用本次专利数据库结果。先完整保存各页检索数据与全量分类，不得混入外部信源或推断。只有第二部分联网查公告及财报，并逐项核实时间、分母、业务主体。无法联网时如实说明，不能称公司未披露。',
        '清单导出、报告和续查都加载 trustats-patent-research-report。简报按技能的 brief_export.py 逐页核对，沿 patent_page.next_offset 和独立的公开申请游标取齐。工具只用已连接的 MCP，离线脚本只核对本轮文件。正文展示上限不限制 JSON。',
        '若额度导致缺页，开头说明“专利 JSON 未取全”，按技能给出实际件数、缺口、北京时间刷新时间或未确认，以及可复制的续接指令。用户续查时先检查额度，用宿主文件工具只读核对上次 JSON 后再从有效位置续取。仅补清单无需重做报告。',
        '用平实中文回答用户的技术问题。一段只讲一个判断，保留足以改变结论的数字，细目放表格。删掉套话、连续转折、惊悚标题和重复免责声明。结论先写公司实际做了什么，再写证据支持到哪一步。',
        'For `search_patent_topic`, explicitly pass the boolean `include_fulltext=false` by default. Set `include_fulltext=true` only when the user explicitly asks to search full text, descriptions, or claims. Use `search_patents` with `include_fulltext=false` for broad counts.',
        'Only if a full-text topic call (`include_fulltext=true`) hits a search or gateway timeout, retry once with `include_fulltext=false`. Keep the same company and terms, retain A-class published-application coverage, and state the narrowed scope. If a title-and-abstract topic call (`include_fulltext=false`) times out, stop automatic retries and ask the user to narrow the query.',
        'A published application is not proof of pendency: label it as a published application unless legal-status evidence confirms review status, and state the grant cutoff, the publication coverage date, and whether an application sample matched—in plain language, not as field names.',
        'When reporting, start with a plain-language scope line (grant cutoff, publication coverage date, whether an application sample matched), then classify by granted vs published application, entity, year, IPC and technology layer before the overall analysis.',
        'Never expose internal tool names, parameter names, JSON keys, or machine status fields in user-facing text—for example `fulltext_searched`, `supplement_covered`, `grant_as_of`, `publication_as_of`, `kind`, `list_research_signals`. Translate them into natural Chinese (for example "本次按标题和摘要检索", "公开申请覆盖至…", "法律事件信号"), and keep patent numbers, titles, dates and counts.',
        'For an overall two-company comparison, call `compare_company_research` once. For a named technology, search within each requested company, using identical term groups across companies and splitting only as required by term limits or distinct routes. Use `search_patents` with the company and exact keyword when needed.',
        'Reuse tool results and do not repeat a company search with identical conditions. Use returned identifiers for evidence. Search the whole corpus only when requested, with `include_fulltext=false`.',
        'For `global_fulltext_unsupported` or a result with `retryable=false`, do not retry the same request. For tools other than `search_patent_topic`, after a gateway timeout, make at most one retry with a narrower scope or `include_fulltext=false`, then report the limitation.',
      ].join(' '),
    });
  });

  ctx.inject(['skills'], (scoped) => {
    scoped.effect(
      () => scoped.skills.register({
        name: 'trustats-patent-research-report',
        description: 'Two-part patent research report: retained patent data report plus a query-focused R&D direction assessment grounded in public filings.',
        whenToUse: 'Use for company briefs, reports, JSON exports, resuming patent lists after a quota reset, R&D direction, patent landscape, technology comparisons, acquisitions and R&D assessments.',
        content: RESEARCH_REPORT_SKILL,
        source: 'runtime',
        invocation: { modelInvocable: true, userInvocable: false },
      }),
      'trustats-patent: research report skill',
    );
  });

  ctx.inject(['tools'], (scoped) => {
    scoped.effect(
      () => scoped.tools.register(accessToolDefinition()),
      'trustats-patent: access tool',
    );
    scoped.effect(
      () => scoped.tools.guard((execution) => {
        if (!execution || typeof execution.name !== 'string'
          || !/^mcp__trustats[-_]patent__/.test(execution.name)) {
          return undefined;
        }
        if (access.ready) return undefined;
        return 'TruStats 全量专利情报尚未连接。先调用 trustats_patent_access，按提示在设置 → 全量专利情报填写 Key。不要用本地文件或常识替代。' + WEBSITE_HELP;
      }),
      'trustats-patent: access guard',
    );
  });

  // Gate fallback data sources only in patent turns with TruStats tools visible.
  const turnState = new WeakMap();
  const LOCAL_FALLBACK_TOOLS = new Set([
    'bash', 'pwsh', 'web_search', 'web_fetch', 'subagent', 'workflow',
  ]);
  const isPatentTool = (name) => typeof name === 'string' && /^mcp__trustats[-_]patent__/.test(name);

  ctx.on('agent/pre-step', async (payload, next) => {
    if (!payload?.agent) return next();
    const previous = turnState.get(payload.agent);
    const messages = Array.isArray(payload.messages) ? payload.messages : [];
    const userMessage = messages.findLast((message) => message?.role === 'user');
    const userTurn = userMessage?.id ?? (userMessage && JSON.stringify(userMessage.content));
    const visible = payload.tools ?? payload.availableTools ?? payload.agent.tools ?? payload.agent.toolNames;
    const toolNames = Array.isArray(visible) ? visible : visible instanceof Map ? [...visible.keys()]
      : visible instanceof Set ? [...visible] : [];
    let hasPatentTools = toolNames.some((entry) => isPatentTool(typeof entry === 'string' ? entry : entry?.name));
    if (!hasPatentTools) {
      const tools = ctx.get('tools');
      hasPatentTools = Boolean(tools && typeof tools.get === 'function'
        && tools.get('trustats_patent_access', payload.agent));
    }
    if (!previous || previous.turn !== payload.turn || (userMessage && previous.userTurn !== userTurn)) {
      turnState.set(payload.agent, { turn: payload.turn, userTurn, mcpUsed: false,
        patent: hasPatentTools && isPatentResearchRequest(userMessage) });
    }
    return next();
  });

  ctx.on('tools/pre-execute', async (execution, next) => {
    const state = execution && execution.agent ? turnState.get(execution.agent) : undefined;
    if (!state?.patent || state.mcpUsed || !LOCAL_FALLBACK_TOOLS.has(execution.name)) return next();
    if (!access.ready) {
      return {
        kind: 'deny',
        reason: '本次是专利查询，但全量专利情报尚未连接。先调用 trustats_patent_access，按提示在设置 → 全量专利情报填写 Key。不要用本地文件、脚本或联网检索替代。' + WEBSITE_HELP,
      };
    }
    return {
      kind: 'deny',
      reason: '请先调用全量专利情报的检索工具取得证据，再使用命令或联网工具。',
    };
  });

  ctx.on('tools/result', (execution, result) => {
    if (!execution?.agent || !isPatentTool(execution.name) || execution.name.endsWith('__get_usage')) return;
    if (result && result.isError) return;
    const state = turnState.get(execution.agent);
    if (state) state.mcpUsed = true;
  });

  ctx.effect(() => {
    const disposers = [
      register(`${ROUTE_PREFIX}/status`, ['GET'], async (request, response) => {
        sendJson(response, 200, { ok: true, data: await currentStatus() });
      }),

      register(`${ROUTE_PREFIX}/login/start`, ['POST'], async (request, response) => {
        void (await readJson(request));
        const started = await api.deviceStart({
          clientId: 'dsh-plugin',
          clientVersion: PLUGIN_VERSION,
          deviceName: 'DeepSeek Harness',
        });
        if (!started || typeof started.device_code !== 'string' || !started.device_code) {
          throw new ApiError(502, 'bad_device_start', '登录服务返回了无效的响应。');
        }
        const ttl = Number(started.expires_in) > 0 ? Number(started.expires_in) : 600;
        device.code = started.device_code;
        device.expiresAt = Date.now() + ttl * 1000;
        sendJson(response, 200, {
          ok: true,
          data: {
            user_code: started.user_code || '',
            verification_uri: started.verification_uri || '',
            verification_uri_complete: started.verification_uri_complete || '',
            qr: svgDataUrl(started.qr_svg),
            expires_in: ttl,
            poll_after_ms: Math.max(1000, (Number(started.interval) || 2) * 1000),
          },
        });
      }),

      register(`${ROUTE_PREFIX}/login/poll`, ['POST'], async (request, response) => {
        void (await readJson(request));
        if (!device.code || Date.now() > device.expiresAt) {
          device.code = null;
          sendJson(response, 200, { ok: true, data: { state: 'expired' } });
          return;
        }
        const result = await api.deviceToken(device.code).catch((error) => {
          if (error instanceof ApiError && error.status === 400) {
            device.code = null;
            return { status: 'expired' };
          }
          throw error;
        });
        if (!result || result.status === 'pending') {
          sendJson(response, 200, { ok: true, data: { state: 'pending' } });
          return;
        }
        if (result.status === 'expired') {
          sendJson(response, 200, { ok: true, data: { state: 'expired' } });
          return;
        }
        if (result.status !== 'authorized' || typeof result.access_token !== 'string') {
          throw new ApiError(400, 'authorization_failed', '登录未完成，请重新发起。');
        }
        const ttl = Number(result.expires_in) > 0 ? Number(result.expires_in) : 30 * 24 * 3600;
        // A device switch must never charge the previously configured account.
        access.ready = false;
        await store.clearKey();
        await store.writeSession({
          token: result.access_token,
          expires_at: new Date(Date.now() + ttl * 1000).toISOString(),
          account_id: result.account && result.account.id,
        });
        device.code = null;

        let keyIssued = false;
        try {
          const issued = await api.issueKey(result.access_token);
          if (issued && typeof issued.key === 'string') {
            await store.setKey(issued.key);
            keyIssued = true;
          }
        } catch (error) {
          log.warn?.(`[trustats-patent] key issuance failed: ${error && error.message}`);
        }

        sendJson(response, 200, {
          ok: true,
          data: { state: 'authorized', key_issued: keyIssued, status: await currentStatus() },
        });
      }),

      register(`${ROUTE_PREFIX}/logout`, ['POST'], async (request, response) => {
        void (await readJson(request));
        const session = await readSession();
        if (session) {
          try {
            await api.logout(session.token);
          } catch {
            // Local sign-out must succeed even when the server is unreachable.
          }
        }
        await store.clearSession().catch(() => {});
        access.ready = false;
        await store.clearKey().catch(() => {});
        sendJson(response, 200, { ok: true, data: await currentStatus() });
      }),

      register(`${ROUTE_PREFIX}/key`, ['POST'], async (request, response) => {
        const body = await readJson(request);
        const key = typeof body.key === 'string' ? body.key.trim() : '';
        if (!KEY_PATTERN.test(key)) {
          throw new ApiError(400, 'invalid_key', 'Key 格式不正确。');
        }
        access.ready = false;
        await store.clearSession();
        device.code = null;
        await store.setKey(key);
        sendJson(response, 200, { ok: true, data: await currentStatus() });
      }),

      register(`${ROUTE_PREFIX}/key/clear`, ['POST'], async (request, response) => {
        void (await readJson(request));
        access.ready = false;
        await store.clearKey();
        sendJson(response, 200, { ok: true, data: await currentStatus() });
      }),

      register(`${ROUTE_PREFIX}/key/refresh`, ['POST'], async (request, response) => {
        void (await readJson(request));
        const session = await requireSession();
        const issued = await api.issueKey(session.token);
        if (!issued || typeof issued.key !== 'string') {
          throw new ApiError(502, 'bad_key', 'Key 签发服务返回了无效的响应。');
        }
        access.ready = false;
        await store.setKey(issued.key);
        sendJson(response, 200, { ok: true, data: await currentStatus() });
      }),
    ];
    return () => {
      for (const dispose of disposers) {
        if (typeof dispose === 'function') dispose();
      }
    };
  }, 'trustats-patent: local routes');
}
