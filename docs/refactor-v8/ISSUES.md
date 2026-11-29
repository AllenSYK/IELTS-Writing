# 模块 00 · 问题和后续核对

## 已核实问题

| 编号 | 证据和影响 | 后续验收 |
| --- | --- | --- |
| R01 · 高 · 任务查询 RPC 权限 | 生产目录中 `get_active_generation_job` 有匿名和登录角色的有效执行权，为安全定义者函数。仓库函数按传入用户查找任务且会调用超时任务整理，函数主体缺少归属核验。正常 Next.js 调用使用服务角色。此项为元数据和源码确认。 [数据库基线](DATABASE-BASELINE.md) [迁移定义](../../supabase/migrations/20260705120000_generation_job_reliability.sql) | 在获准的数据库模块限定执行角色，覆盖匿名、他人、本人、服务角色的权限断言，并复验生成过程。 |
| R02 · 高 · 迁移登记偏差 | 工作树两个迁移版本重复，生产与仓库版本集合有 37/9 条差。只看版本不能判断等效 SQL，空库复现暂未证明。 [差集](evidence/database.json) | 对比等效数据库对象，建立可重放的迁移顺序和生产对账证据。 |
| R03 · 高 · PDF 保护项待找回 | 总控列有 PDF 导出。现工作树与 Git 树未定位入口、导出实现及会员测试，真实生产能力尚待核对。 [业务基线](BASELINE.md) | 在修改报告及会员前核对历史发布来源、原入口、付费权益和样本。 |
| R04 · 中 · 题库准确性 | 3 条隐藏的 Academic Task 1 缺图，91 条 Task 2 日期为 1 月 1 日，支持按日期筛选但未有逐条来源精度证据。 [只读基线](DATABASE-BASELINE.md) | 外部题库导入时审查来源、日期精度和图表协议。 |
| R05 · 中 · 分页截断和筛选重复 | `/api/past-papers` 在普通查询与随机 ID 查询重复写 13 项谓词。随机总数可超过 300 项候选窗口，导入扩大后可产生空尾页。`/years` 仅按 published 取年份，与列表的 visible 条件不一致。 [列表](../../app/api/past-papers/route.ts) [年份接口](../../app/api/past-papers/years/route.ts) | 用同一谓词来源和可重放分页测试覆盖随机/普通路径、隐藏题和 300 条以上题库。 |
| R06 · 中 · Task 1 fallback 漂移 | `line_graph` 旧渲染键仍映射到折线，但 `getFallbackQuestionsByType` 使用 `line_chart` 搜索现以 `line_graph` 存储的样本。带原始键的合成规划快照在正常写作入口也未成功渲染，当前 UI 发出 `line_chart`。双饼图配置的 fallback 指向柱图加饼图样本。 [fallback](../../lib/task1-fallback-questions.ts) [出题](../../lib/writing-prompt-generation.ts) [渲染键](../../lib/task1-chart-schema.ts) | 锁定当前画图，核对允许的历史键及所有受选子类的 API 端到端降级。 |
| R07 · 中 · 全局样式和写作状态耦合 | `globals.css` 混合图表、应用壳、编辑器、主题及状态覆盖。工作台同一页面同时处理指定题、上传、快照恢复、双任务计时、草稿冲突及批改持久化。同条件选择器重复的 31 组包含 `.app-content`、`.editor-textarea`、`.exam-timer`，需看级联和来源。当前 CSS 11,580 行与编辑器 1,871 行是定位线索。 [样式](../../app/globals.css) [工作台](../../app/write/%5Bmode%5D/page.tsx) | 按状态与调用边界拆分。始终核对旧草稿、部分批改、字数、计时、离线重试与图表水平滚动。 |
| R08 · 中 · 请求层和会员快照重叠 | 页面 Proxy、SSR 布局、客户端 Provider 及多个 API 读取身份或权益。SWR、路由缓存、预取与会员快照使用不同生命周期。埋点复现多个页面启动时的 API 和权限检查。 [架构](ARCHITECTURE.md) [测量](PERFORMANCE-BASELINE.md) | 先锁定刷新、退会、账号切换和 401/403 行为，再消除重复读取。 |
| R09 · 中 · 旧激活测试入口失效 | `test:license-e2e` 仍期望登录跳转 `/activate` 后能成功激活。当前路由解析收敛至付费入口或会员中心，旧激活 API 返回 410 并有专项断言。旧脚本还需要真实身份和外部数据库写入配置。 [旧脚本](../../scripts/verify-license-activation.mjs) [退役断言](../../tests/member-center.test.ts) | 用隔离的真实会员链路覆盖旧路由兼容、Stripe Sandbox 权益变化和登录回跳，再决定旧入口维护方式。 |
| R10 · 低 · 已有构建与 lint 告警 | 现有四条未使用值 ESLint 警告。Mac ARM64 没有安装 native SWC，Webpack 用 WASM 构建通过。Node 测试输出标记实验 loader。 [测试矩阵](TEST-MATRIX.md) | 后续模块在相应代码范围内处理，确认生产构建使用一致的锁文件。 |
| R11 · 中 · 环境验证未统一 | 源码还读取 `ADMIN_SESSION_SECRET`、`NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`、`AI_TIMEOUT_MS`，样本未逐项列出。生产部署可定位，部署元数据没有 Git 归属。 [环境样本](../../.env.example) [架构](ARCHITECTURE.md) | 记录必填、回退和分环境开关，并将实际发布与提交、迁移验证绑定。 |

