# 模块 00 · 测试矩阵

2026-11-28 实测工作树。外部浏览器服务使用明确标记且与生产隔离的测试数据。构建和浏览器运行在无环境文件的临时副本。 [架构和版本](ARCHITECTURE.md)

| 检查 | 实际结果 | 覆盖 |
| --- | --- | --- |
| `npm run ci` | 通过 | 旧地图协议检查，TypeScript，ESLint 0 error/4 warnings，30 个测试文件共 323 passed、0 failed、0 skipped |
| `npm run build` | 通过 | Next 16.2.9 Webpack，编译 11.6 s，TypeScript 5.1 s；构建使用 WASM SWC 回退 |
| `npm run migration:check` | 失败 | 静态后台检查第 120 行仍要求旧激活码 reveal 处理器，当前路由转出退役处理，详见 R12 |
| `npm run test:e2e` | 通过 | 兼容重定向、匿名权限、单独模考分数和标注、跨设备草稿、General Training 和错误状态、指定学习任务、两次批改及草稿清理、分析标签和隐私操作 |
| `npm run test:e2e:notebook` | 通过 | 筛选、归档、返回原报告、历史回填、生成练习/复习、API 错误与重试、重复请求去重、桌面及 390px 手机 |
| `tests/e2e/public-site.mjs` | 通过 | 官网及六个专题，HTTP、抓取、无 JS、键盘跳转、响应式、SEO、主题、动效及会员登录跳转 |
| `tests/audit/browser-baseline.mjs` | 通过 | 15 固定图表样本、30 张图、逐字节对比一致。12 路由 × 3 次冷上下文，5 次客户端切页、草稿弹窗 Esc 和焦点、编辑、冻结恢复、计时与回环同步 |
| 生产数据库目录 | 只读核实 | 表、字段、约束、外键、索引、触发器、角色权限、RLS、RPC、Storage、版本和真题汇总 |
| `supabase test db --local` | 阻塞 | 连接 `127.0.0.1:54322` 被拒绝。隔离临时目录尝试 `supabase start`，Docker daemon 不可用。10 个事务 SQL 文件尚未执行 |
| `npm run test:license-e2e` | 未执行 | 历史激活流程与当前 410 契约冲突，脚本需要外部账户和写入，已通过现行会员测试及匿名浏览器覆盖 |
| 邮件、短信、模型、Stripe Sandbox | 未执行外部交易 | 源码与本地测试覆盖核心配置、签名、异常、幂等、试用权益、输出及权限。真实 AI/PDF 和支付沙箱场景需后续授权范围 |
| 性能 | 有本地基线 | 本地固定后端、中位数和分次原始数据，系统睡眠、真实数据时延及生产网络待测 |

现有 ESLint warnings 为真题分类的 `BATCH_TIMEOUT_MS`、任务 start 的 `z`、规划刷新 `JobStatus`、上传类型中的 `_index`。本机缺少 `@next/swc-darwin-arm64`，Next 降级到 WASM，构建依然通过。测试命令报告 Node 实验 loader 提示。 [问题清单](ISSUES.md) [性能基线](PERFORMANCE-BASELINE.md)

## 复跑浏览器基线

以仓库根目录为当前目录，创建干净临时目录。回环端口 47330 和 47331 可用时，复用工作区已安装依赖。需要浏览器时在临时目录运行 `npx playwright install chromium`。新测试仅供本地审计，独立于 CI 的现有单元测试。

```sh
repo_dir="$PWD"
audit_dir="$(mktemp -d)"
rsync -a app components emails lib public stores tests scripts supabase package.json package-lock.json next.config.mjs next-env.d.ts tsconfig.json proxy.ts "$audit_dir/"
ln -s "$repo_dir/node_modules" "$audit_dir/node_modules"
cd "$audit_dir"
NEXT_TELEMETRY_DISABLED=1 \
NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:47330 \
NEXT_PUBLIC_SUPABASE_ANON_KEY=local-fixture-anon \
SUPABASE_SERVICE_ROLE_KEY=local-fixture-service npm run build
AUDIT_PUBLIC_SMOKE=1 node tests/audit/browser-baseline.mjs "$audit_dir/result" "$repo_dir/docs/refactor-v8/evidence/task1"
```

