# 模块 00 · 业务功能基线

下表对应 2026-11-28 审计工作树。测试列列出已有证据与缺口。路由细目含所有管理员子路由及内部 API。 [源码清单](evidence/source-inventory.md) [测试矩阵](TEST-MATRIX.md)

## 功能基线

| 功能 | 路由 → 组件或服务 | API | 数据 | 测试或覆盖 |
| --- | --- | --- | --- | --- |
| AI 出题 | `/practice` → `WritingModeSelector`、`writing-options` → `/write/task1`、`/write/task2` → `writing-question-generation`、`writing-prompt-generation` | `POST /api/ai/generate-prompt` | `ai_writing_questions`、`ai_writing_question_usage`、`usage_records`，每用户去重历史另有客户端记录 | `ai-writing-question-bank`、`ielts-domain`、`application-behavior` |
| 真题 | `/ielts/past-papers` → 列表筛选与预览 → `/write/[mode]?pastPaper=…` → `past-paper-practice`、`past-paper-readiness` | `GET /api/past-papers`、`/[id]`、`/years` | `past_paper_questions`，后台另有 `exam_writing_sets`、`exam_import_batches` | E2E 覆盖 General Training 与无效取题，生产只读计数已复核 |
| Task 1 图表 | 写作、模考及报告使用 `Task1Visual`，按图型懒加载渲染组件，上传可用原图或结构化复原 | 出题、指定真题、规划绑定题、草稿、上传与历史记录 API | `WritingQuestion`、`chartSpec`、`processSpec`、`mapSpec`，兼容记录内原有图表快照 | 30 张截图、`task1-responsive-layout`、`map-schema-validation`、`ielts-domain` |
| 上传题目 | `/practice` → `UploadedTaskPanel` → `/write/[mode]?customTask=…`，图片识别并核验题目、复原结构，有状态、错误与重试 | `POST /api/ai/parse-uploaded-writing-task`、`GET/DELETE /api/user/uploaded-writing-tasks/[id]`、`GET …/image` | `writing_task_uploads`、私有 Storage；请求 ID 与上传过期清理 | `ielts-domain`、`user-data-isolation`，本轮真实 OCR 未运行 |
| 完整模考 | `/write/mock`、兼容 `/mock`。独立 Task 1/2 内容、字数目标和标注，60 分钟计时，分别批改，支持部分失败与补评 | 写作草稿、`POST /api/ai/evaluate`、记录保存及可选规划任务完成 | `writing_drafts` V2 双任务，`writing_records.record_data.components` | 学习流程 E2E、`writing-evaluation`、`writing-drafts` |
| 草稿与自动保存 | `/practice` → `DraftManager` → `/write/[mode]?draft=…`。本地暂存、修订冲突、联网重试、跨设备、历史重写保留原题 | `/api/user/writing-drafts`、`/list`、`/quota` | `writing_drafts`、`draft_deletion_events`、`sync_writing_draft`；Task 1/2 各 20 份，模考 10 份 | 学习流程 E2E、冻结恢复、`writing-drafts`、`online-save-regressions` |
| AI 批改与报告 | 写作提交 → `/result` 的 `ScoreSummary`、`AnnotatedEssay`、`AnnotationDialog`、`ReportErrorCollection`，四项评分、原文定位、替换及建议，另有范文或重写 | `/api/ai/evaluate`、`/api/ai/essay-derivative`、记录与错题提取 API | `writing_records` 保留原文、评分、逐段/偏移标注及模考分任务；用量写 `usage_records` | 学习流程及错题 E2E、`writing-evaluation`、`ielts-domain`；真实模型本轮未调用 |
| 历史记录 | `/history`，个人记录筛选、原报告、原题重写和删除，旧 revision 对比由独立 API 服务 | `/api/user/writing-records/{list,[id]}`、`/api/writing-records/[id]/compare/[revisionId]` | `writing_records`、`list_recent_writing_record_summaries`，兼容历史注释形状 | 学习流程和错题 E2E、`online-save-regressions` |
| 错题本 | `/study-plan/errors` → `NotebookDetails`、`ErrorReviewSession`。按原报告自动/手动入本与回填，支持筛选、归档、反向链接和专项练习 | `/api/study-plan/errors`、`/extract`、`/backfill`、`/[id]/{occurrences,exercise,review}` | `writing_error_patterns`、`writing_error_occurrences`、`writing_error_reviews` 与原子写入 RPC | 错题 E2E、`error-notebook`；数据库事务测试待本地栈 |
| 学习规划 | `/study-plan` 的日历、设置、生成进度、任务打开/调期/跳过/替换、滚动调整；`study-plan-generation`、`study-plan-diagnosis`、`study-plan-analysis-refresh`、`study-plan/` | `/api/study-plan`、生成/任务/设置/分析刷新系列 | `study_plans`、`study_plan_profiles`、任务、生成作业/事件、配额及快照 RPC | `adaptive-study-plan`、`user-learning-regressions`、学习 E2E 的指定题恢复 |
| 学习分析 | `/analytics` 的趋势、画像、错误类别和推荐；`learning-analytics`、`IeltsRadarChart`、`GoalStatusPanel`；账户有活动热图 | `/api/user/writing-records/analytics`、`/api/user/writing-activity` | `writing_records` 的轻列投影和近程汇总，目标来自 `study_plan_profiles` | 学习 E2E 核对 5 条样本、刻度及滚动布局 |
| 认证与隐私 | `/login`、`/register`、`/forgot-password`、`/reset-password`、`/settings`。邮箱注册验证码、手机号、密码恢复、账号资料、同意变更和学习数据清除 | `/api/auth/*`、`/api/profile`、`/api/user/privacy-consents`、`/api/user/learning-data` | Supabase Auth、`profiles`、`email_verification_codes`、`password_recovery_requests`、`privacy_consents`、`user_agreements` | `password-recovery`、`user-data-isolation`、学习 E2E 的同意和删除；真实邮件、短信待验 |
| 会员及支付 | `/pricing`、`/billing`、`/pricing/essay-review`；`PricingCheckout`、`BillingClient`、`TrialChoices`、`BillingRecords`；历史 `/activate`、`/dashboard` 汇入付费入口或会员中心 | `/api/billing/{checkout,trial,webhook,status,reconcile,invoices,portal,essay-review}`、`/api/license/status` | Stripe 订阅、客户、支付、事件、试用，`membership_entitlements`、`license_activations` 及历史授权 | `stripe-billing`、`member-center`、`membership-gate`、`trial-access`、`membership-entitlements`；无真实收费 |
| 官网、内容与支持 | `/`、`/resources` 六个子页、`/terms`、`/privacy`、`/support`，含 SEO、主题、可停动画、无 JS 首屏与反馈 | `/robots.txt`、`/sitemap.xml`、`/api/support/feedback` | `public-site`、`writing-resources`、`legal-content`、`support_feedback` | 官网 E2E、`public-home`、`support-feedback` |
| 管理后台 | `/admin` 及登录、用户、会员、订单、模型、题库编辑/导入/分类、反馈、设置、历史授权与设备路由。部分历史页重定向，原 API 明确退役 | `/api/admin/*`，独立主管理员授权、可信来源、审计和分页 | `admin_settings`、`admin_audit_logs`、`profiles`、`support_feedback`、题库、Stripe 与会员表 | `admin-hardening`、`admin-ai-models`、`admin-membership`、`admin-essay-review-payments` |
| PDF 导出 | 总控列为保护项。扫描工作树、远端相关树和可用 Git 记录后，当前 Web 端仍缺可定位的入口、实现与权益断言 | 未定位 | 未定位 | 待核原发布来源及历史产品入口，见 [问题清单](ISSUES.md) |

