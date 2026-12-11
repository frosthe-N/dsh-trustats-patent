# 全量专利情报 · DSH 插件

DeepSeek Harness（DSH）插件：在聊天里查询 A 股上市公司的专利、研发简报与受让证据。产品名与 WorkBuddy 专家一致：**全量专利情报 / Comprehensive Patent Intelligence**，图标与官网、WorkBuddy 同款四格图标。

- **Host 插件**：账户、设备码登录、20 次试用、月度订阅、Key 写入 DSH 凭据库；
- **Client 插件**：设置页「全量专利情报」，二维码登录 / 试用进度 / 购买二维码 / 用量；
- **MCP 桥**：把 `https://trustats.cn/mcp` 的工具注册给 Agent，Key 由 `${credential:TRUSTATS_DSH_KEY}` 注入。

DSH 签发的 `ipwb_dsh_` Key 走 DSH 账户权益；也可手动填入官网 API Key，使用官网账户权益，与其他接入平台共用查询额度。

## 安装

### 本地目录（开发 / 自用）

1. 打开 DSH 的 **Plugins** 页面；
2. 选择 **Add plugin**，指向本仓库根目录（含 `package.json` 的那一层）；
3. 启用后打开 **Settings → 全量专利情报**。

> 本地目录安装是链接式安装，修改 `client.js`、`index.js`、`locale/*.json` 或 `icon.svg` 后，需要重启 DSH（或在 Plugins 页禁用再启用）才会加载新版本；Host 路由可能已热更，但 Client 页面和图标不会。

也可以用 `plugin_manager` 的 `install_bundle`，`target` 传本目录的绝对路径。安装后建议新开一个会话再验证工具。

### 发布包

`npm pack` 后把 tarball 作为 bundle 安装；市场索引条目可直接指向本包的 npm 版本或 Git 仓库。包内 `files` 已包含 Host/Client、locale、图标与详情页。

## 在对话或任务里调用

1. 打开 **Settings → 全量专利情报**，扫码登录（DSH Key）或手动填入官网 API Key；状态显示「已连接」。
2. **新开一个会话或任务**（MCP 工具在 Key 写入后注册；已存在的会话可能看不到新工具）。
3. 直接用自然语言提问，例如：
   - 「用全量专利情报看一下宁德时代（300750）的发明专利简报」
   - 「对比中际旭创和新易盛在近封装光学（NPO）的专利布局」
   - 「宁德时代近两年有哪些疑似外部受让的专利？」
   - 「查一下澜起科技 CXL 相关专利」
   - 「查一下大唐电信后量子密码的授权专利和已公开申请」
4. 模型会先调用 `trustats_patent_access` 校验 Key 和 `/mcp` 连通性；如果返回 `READY=false`，它会直接给出官网账户/帮助链接和领 Key、填 Key 步骤，并停止，不会用本地文件或常识替代。
5. 校验通过后，模型按插件的系统提示词调用 `mcp__trustats-patent__*` 工具：先取授权简报，再对技术主题补一次 `search_patent_topic`，把 `grant` 与 `application` 分列。若模型需要提示，可以直接说「调用 `company_research_brief` 工具」或「使用全量专利情报 MCP 工具」。

任务/定时任务使用同一套 Host 工具；如果任务在 Key 配置之前创建，重新开一个任务。受限的子代理预设如果没有包含 MCP 工具，需要在主会话或允许全部工具的预设里运行。

## 触发规则（什么时候用插件）

插件是**显式调用**的能力，不是会话模式。只有两种说法会让它接管本轮：

1. **点名插件**：同一句话里同时出现「插件 / plugin」和「专利 / patent」，并带有检索诉求（查下、查询、对比、看看、检索、search、compare…），例如：
   - 「用插件查下中际旭创的专利」
   - 「插件查一下宁德时代专利」
   - 「用 plugin 对比 300308 和新易盛的 patent」
2. **点名产品全名**：「全量专利情报」或「Comprehensive Patent Intelligence」，例如：
   - 「用全量专利情报看一下宁德时代的研发简报」
   - 「用 Comprehensive Patent Intelligence 查宁德时代」

其余都不触发（不要求 Key，也不拦截命令／联网工具）：不带插件名的普通专利提问、开发与构建、上架与发布、门禁／Key／计费／日志排查、DSH 配置与提示词调整。提到全名但没有检索诉求（例如「把『全量专利情报』推送到插件市场」）同样不算触发。

判定在 `index.js` 的 `isPatentResearchRequest`，只看用户消息首段（800 字内，代码块与引用块不参与）：先要有检索诉求，再看是否命中规则 1 或规则 2。同一套措辞也写进了系统提示词和 `trustats_patent_access` 的工具描述，避免模型与门禁两套标准。

## 正式 MCP 工具

| 工具 | 用途 |
| --- | --- |
| `search_patents` | 按单个关键词检索发明授权公告 |
| `company_research_brief` | 查看公司研发与专利布局简报 |
| `analyze_technology_acquisition` | 分析外部受让和技术获取线索 |
| `compare_company_research` | 按同一口径对比两家公司的研发专利 |
| `list_research_signals` | 分页查看法律事件和权属变更等信号 |
| `get_evidence` | 按公告号等引用展开证据与摘录 |
| `search_patent_topic` | 按公司检索技术主题，支持原词、同义词和关联词，覆盖授权及已收录的公开申请 |
| `get_usage` | 查看额度、已用量及重置时间 |

`trustats_patent_access` 由 DSH 插件提供，用于本地连接校验。已收录的公开申请随 `search_patent_topic` 返回，覆盖范围以查询结果为准。

