# 雅思写作系统用户测试修复报告

复核日期为 2026 年 11 月 26 日。以用户提供的两轮测试反馈和当前工作区为起点。公网只读检查显示首页和隐私政策返回 HTTP 200，旧入口 `/mock` 与 `/questions` 均返回 HTTP 404。保留了工作区已有改动，未部署或修改生产数据库。[线上站点](https://www.ieltswriting.online/)

## 阶段一 · 核心功能

| 问题 | 根因与处理 | 主要文件 |
| --- | --- | --- |
| 1. 模考报告串篇 | 评分面板持有独立任务状态，作文面板未接收切换；缺少子报告时还会读取综合报告。存储解析曾丢弃无评分的子作文以及总分为空的部分成功记录。统一任务状态，按所选任务展示原文、四项评分、批注、采纳记录和改写。完整模考仍显示加权总分。历史记录缺少独立数据时提示，并保留可用原文。 | `app/result/page.tsx`、`components/evaluation/ScoreSummary.tsx`、`lib/writing-records.ts`、`lib/writing-record-types.ts`、`app/api/ai/essay-derivative/route.ts` |
| 2. 科威特 General Task 1 | General 书信通过了发布校验，进入编辑器时却仍执行 Academic 图表转换。转换失败后编辑器马上跳页。书信现在保留原题 ID、题干和 General 评分题型，编辑器就地展示失败原因及重试操作。线上只读查询确认有一道符合描述且已发布的 General 题。浏览器验证使用相同题型的隔离样本。 | `lib/past-paper-practice.ts`、`app/write/[mode]/page.tsx` |
| 3. 草稿满额与保存 | 原容量为每类单项 5 份、模考 3 份。打开编辑器会先建空云端记录，旧保存与删除分成多次请求，提交后的直接删除还吞掉数据库失败。新限额为 Task 1 和 Task 2 各 20 份、完整模考 10 份。输入先写设备快照，有正文才同步。云端按同一草稿 ID 写入，使用云端版本和行锁检查并发编辑。草稿管理提供 80% 容量提示、批量选择和事务删除，继续沿用每日 8 次云端删除额度。报告入库后事务内清理正文匹配的草稿，模考少一项评分时保留草稿。 | `lib/writing-drafts.ts`、`app/write/[mode]/page.tsx`、`components/practice/DraftManager.tsx`、`app/api/user/writing-drafts`、`app/api/user/writing-records/route.ts` |
| 4. 设置与隐私 | 路由守卫和页面本身都把设置导向账单页。原隐私 API 还要求付费权益，注册协议和跨境授权分开存储。设置现在面向所有已登录用户，按账户查询授权、日期和版本，支持撤回或重新授权。删除需打开确认对话框并输入完整确认文字，API 从会话提取用户 ID。已撤回授权的账号无法继续提交相关学习内容。删除涵盖作文、报告、草稿、上传图片、错题和学习规划，并清理本设备的学习缓存。 | `app/settings/page.tsx`、`lib/auth/route-access.ts`、`app/api/user/privacy-consents/route.ts`、`app/api/user/learning-data/route.ts`、`lib/privacy-consents-server.ts`、`lib/user-storage.ts`、`lib/legal-content.ts` |

阶段验收包括 59 项定向应用测试，以及最终追加的数据库配额、越权隔离、幂等批删、提交清理、授权撤回和数据删除测试。

## 阶段二 · 评分、统计与会员

| 问题 | 根因与处理 | 主要文件 |
| --- | --- | --- |
| 5. AI 评分趋同 | 浏览器曾按作文前 100 个字符识别请求，服务端短哈希缓存还会复用旧请求编号，可能串用或覆盖结果。审查未发现固定 8 分回退。缓存改按作文全文、完整题目、题型、模型、端点和用户生成 SHA-256 键，命中缓存时仍使用本次请求编号。评分示例去掉固定数字，四项有效分数由服务端按规则合成，解析缺失时走有界重试。Academic Task 1 的可用结构化图表、流程和地图数据会进入评分上下文。 | `lib/ielts-evaluation.ts`、`lib/writing-evaluation.ts`、`lib/ielts-questions.ts`、`app/write/[mode]/page.tsx` |
| 6. 统计口径 | 趋势图固定写七次，实际只画所选时间段内有总分的记录。题目来源应从已分配的题目编号计算，复习任务和未分配题目不能算作已出题。学习分析按作文计错误模式出现次数，错题本按收录且活跃的模式计条数。趋势现在显示实际有效点数，来源按实际分配统计并显示待分配项；错误提取与分析共用规则，保留并说明两个指标各自的统计范围。 | `app/analytics/page.tsx`、`app/api/user/writing-records/analytics/route.ts`、`lib/learning-analytics.ts`、`lib/error-extraction.ts`、`components/study-plan/StudyPlanDialogs.tsx` |
| 7. 错题重复 | 单篇收录和批量补录分别执行查重、写入、计数，提交中断或并发会留下重复或不完整计数。旧自动收录内部请求也未带会话。两入口改用同一数据库事务，按用户、模式和作文去重，并在成功后标记处理完成。历史完全相同的明细只展示一份，原行和有不同例句或解释的条目保留。 | `lib/error-notebook-persistence.ts`、`app/api/study-plan/errors/extract/route.ts`、`app/api/study-plan/errors/backfill`、`app/api/study-plan/errors/[id]/occurrences/route.ts` |
| 8. 自评和会员来源 | 部分规划分析仍优先使用用户填入的参考分，完成任务时也会反向覆盖用户自评。现在实际平均分来自批改，自评独立显示。Stripe 账单对应实际收款，赠送、人工开通和历史权益来自权益记录。新增明确的管理员赋予类型，会员账单面板显示权益来源；旧记录无分类证据时保留原有分类。 | `lib/study-plan-live-analysis.ts`、`app/api/study-plan/tasks/[id]/route.ts`、`lib/billing/membership.ts`、`lib/billing/entitlements.ts`、`lib/web-license/access.ts`、`components/admin/AdminMembershipGrantDialog.tsx`、`components/billing/BillingRecords.tsx` |

阶段验收包括现有全套应用测试，以及 Task 1 Academic、Task 1 General、较弱 Task 2、较强 Task 2 四篇合成作文的真实模型调用。模型 `qwen3.8-max-0902` 分别给出总分 **9、9、4、8**。两篇 Task 2 的四项分数分别为 **4／4／4／3** 与 **8／8／8／8**。四份报告都成功解析，其中一条批注未能锚定原文。此次样本可证明分数有区分度，正式评分校准仍需要考官标注样本。原用户两轮测试的作文和模型原始响应未提供，历史全 8 分的具体来源未确证。

## 阶段三 · 学习规划、加载与兼容

| 问题 | 根因与处理 | 主要文件 |
| --- | --- | --- |
| 9. 过期考试日期 | 旧日期进入生成器后会只排一周并判为冲刺，页面仍按过期日期标记结束。独立日期计算支持过期或未设日期的四周滚动训练，未来日期对应实际剩余时段，单轮最多排 12 周。 | `lib/study-plan-window.ts`、`lib/study-plan-generation.ts`、`app/study-plan/page.tsx` |
| 10. 个性化与动态更新 | 新建与重规划的字段名曾不一致，规划中模考题组只持久化了一道题，薄弱项条件使用了与诊断输出不一致的键。恢复 Git 中已上线的自适应规划，保留快照、专项训练和未来七天滚动窗口。按训练时间、目标差距和近期表现分配任务，优先恢复已保存的题组。任务完成后后台更新诊断，保留用户的自评。生成时使用原子状态领取，在保存阶段检查任务状态。 | `app/api/study-plan/generation-jobs/route.ts`、`lib/study-plan-generation.ts`、`lib/study-plan/materialize.ts`、`lib/study-plan/rolling.ts`、`lib/study-plan-diagnosis.ts`、`lib/study-plan-writing.ts`、`app/api/study-plan/tasks/[id]/question/route.ts` |
| 11–12. 加载与数据库 | 编辑器恢复时重复请求指定题目，等待非关键的学习任务打点；结果页生成改写后还重复刷新详情。历史列表返回整份批改 JSON，含批注、范文和其他长文本。恢复时复用草稿题面，后台打点，直接使用改写响应；历史列表改为 SQL 摘要投影，补齐按用户和提交时间排序的索引和错误补录索引。自适应选题并行读取候选题与历史，优先复用已入库的 AI 题目。 | `app/write/[mode]/page.tsx`、`app/result/page.tsx`、`app/api/user/writing-records/list/route.ts`、`lib/study-plan/materialize.ts`、`supabase/migrations/20261126015240_stabilize_study_plan_generation_and_record_queries.sql` |
| 13. 旧入口 404 | 两个旧地址缺少兼容规则。Next 配置在页面渲染前返回 307，将 `/mock` 转到 `/write/mock`，将 `/questions` 转到 `/ielts/past-papers`，保留查询参数。 | `next.config.mjs` |

浏览器已核对两条重定向的 HTTP 状态与目的地址，以及自适应任务快照和不限时模式。隔离数据库已验证过期考试的起始阶段、成对模考题号写入和滚动更新租约。加载优化有请求数量和字段范围的代码证据，线上性能改善比例尚未采样。

## 阶段四 · UI 与资源

| 问题 | 根因与处理 | 主要文件 |
| --- | --- | --- |
| 14. 纵轴遮挡 | 绝对定位的纵轴覆盖全宽 SVG。用独立网格列承载轴与绘图区，刻度和绘图共用同一坐标换算。浏览器断言验证两者边界无重叠。 | `app/analytics/page.tsx`、`app/globals.css` |
| 15. 英文残留 | 历史摘要和学习计划直接显示模型的术语或历史缩写。界面转换词语搭配和评分维度名称，保留题干和用户作文原文。 | `app/history/page.tsx`、`lib/study-plan-types.ts`、`components/study-plan/StudyPlanDialogs.tsx` |
| 16. 草稿角标跳变 | 数量加载前不渲染角标，响应回来后改变布局。现在先为数量预留空间并显示加载状态，成功后显示云端及本机待同步草稿总数。 | `components/practice/DraftManager.tsx`、`lib/writing-drafts.ts` |
| 17. 学习资源 | 资源页已有官方目录链接，缺少能直接打开的范文和评分标准。增补经核对的 A／G 类考生作答、考官评语及四项评分分档标准。 | `app/resources/page.tsx` |

[学术类考生作答与考官评语](https://ielts.org/cdn/computer-delivered-sample-tests-academic-writing/ielts-academic-writing-example-responses-to-parts-1-and-2-with-band-scores-and-examiner-comments.pdf) · [培训类考生作答与考官评语](https://ielts.org/cdn/computer-delivered-sample-tests-general-training-writing/ielts-general-training-writing-example-responses-to-parts-1-and-2-with-band-scores-and-examiner-comments.pdf) · [IELTS 官方写作分档标准](https://ielts.org/cdn/Guides/ielts-writing-band-descriptors.pdf)

## 新增数据库迁移

| 迁移 | 内容 |
| --- | --- |
| `20261126013750_protect_learning_data_and_draft_sync.sql` | 草稿配额、同步及版本校验、批量删除、提交清理、撤回授权写入限制、隐私操作 RPC 和配套索引。 |
| `20261126014638_converge_error_notebook_writes.sql` | 正式补齐错误提取时间列，避免依赖手工部署脚本；事务收录、唯一索引、保留历史明细的去重标记。 |
| `20261126015000_classify_nonpayment_membership_grants.sql` | 记录赠送与人工开通类型，保留旧管理员 RPC 和历史数据，更新权益来源读取。 |
| `20261126015240_stabilize_study_plan_generation_and_record_queries.sql` | 限制规划保存所需的任务状态，对生成任务加行锁，增加历史摘要 RPC 和查询索引。 |

从 `codex/adaptive-study-planner-production` 原样恢复已上线的 `20261109201950_adaptive_study_planner.sql` 和相关验证脚本。

新增的隐私和管理员写入 RPC 只授权服务端角色；草稿 RPC 从数据库会话获得所有者。隔离测试验证匿名角色、其他账户以及已撤回授权的账号无法执行受限写入。

## 回归矩阵

| 检查 | 结果 |
| --- | --- |
| `npm test` | 312 项通过，0 项失败。 |
| `npm run test:e2e` | 7 项浏览器回归通过。测试使用本地 Next.js、测试账号和隔离 REST 服务。 |
| SQL 集成 | 4 份脚本通过，覆盖新增学习数据回归、自适应规划、会员权益与 AI 题库。 |
| `npm run lint` | 0 项错误，4 条已有的未用变量警告。 |
| `npm run typecheck` 与 `npm run build` | 本地类型检查与生产构建通过。 |
| 附加检查 | 旧地图格式静态检查通过，旧管理员迁移检查仍预期已退役的许可证路由以旧语法导出，当前检查失败。 |

| 场景 | 实际验证 |
| --- | --- |
| 三类写作批改 | 真实模型完整批改四篇合成样本并解析四项评分，另有解析和请求缓存的自动化回归。 |
| 完整模考 | 本地浏览器从打开模考、分别填写两篇作文走到提交、入库、打开报告及清理草稿。批改请求和数据库由隔离服务提供；真实模型评分另行验证。部分成功记录有单元测试。 |
| 真题与 AI 出题 | General Task 1 与题目不存在均通过浏览器；真实模型已生成一题 Task 2 并通过结构校验。 |
| 图片上传及识别 | 本地合成 PNG 通过文件校验，真实模型识别为 Task 2 并生成写作题目。真实 Supabase Storage 上传、签名 URL 和清理的整条链路未验证。 |
| 草稿 | 同一隔离账号的两个浏览器上下文验证保存和恢复；SQL 测试覆盖额度、过期版本、幂等删除、跨账号隔离及提交清理。 |
| 错题本与分析 | SQL 验证重复提取只记一条；浏览器验证五条数据时图表有五个点，标题显示最近五次，纵轴和折线无重叠。尚未取得测试用户的 38 次／90 条源数据进行对账。 |
| 学习规划 | 单元和 SQL 验证过期日期、成对题组、任务保存状态；已恢复生产分支的自适应规划测试，并验证锁定与开始的任务受保护。完整生成队列未接入真实测试 Supabase。 |
| 免费试用、会员与额度 | 自动化用例和 SQL 验证了会员路由、权益、试用资格与额度逻辑。真实 Stripe 试用开通未完成。 |
| Stripe | 真实测试模式创建人民币 Checkout 会话，Stripe 返回 `livemode=false`，托管页面返回 200 但未渲染付款输入框。支付完成及真实沙盒 webhook 投递未取得结果；签名、付款事件处理和权益验证有自动化覆盖。没有真实扣款。[Stripe 沙盒说明](https://docs.stripe.com/sandboxes) |
| 撤回与删除 | 浏览器经真实 Next API 和隔离 REST 测试服务验证撤回、不可逆删除的文本确认；隔离 PostgreSQL 另验证实际删除及其他用户数据保留。真实 Supabase 测试项目和 Storage 未接入。 |

## 部署风险与未解决项

- 生产部署仍需独立 Supabase 测试项目验证完整模考提交、后台规划、图片上传与删除，以及真实 Stripe Checkout 和 webhook。现有浏览器端到端测试走真实应用路由，以隔离 REST 服务提供认证和数据。数据库集成另在隔离 PostgreSQL 中执行。
- 历史迁移 `20260630120000_clean_map_v1_data.sql` 的诊断块使用未声明的循环变量。全量回放时只在隔离测试副本声明该变量；并发建索引语句也仅在隔离回放中移除 `CONCURRENTLY`。仓库的历史迁移原样保留。清库重建前需单独解决历史迁移问题，线上已应用的迁移记录与本地目录仍有多个历史版本差异，不能直接执行全量 `supabase db push`。已有生产库须先核对版本并按增量顺序演练。
- 数据删除横跨 Storage 与 PostgreSQL。当前先删除已登记的图片文件，再按账户事务删除关系数据，并在检测到同期新增图片路径时返回可重试错误。其他设备上的浏览器缓存无法由服务器主动清除，测试也尚未覆盖删除期间同时提交新作文的时序。
- 历史模考只有聚合结果时，无法可靠反推每道题的独立分数和批注。旧人工权益也没有可核实的赠送标记，需保留现有来源。已经评分的历史记录没有批量重算。
- Supabase 连接只列出一个线上项目，未发现测试分支。用户测试账号的数据、原始模型响应、数据库查询基线和真实账单对账数据未随反馈提供。隔离测试与本地修复不能代替该环境中的验收。