浏览器脚本可省略第二个目录参数来做独立采样。输出含图片、浏览器结果 JSON 和本地日志。在同 Chromium、操作系统、系统字体和像素比例下比较快照。其他已有 E2E 可在同样隔离的副本分别运行。测试命令的外部服务边界见 [数据库基线](DATABASE-BASELINE.md) 和 [图表保护](TASK1-PROTECTION.md)。

## 2026-11-28 · 模块 01

| 检查 | 结果 |
| --- | --- |
| `npm run ci` | 工作树通过旧地图守卫、类型检查、ESLint 0 错误 4 条已有警告、323 项测试。纯 Git 基线的地图守卫仍有已知旧协议差异。 |
| `npm run build` | 回环测试配置下生产构建通过，保留原生 SWC 缺失时的 WASM 降级。 |
| `npm run test:e2e`、`npm run test:e2e:notebook` | 各自在独立临时副本通过，使用测试后端。 |
| 官网浏览器测试 | 首页及定价公开访问，退役资料重定向，抓取、无 JS、响应式和键盘通过。 |
| Chrome、Playwright WebKit | 组件交互、65 秒模拟闲置、401、15 秒超时及第一次重试、768px 与 390px 触屏视口检查通过。 |
| Safari 26.5.2 | 实机本地预览输入、菜单、弹窗、抽屉、Esc、焦点回退及标签页返回后的首次点击通过。 |
| Task 1 | 34 个源文件指纹一致，30 张输出逐字节一致。Chromium 冻结 4 秒后保留写作内容、计时和同步。 |

沿用模块 00 的回环运行命令，设置 `MODULE01_BROWSER=1 AUDIT_PUBLIC_SMOKE=1` 同时运行完整浏览器验收。可用 `MODULE01_ONLY=1` 单独验证模块 01，浏览器依赖为 Chrome 和对应 Playwright 的 WebKit。 [模块证据](MODULE-01.md) [浏览器测试](../../tests/audit/module01-browser.mjs)

## 2026-11-28 · 模块 02

| 检查 | 结果 |
| --- | --- |
| `npm run ci` | 工作区类型、旧地图守卫与 329 项测试通过，ESLint 0 错误及 3 条既有警告。 |
| `npm run build` | 移除环境文件的回环测试副本完成生产构建。 |
| `supabase/tests/ai_gateway_ledger.sql` | 在隔离 PGlite PostgreSQL 实例执行现有审计迁移、新网关迁移及事务断言通过。 |
| 模型管理浏览器 | Chromium 通过键盘草稿保存、发布、业务绑定、回滚、匿名及会员权限拒绝，390px 正文无横向溢出。 |
| 学习和错题 E2E | `npm run test:e2e` 与 `npm run test:e2e:notebook` 均在临时副本用回环数据通过，覆盖完整机考、历史、草稿及错题生成、评分、失败和重试。 |
| Task 1 浏览器 | 15 案例入参生成 30 张截图，逐字节与原基线一致。标签页冻结恢复保持作文、计时和保存。 |
| 真实供应商 | 使用回环无收费模型夹具验证协议、校验、取消、重试及用量。外部账单与完整 Supabase 栈待隔离联调。 |

[模块 02 验收与复跑步骤](MODULE-02.md) [机器证据](evidence/module02-verification.json)

## 2026-11-28 · 模块 03

| 检查 | 证据 |
| --- | --- |
| PostgreSQL 17.12 | 实际应用 Stripe、AI 与额度迁移。通过三窗口端点、¥0.74 临界放行、实际 ¥0.84 结算、硬周期、幂等、待核对预留跨窗、模型价格、退款、旧版本和邀请营销预算。真实双连接验证单用户唯一放行。 |
| CI 和独立提交 | 工作区 330 项通过，ESLint 0 错误及 3 条已有警告。纯提交版本类型检查、网关、计费和 IELTS 相关 91 项通过。 |
| 构建和工作区回归 | 隔离生产构建、学习、完整模考及错题 E2E。额度拒绝后保留编辑器与已同步草稿。Task 1 15 样本、30 张截图逐字节一致。 |
| 浏览器 | Chromium 桌面通过悬停、Esc 和键盘打开，390px 触屏模拟通过轻触。后台走完预览、草稿与发布并核对匿名及普通会员权限。官网浏览器冒烟通过。 |
| 外部验收 | 完整 Supabase 栈、Stripe Sandbox、真实供应商及物理触屏未执行。 |