## 重叠与清理证据

| 候选 | 引用与验证依据 | 处理条件 |
| --- | --- | --- |
| `components/auth/AuthGuard.tsx` | 在页面、组件、服务、测试、脚本搜索 `AuthGuard` 命中仅有定义，工作区进入应用由 Proxy 和 Provider 控制。 | 后续清理前复核导出、动态导入、路径别名、构建清单与外部调用者，再决定去留。 |
| `lib/ai.ts` 中的聚合导出 | `application-behavior`、`ielts-domain` 仍直接导入它。主生产调用路径按 provider、评分、OCR 和出题拆分。 | 需要先明确测试与兼容出口的迁移策略。 |
| 旧许可证、绑定及页面 | 旧激活接口有 410 合同测试。后台退役写入口封装在 `lib/admin/retired-activation.ts`。迁移、历史数据、现行权限兼容仍依赖许可证表。 | 核对外部消费者和保留策略后才可研究移除兼容入口。数据库历史保留。 |
| 地图旧组件与样式 | `Task1MapVisual` 直接导入 `Map1968`、`MapNowFuture` 用于无 panels 的 fallback。`.task1-map-legacy-notice` 只在样式中找到明确匹配，图表全局规则仍属保护区域。 | 先用旧报告、老草稿和动态 `map-v2` 样本验证。图表锁定变更需先获批。 |
| 学习计划入口重叠 | `generate`、`generation-jobs`、`regenerate-week`、`update-settings` 和 `settings` 同时存在。新旧作业结构、响应码、按周重排及偏好写入语义各异。 `analysis-refresh` 另有真实调用。 | 查证旧客户端和作业恢复语义。重复名与相似 SQL 只能作为审查线索。 |
| 出题链路重叠 | `writing-question-generation` 有客户端在途去重、短历史与重试，`writing-prompt-generation` 做 schema 修复重试；`ai-writing-question-bank` 管档案及领用；现行规划模块 `study-plan/question-allocation` 调度来源。 | 先收集分场景模型调用次数、重试原因、库存领用状态和题型命中率，再合并重试职责。 |
| 旧候选分配及分析代码 | TypeScript 目录解析中 `question-selection.ts` 无导入者，`study-plan-live-analysis.ts` 仅被 `verified-fixes.test.ts` 引用。在线链路经过 `study-plan/materialize.ts`、`question-allocation.ts`、`study-plan-diagnosis.ts` 与刷新作业。 | 先核对动态边界、快照语义和自评分测试。确认生产分支或其他入口是否仍使用后再处理。 |
| API 错误和请求包装 | `lib/api/client.ts`、SWR fetcher、后台 `fetch-json`、真题和写作中的直接 fetch 在超时、401/403、取消、错误反馈等语义上不同。 | 按错因和身份变化建回归，再收敛包装。 |
| 局部样式覆盖与弹窗 | `CenteredDialog` 已统一部分场景，仍有专用审核、移动抽屉和页面状态样式。全局和 audit CSS 在页面容器重叠。 | 检查媒体条件、特异性、主题及原生/fallback 交互再精简。 |

本模块只登记候选，所有兼容入口和实现均保留。生产问题的复核用最小权限与只读目录证据。 [依赖关系](MODULE-DEPENDENCIES.md)

### R12 · 静态后台迁移检查过时

`npm run migration:check` 退出码为 1。第 120 行要求授权码 reveal 路由内联 `export async function POST`，当前路由转出明确退役处理。该命令只检查源码合同，现有 323 项测试包含退役契约并通过。后续更新静态验证的权益对象及授权测试，保留真实数据库验证。 [静态检查](../../scripts/check-admin-schema-migration.mjs#L120) [退役实现](../../lib/admin/retired-activation.ts)

## 模块 10B 更新

- R01 生产仍授予 anon 与 authenticated 执行权；仅在隔离环境落地最小权限。R02 的 72 项迁移文件和生产 32 条登记已按完整文件名记录。两组重复版本和旧地图脚本继续通过安全执行计划处理。 [权限、旧权益和对账](RELEASE-BLOCKERS.md)
- R06 折线旧别名在候选请求适配中归一。双饼图绕过原错误降级，精确请求没有可信双饼图时明确提示重试。原受保护生成与渲染不随该修复改变。 [需求验证](V8-REQUIREMENT-TRACEABILITY.md)
- R03 新报告从 Git 候选实际导出 3 页 A4，中文和图可读，最后一页仅为范文段。旧生产 PDF 入门条件仍缺权利和历史证据。
- R13 闭合的原生弹窗曾拦截草稿入口，错题练习视口外按钮与趋势轴重叠已按原有组件、布局和 E2E 回归最小修复。