### 双口径检索提示词

插件不新增工具或 skill 节点，只通过 `systemPrompt` 约定两层数据：

1. **授权公告**：`company_research_brief`、`compare_company_research`、`analyze_technology_acquisition` 的规模和明细只统计已授权发明；`application_count` 不是公司全部专利。
2. **已公开发明申请**：当问题涉及技术主题或在审/已申请专利时，模型会再调用一次 `search_patent_topic`，读取 `kind=grant` 与 `kind=application`，并在输出中分列。

检索成本约定：

- 大公司或宽泛主题优先 `search_patent_topic` 的 `include_fulltext=false`，只查标题和摘要；用户明确要求全文时才用全文。
- `search_patents` 做大范围计数时同样用 `include_fulltext=false`。
- 主题检索超时，模型用标题/摘要口径重试一次，保留 A 类公开申请覆盖，并说明范围收窄。
- 用户可见输出不打印内部工具名、参数名、JSON 字段或状态位；统一翻译成“本次按标题和摘要检索”“公开申请覆盖至……”“法律事件信号”等自然语言。

输出会写明 `publication_as_of` 与 `supplement_covered`：申请数据只覆盖已收录的公开批次；`supplement_covered=false` 表示该公司没有匹配到申请样本，**不等于没有在审申请**。申请公布也只证明曾公开，当前审查、撤回或授权状态仍需按申请号另查。

主体范围是“上市公司 + 控股主体”的名称观测。兄弟公司、研究院和未并表集团主体不在内；需要集团口径时，输出会单列并说明未纳入。

## 配置

`cordis.patch.yml` 默认指向生产：

```yaml
baseUrl: https://trustats.cn/dsh
url:     https://trustats.cn/mcp
```

本地联调可用环境变量覆盖（重启 DSH 生效）：

```powershell
$env:TRUSTATS_DSH_BASE_URL = 'http://127.0.0.1:8123'
$env:TRUSTATS_DSH_MCP_URL  = 'http://127.0.0.1:8123/mcp'
```

MCP 行还发送 `X-Trustats-Client: dsh`，服务端可据此区分产品线。

## 本地联调

仓库自带一个只用于开发的 mock，实现与线上一致的接口契约：

```powershell
node dev/mock-server.mjs
# [mock] DSH API + MCP on http://127.0.0.1:8123
```

把上面的环境变量指向它，重启 DSH，然后在设置页点「登录并试用 20 次」：

- mock 的设备码在第 2 次轮询时自动确认（真实服务由手机确认）；
- 订单在第 2 次轮询时自动变为已支付（真实服务为微信扫码）；
- 支付后 Key 会轮换，MCP 工具随即可用。

mock 的 MCP 只提供 `search_patents` 与 `get_usage` 两个假工具，用于验证连接与鉴权，不代表真实检索结果。

## 测试

```powershell
node --check index.js
node --check client.js
node tests/api.test.mjs
node tests/host.test.mjs
node tests/client.test.mjs
node tests/client-render.test.mjs
node tests/access.test.mjs
node tests/prompt.test.mjs
node tests/trigger.test.mjs
```

覆盖：设备码轮询、Key 写入/轮换、下单/支付轮询、退出登录、手动 Key 校验、跨站 POST 拒绝、Settings 三种视图渲染、触发词判定（研究提问触发；插件开发、发布、门禁排查不触发）。

`node --test tests/` 在本机沙箱下会因 test runner 子进程管道受限报 `spawn EPERM`，用上面的逐文件方式运行即可。

## 结构

| 文件 | 作用 |
|---|---|
| `index.js` | Host 插件：`/trustats-patent/api/*` 本地路由、会话与 Key 管理，以及双口径检索提示词 |
| `client.js` | Client 插件：`settings.section` 页面 |
| `lib/api.js` | 服务端 API 客户端（可单测） |
| `lib/credentials.js` | 凭据 ref `TRUSTATS_DSH_KEY` 与 session 记录 |
| `lib/http.js` | 本机路由的 JSON/来源校验/二维码 data URL |
| `cordis.patch.yml` | 插入 Host 行 + MCP 行 |
| `dev/mock-server.mjs` | 开发用 API + MCP mock |
| `tests/` | Node 内置测试 |

## 安全边界

- API Key 只存在 DSH 凭据库（`.credentials.yaml`，仅本 OS 用户可读）；同 UID 的 Agent 进程理论上可读，因此不要把 Key 当作对抗本机 Agent 的边界。
- 本机路由不返回 Key，只返回状态；POST 拒绝跨站来源。
- Host 和 MCP 桥通过 DSH 的 `credentials` 服务保存并读取 Key。默认 Web profile 提供该服务。
- 不要在插件代码或前端里内置任何共享密钥。

## 服务端依赖

服务端由 trustats.cn 提供，公网路径：

- `/dsh/device` 设备确认页；
- `/dsh/api/*` 设备码、订单、Key、用量；
- `/mcp` 是统一 MCP 入口，可使用 DSH Key 或官网 Key。

本插件默认指向 `https://trustats.cn/dsh`，本仓库只包含 DSH 客户端插件，不含服务端代码。

## 许可

代码以 MIT 许可发布，见 [LICENSE](LICENSE)。本仓库不包含专利数据：检索结果由 [trustats.cn](https://trustats.cn) 在线返回，使用受其服务条款约束。

「TruStats」「全量专利情报 / Comprehensive Patent Intelligence」是 TruStats 的品牌名称与图标。MIT 只授予代码权利，不授予商标使用权；fork 或再分发请使用不同的名称与图标。