[模块交付与复跑](MODULE-03.md) · [机器证据](evidence/module03-verification.json)

## 2026-11-28 · 模块 04

| 检查 | 结果 |
| --- | --- |
| 工作区 CI | 类型、旧地图守卫和 337 项测试通过。ESLint 0 错误及 3 条既有警告。 |
| 独立提交候选 | 类型检查和 21 项题库、草稿及 AI 网关用例通过。 |
| PostgreSQL 17.12 | 应用录入迁移及 6 项依赖迁移。验证上传归属、来源授权、分批审批、跨批复现、回滚恢复、复合筛选、355 条以上随机分页及双连接审批。 |
| Chromium | 390px 练习配置、模考、私有文字和 TXT 上传、图片识别结果夹具、真题筛选、管理员预览审批和回滚恢复。 |
| 构建和旧业务 | 回环的生产构建、公开站点、学习、错题两套 E2E。额度拒绝后仍保留写作内容及草稿。 |
| Task 1 | 32 个源/共享文件与开工指纹一致，两处练习适配接入。15 个样本的 30 张截图逐字节一致，冻结后计时及草稿恢复。 |

沿用上文回环构建。用 `MODULE04_ONLY=1 node tests/audit/browser-baseline.mjs "$audit_dir/module04"` 单独回放浏览器，或设置 `MODULE04_BROWSER=1 AUDIT_PUBLIC_SMOKE=1` 连同基线运行。数据库命令为 `node tests/audit/module04-postgres.mjs <embedded-postgres 安装目录>`。浏览器使用本地 Supabase HTTP 夹具，OCR 图片采用固定识别结果。 [机器证据](evidence/module04-verification.json)

## 2026-11-28 · 模块 05

验证记录见 [模块 05 证据](evidence/module05-verification.json)。工作区用 `npm run ci`。本地 PostgreSQL 测试用 `node tests/audit/module05-postgres.mjs <embedded-postgres 所在目录>`。浏览器沿用模块 00 的隔离构建，设置 `MODULE05_BROWSER=1` 比对 30 张受保护截图并运行桌面与移动报告检查。只跑报告可使用 `MODULE05_ONLY=1`。

## 2026-11-28 · 模块 06

| 检查 | 结果 |
| --- | --- |
| 工作区 CI | 旧地图守卫、类型检查、347 项测试通过。ESLint 0 错误，3 条既有警告。 |
| 独立提交候选 | 类型检查和 17 项模块 04–06 的题库、评估及技能用例通过。 |
| PostgreSQL 17.12 | 真实迁移及事务断言通过。同一用户两个服务连接并发提交只保留首答，结算只入账一次。 |
| 浏览器 | 390px 学生端、键盘展开、提示、锁定恢复、同图 Overview 三阶及匿名拦截。后台批量建立待审特征、审批与发布参数通过。回环模型返回结构化反馈。 |
| 回归 | 隔离构建、旧学习与错题 E2E、公开页面、报告历史和打印视图通过。15 个 Task 1 样本 30 张截图逐字节一致，冻结恢复保留草稿和计时。 |

仓库根目录运行 `npm run ci`。本地数据库用 `node tests/audit/module06-postgres.mjs <embedded-postgres 安装目录>`。沿用回环浏览器隔离构建，设置 `MODULE06_BROWSER=1 MODULE05_BROWSER=1 AUDIT_PUBLIC_SMOKE=1`。只跑模块 06 可设 `MODULE06_ONLY=1`，同时加 `MODULE06_AI=1` 用开发服务器测试回环模型。 [机器证据](evidence/module06-verification.json)

## 2026-11-28 · 模块 07