规划的当前入口通过 `study-plan/materialize` 与 `study-plan/question-allocation` 装配试题。旧 `question-selection` 无可定位的模块导入，`study-plan-live-analysis` 仅被现有验证测试导入。刷新作业从 `buildStudyPlanDiagnosis` 及历史记录写分析快照。 [引用核对](evidence/source-inventory.md#静态引用与样式核对)

## 出题配置和真题筛选

- Task 1 提供随机、折线、柱状、饼图、表格、流程图、地图、布局平面图、组合图、动态图、静态对比、前后对比。流程子类为自然过程、工业生产、生命周期。地图类共用城镇变化、校园、建筑、港口交通、区域前后变化。组合子类为柱图加饼图、折线加表格、双饼图、多年份、多类别，各组还支持随机。General Training 信件从真题、历史或指定题入口进入。 [配置](../../lib/writing-options.ts)
- Task 2 除随机外有同意或不同意、讨论双方并表态、优缺点、优点是否更大、问题与方案、原因与方案、双问题、正负发展、直接问题。主题除随机外有教育、科技、环境、社会、政府、健康、工作、全球化、媒体广告、交通、城市发展、文化、犯罪、家庭、青少年。 [配置](../../lib/writing-options.ts)
- 真题列表支持任务、题源、频率、图型、Task 2 题型、主题、年份、场次、方式、完整度、考试日期范围及文本搜索。排序支持随机种子、最新、高频和难度升降。单页默认 12 条，API 上限 24，种子排序候选窗口上限 300。生产当前已发布 155 条，可见 33 条。 [列表 API](../../app/api/past-papers/route.ts) [只读查询结果](DATABASE-BASELINE.md)