| 检查 | 本地结果 |
| --- | --- |
| `npm run ci` | 旧地图守卫、TypeScript、ESLint 和 357 项单元测试通过，ESLint 有 3 条既有警告。 |
| `npm run build` | 工作区及独立暂存源码均可用回环配置构建，缺失本机 SWC 原生二进制时采用 WASM。 |
| PostgreSQL 17.12 | 从所需基础迁移启动，核对旧评分/技能、新事务、事件去重、权限、审批过滤和两个连接的并发争用。 |
| Chromium | 1440px 和 390px 月历、键盘设置及焦点、跨月、重试回退、专项完成、草稿续写、14 天默认范围及真数据变化。 |
| 既有回归 | 学习流程、原错题本、公开页面通过。15 个 Task 1 样本的桌面与移动版本合计 30 张截图与原基线逐字节一致。 |
| 时间顺序回放 | 固定种子合成验证通过，真实匿名历史与可比对照仍待验收。 |

数据库复现用 `node tests/audit/module07-postgres.mjs <embedded-postgres 所在目录>`。浏览器沿用回环构建，设置 `MODULE07_ONLY=1` 单独验证新版入口，或设置 `MODULE07_BROWSER=1 AUDIT_PUBLIC_SMOKE=1` 运行完整回归。用 `node --experimental-strip-types --loader ./tests/alias-loader.mjs tests/audit/module07-replay.ts <匿名回放数据.json>` 评估按发生时点可得的评分版本和技能快照。概率及学习结果仅纳入确实有对应后续观察的样本。 [机器证据](evidence/module07-verification.json)

## 2026-11-29 · 模块 08

| 验收 | 结果 |
| --- | --- |
| 代码与构建 | 工作区 CI、干净提交候选的类型检查和单元测试、无环境文件的隔离生产构建通过。工作区 lint 有 3 条开工前警告。 |
| PostgreSQL 17.12 | 模块 02、03、08 SQL 脚本通过。覆盖订单绑定价格、有效期与续购、凭证权限、流水校验、重复交易、净额利润、审计、邀请预算、双向奖励、退款和凭证清理。两独立连接并发处理两种成功事件只发一个周期。 |
| Stripe | 测试账户实际创建 CNY 一次性 Checkout 和独立 GBP 5 Checkout。回环签名验证覆盖错误签名和账户、不符归属与金额、异步待付款与成功、退款金额、争议暂停和恢复。钱包当前未启用。托管沙盒的 hCaptcha 资源中断，卡表单在浏览器中未出现，实际付款完成待验收。 |
| 浏览器 | 320、390、1440 邀请页无溢出。实际回环页面模拟账号购入、上传凭证、管理员独立提交流水、订单和用量变化、本人历史、复制及注册链接预填。采购和后台流程无页面异常。官网 E2E、学习和错题 E2E 通过。 |
| Task 1 | 15 个受保护源码文件与开工工作树指纹一致。30 张桌面和移动截图与基线逐字节相同。普通回环性能采样记录了已有的资源 404 和生产 CSP 对回环 Supabase 浏览器请求的限制。 |

从仓库根目录运行 node tests/audit/module08-postgres.mjs，提供已隔离安装 embedded-postgres 的目录。浏览器沿用回环构建，用 MODULE08_ONLY=1 运行 tests/audit/browser-baseline.mjs。真实 Stripe 测试 Checkout 脚本位于 tests/audit/module08-stripe-sandbox.ts，拒绝使用正式凭据。 [机器证据](evidence/module08-verification.json)

## 2026-11-29 · 模块 09

| 检查 | 本地结果 |
| --- | --- |
| CI、构建 | 工作树 363 项测试通过。地图守卫和类型检查通过，ESLint 0 错误、3 条既有警告。带回环变量的生产构建通过。独立 Git 候选类型检查、生产构建及 87 项相关测试通过。 |
| PostgreSQL 17.12 | 应用旧反馈、审计及新增迁移。通过公告登录时间、目标范围、修订、到期、权限、跨会话并发、原工单兼容、线程幂等和读写授权。 |
| Chromium 回环 | SSR 与键盘演示、认证表单、邀请码填充、公告预览发布及会员拒绝、两浏览器派送去重、双方工单回复。两个浏览器导出均为 1080×1440 PNG，软件解码为官网地址。 |
| 公开页回归 | 桌面、小屏、无 JavaScript、键盘、公开索引、条款及隐私、深色主题和退役资料重定向通过。 |
| Task 1 与恢复 | 25 个图表和生成核心文件与开工快照一致。15 样本的 30 张截图逐字节一致，标签冻结后保留作文、计时和同步。全页采样记录原有回环 CSP 连接限制和一次资源 404。 |
| 待验证 | 托管 Auth 和数据库、实机扫码及系统分享、完整 Claude 参照、管理员全区及真实邮箱验收。 |

[模块交付](MODULE-09.md) [机器证据](evidence/module09-verification.json)

## 2026-11-29 · 模块 10

| 检查 | 实际观察 |
| --- | --- |
| 工作树质量 | 365 项单元测试、TypeScript、构建、静态迁移检查通过。此前中文目录下的地图守卫结果因路径未解码无效。修复后真实扫描失败，含一处运行时 schema 和五处旧协议拒绝测试。升级 lint 后 0 错误、20 条警告。 |
| PostgreSQL | 八组模块脚本通过。16 连接额度压力、两连接入账或公告竞争、历史兼容与 RLS、旧任务查询函数服务角色授权。复验按完整文件名运行 71 个工作区迁移，从隔离冷备恢复，随后 18 组 SQL 测试通过。 |
| 浏览器 | 七段回环旅程、两套既有学习 E2E、公开页通过。Playwright Chrome 和 WebKit，Safari 26.5.2 实机验证公开演示及登录。Chrome 158 实际断网并冻结 5 分钟，倒计时赶上实时时间，作文保留且重连保存。 |
| Task 1 和 PDF | 15 样本的 30 张截图逐字节一致，真实导出 PDF 为三页 A4，Poppler 渲染核对了图表、中文评语及分页。 |
| 依赖和运行时 | `npm audit --omit=dev` 零个已知公告。静态浏览器产物没有命中服务端密钥配置名称。Stripe 测试账户实际创建两个 Checkout，单独 API 验证测试卡扣款、部分和全额退款、拒付。托管卡表单仍待验。 |
| 部署候选 | 独立 Git 候选 316 项单元测试、类型检查、构建和静态迁移检查通过。完整 CI 的旧地图守卫失败，仍需解决已登记的历史地图守卫差异、两组重复迁移版本、隔离恢复、真实付款、版本化预算和人工验收。 |

[全量验收与回滚步骤](MODULE-10.md) [机器证据](evidence/module10-verification.json) [迁移和恢复](evidence/module10-migration-replay.json)

## 模块 10B 复跑边界

| 检查 | 证据 |
| --- | --- |
| Git 候选 | 干净工作树从锁文件 npm ci，CI 347 项单测、类型检查、ESLint 0 错误/21 条警告，构建通过。随后对发布 SHA 重新验证。 |
| 历史功能 E2E | Chrome 的学习与错题完整回环脚本通过，含模考、历史、多设备草稿、复习失败重试、归属与删除、分析轴布局。公开站点回归通过。 |
| 分段浏览器 | 模块 04—08 通过。01 与 09 首轮因旧定位器失败，已对照真实可见控件更新，复跑结果随候选验证。 |
| 回放及 RPC | 本地 PostgreSQL 17.12 空库、合成备份升级及 18 组 SQL，通过角色、RLS、旧记录、账本和新业务。另在新建 Supabase 托管隔离库实际应用并通过 18 组事务测试。 |
| 图表与 PDF | 15 输入、30 图，24 一致、6 地图像素差异。图表及报告 A4 三页渲染与中文可读，最后一页仅范文。旧商用权益及全部子类仍待托管。 |
| 真实沙箱 | 实际 CNY Checkout 创建、未支付不履约、重复会话通过。卡表单 hCaptcha 阻塞，钱包不可用，完整真实履约待验。 |
| 视觉与性能 | 80 张 Chrome 页面图与 2 段桌面/移动视口录屏，路由对应浏览器结果。原生 Safari 被本机自动化授权挡住。 |
