# 递归源码清单

对照分支提交 `d0839299a55a3154f1035972bc32060e97642093`、远端 main `85115a71ae74352c1450b4ba559479d0316c1ea6` 和模块开工时的实际工作树。下表记录每个文件路由及源码中直接可见的数据库对象或页面组件。通过共享服务进入的数据库对象见 [业务基线](../BASELINE.md)。

## 静态引用与样式核对

- 基线 HEAD 有 548 个跟踪文件、33 个页面、92 个 API。远端 main 有 464 个跟踪文件、29 个页面、85 个 API。实际工作树的文件路由单独列于下表。
- 递归解析应用、组件、共享库、邮件、状态、测试、脚本和根配置共 447 个 TS、TSX、MJS 文件，0 语法解析错误，解析到 1,300 个库内引用和 26 处动态 import 表达式。框架约定入口、非字面量导入和运行时配置须另行核验。
- `WritingModeSelector` 从练习页进入并加载 `DraftManager`、`UploadedTaskPanel`。 `Task1Visual` 由写作与报告引入。 `AppRuntime` → `AppShell` → `Sidebar` 与 `AppHeader`。 根布局文件挂载 `SWRProvider` 与 `UserSessionProvider`。评分和标注三个重点组件由报告页引用。
- 核对了 `CenteredDialog` 的 19 个直接调用文件、`UserSessionProvider` 的 20 个直接引用文件。 `learning-analytics` 由分析页和四个分析组件直接依赖。 `study-plan-generation` 被新建/重试端点使用，诊断被生成、刷新、滚动及任务相关端点使用。
- `question-selection.ts` 无直接模块引用。 `study-plan-live-analysis.ts` 仅被现有测试导入。 `AuthGuard.tsx` 无直接模块引用。三项均为后续引用核对线索。
- PostCSS 成功解析 11 个样式文件，其中 `globals.css` 有 1,888 个规则和 31 组同上下文重复选择器，`admin.css` 有 420 个规则，`pricing.css` 有 131 个规则和 1 组同上下文重复。两份全局覆盖文件各有 103 和 80 个规则。相同选择器可能用于覆盖、增强或兼容，通过属性和层叠核实实际影响。 [问题清单](../ISSUES.md)

## 42 个页面

| 路由 | 类型 | 直接组件 |
| --- | --- | --- |
| [/activate](../../../app/activate/page.tsx) | 页面 | — |
| [/admin/bindings](../../../app/admin/bindings/page.tsx) | 页面 | — |
| [/admin/essay-reviews](../../../app/admin/essay-reviews/page.tsx) | 页面 | ./EssayReviewTableRegion, components/admin/AdminPageHeader, components/admin/AdminUI |
| [/admin/feedback](../../../app/admin/feedback/page.tsx) | 页面 | ./AdminFeedbackClient |
| [/admin/licenses](../../../app/admin/licenses/page.tsx) | 页面 | — |
| [/admin/login](../../../app/admin/login/page.tsx) | 页面 | ./AdminLoginClient |
| [/admin/memberships](../../../app/admin/memberships/page.tsx) | 页面 | ./AdminMembershipsClient |
| [/admin/models](../../../app/admin/models/page.tsx) | 页面 | ./AdminModelsClient |
| [/admin](../../../app/admin/page.tsx) | 页面 | ./AdminOverviewClient |
| [/admin/past-papers/[id]/edit](../../../app/admin/past-papers/[id]/edit/page.tsx) | 页面 | ./AdminPastPaperEditClient |
| [/admin/past-papers](../../../app/admin/past-papers/page.tsx) | 页面 | ./AdminPastPapersClient |
| [/admin/settings](../../../app/admin/settings/page.tsx) | 页面 | ./AdminSettingsClient |
| [/admin/users](../../../app/admin/users/page.tsx) | 页面 | ./AdminUsersClient |
| [/analytics](../../../app/analytics/page.tsx) | 页面 | components/analytics/ErrorDistributionBars, components/analytics/GoalStatusPanel, components/analytics/IeltsRadarChart, components/analytics/PracticePlan, components/app-ui, components/auth/UserSessionProvider, components/loading/ChartSkeleton, components/loading/QuestionSkeleton |
| [/billing](../../../app/billing/page.tsx) | 页面 | components/billing/BillingClient |
| [/dashboard](../../../app/dashboard/page.tsx) | 页面 | — |
| [/dev/email-preview](../../../app/dev/email-preview/page.tsx) | 页面 | — |
| [/forgot-password](../../../app/forgot-password/page.tsx) | 页面 | components/auth/AuthBrandHeader, components/auth/AuthSubmitButton, components/auth/OtpCodeInput |
| [/history](../../../app/history/page.tsx) | 页面 | components/app-ui, components/auth/UserSessionProvider, components/interaction-system, components/loading/PageSkeleton |
| [/ielts/past-papers](../../../app/ielts/past-papers/page.tsx) | 页面 | components/app-ui, components/auth/UserSessionProvider, components/loading/PastPaperSkeleton |
| [/login](../../../app/login/page.tsx) | 页面 | components/auth/AgreementConsent, components/auth/AuthBrandHeader, components/auth/AuthSubmitButton, components/auth/UserSessionProvider |
| [/](../../../app/page.tsx) | 页面 | ./home.module.css, components/public-site/CharacterOcean, components/public-site/ProductScreenshot, components/public-site/PublicSiteFrame |
| [/practice](../../../app/practice/page.tsx) | 页面 | components/app-ui, components/practice/WritingModeSelector |
| [/pricing/essay-review](../../../app/pricing/essay-review/page.tsx) | 页面 | components/auth/AuthBrandHeader |
| [/pricing](../../../app/pricing/page.tsx) | 页面 | components/BrandLogo, components/auth/AuthBrandHeader, components/billing/PricingCheckout, components/billing/PricingMotion |
| [/privacy](../../../app/privacy/page.tsx) | 页面 | components/app-ui, components/legal/LegalSections |
| [/register](../../../app/register/page.tsx) | 页面 | components/auth/AgreementConsent, components/auth/AuthBrandHeader, components/auth/AuthSubmitButton, components/auth/OtpCodeInput |
| [/reset-password](../../../app/reset-password/page.tsx) | 页面 | — |
| [/resources/about](../../../app/resources/about/page.tsx) | 页面 | components/public-site/ResourceArticle |
| [/resources/feedback-example](../../../app/resources/feedback-example/page.tsx) | 页面 | components/public-site/ResourceArticle |
| [/resources/mock-test](../../../app/resources/mock-test/page.tsx) | 页面 | components/public-site/ResourceArticle |
| [/resources](../../../app/resources/page.tsx) | 页面 | components/public-site/PublicSiteFrame |
| [/resources/scoring](../../../app/resources/scoring/page.tsx) | 页面 | components/public-site/ResourceArticle |
| [/resources/task-1](../../../app/resources/task-1/page.tsx) | 页面 | components/public-site/ResourceArticle |
| [/resources/task-2](../../../app/resources/task-2/page.tsx) | 页面 | components/public-site/ResourceArticle |
| [/result](../../../app/result/page.tsx) | 页面 | components/app-ui, components/auth/UserSessionProvider, components/evaluation/AnnotatedEssay, components/evaluation/AnnotationDialog, components/evaluation/EvaluationLayout, components/evaluation/ReportErrorCollection, components/evaluation/ScoreSummary, components/interaction-system, components/loading/PageSkeleton, components/task1/Task1Visual |
| [/settings](../../../app/settings/page.tsx) | 页面 | components/app-ui, components/auth/UserSessionProvider, components/ui/CenteredDialog |
| [/study-plan/errors](../../../app/study-plan/errors/page.tsx) | 页面 | ./ErrorReviewSession, ./NotebookDetails, ./notebook-format, ./notebook.module.css, components/app-ui, components/auth/UserSessionProvider |
| [/study-plan](../../../app/study-plan/page.tsx) | 页面 | components/app-ui, components/auth/UserSessionProvider, components/interaction-system, components/loading/PageSkeleton, components/study-plan/styles, components/ui/CenteredDialog |
| [/support](../../../app/support/page.tsx) | 页面 | components/app-ui, components/auth/UserSessionProvider, components/interaction-system, components/support/FaqDialog, components/support/MyFeedbackList |
| [/terms](../../../app/terms/page.tsx) | 页面 | components/app-ui, components/legal/LegalSections |
| [/write/[mode]](../../../app/write/[mode]/page.tsx) | 页面 | components/app-ui, components/auth/UserSessionProvider, components/interaction-system, components/loading/PageSkeleton, components/task1/Task1Visual, components/ui/CenteredDialog |

## 95 个 API 路由

| 路由 | 方法 | 直接表、RPC、Storage 或局部依赖 |
| --- | --- | --- |
| [/api/admin/bindings/[id]](../../../app/api/admin/bindings/[id]/route.ts) | GET / PATCH / DELETE | — |
| [/api/admin/bindings](../../../app/api/admin/bindings/route.ts) | GET / POST | — |
| [/api/admin/feedback](../../../app/api/admin/feedback/route.ts) | GET / PATCH | support_feedback |
| [/api/admin/licenses/[id]/reveal](../../../app/api/admin/licenses/[id]/reveal/route.ts) | POST | — |
| [/api/admin/licenses/[id]](../../../app/api/admin/licenses/[id]/route.ts) | GET / PATCH / DELETE | — |
| [/api/admin/licenses/create](../../../app/api/admin/licenses/create/route.ts) | POST | — |
| [/api/admin/licenses/extend](../../../app/api/admin/licenses/extend/route.ts) | POST | — |
| [/api/admin/licenses/list](../../../app/api/admin/licenses/list/route.ts) | GET | — |
| [/api/admin/licenses/revoke](../../../app/api/admin/licenses/revoke/route.ts) | POST | — |
| [/api/admin/licenses](../../../app/api/admin/licenses/route.ts) | GET / POST | — |
| [/api/admin/licenses/update](../../../app/api/admin/licenses/update/route.ts) | POST | — |
| [/api/admin/login](../../../app/api/admin/login/route.ts) | POST | — |
| [/api/admin/logout](../../../app/api/admin/logout/route.ts) | POST | — |
| [/api/admin/memberships](../../../app/api/admin/memberships/route.ts) | GET / POST | profiles |
| [/api/admin/models](../../../app/api/admin/models/route.ts) | GET / PATCH | — |
| [/api/admin/models/test](../../../app/api/admin/models/test/route.ts) | POST | — |
| [/api/admin/overview](../../../app/api/admin/overview/route.ts) | GET | profiles |
| [/api/admin/past-papers/[id]/publish](../../../app/api/admin/past-papers/[id]/publish/route.ts) | POST | past_paper_questions |
| [/api/admin/past-papers/[id]](../../../app/api/admin/past-papers/[id]/route.ts) | GET / PATCH / DELETE | past_paper_questions |
| [/api/admin/past-papers/[id]/unpublish](../../../app/api/admin/past-papers/[id]/unpublish/route.ts) | POST | past_paper_questions |
| [/api/admin/past-papers/analyze](../../../app/api/admin/past-papers/analyze/route.ts) | POST | past_paper_questions |
| [/api/admin/past-papers/classify/confirm](../../../app/api/admin/past-papers/classify/confirm/route.ts) | POST | past_paper_questions |
| [/api/admin/past-papers/classify](../../../app/api/admin/past-papers/classify/route.ts) | POST | past_paper_questions |
| [/api/admin/past-papers/import-recalled/confirm](../../../app/api/admin/past-papers/import-recalled/confirm/route.ts) | POST | exam_writing_sets, past_paper_questions |
| [/api/admin/past-papers/import-recalled](../../../app/api/admin/past-papers/import-recalled/route.ts) | POST | exam_import_batches |
| [/api/admin/past-papers](../../../app/api/admin/past-papers/route.ts) | GET / POST | past_paper_questions |
| [/api/admin/settings](../../../app/api/admin/settings/route.ts) | GET / PATCH | admin_settings |
| [/api/admin/users/[id]](../../../app/api/admin/users/[id]/route.ts) | GET / PATCH / DELETE | admin_prepare_user_deletion, admin_set_user_access, admin_set_user_role, profiles |
| [/api/admin/users/list](../../../app/api/admin/users/list/route.ts) | GET | get_admin_usage_summary, profiles, usage_records |
| [/api/admin/users](../../../app/api/admin/users/route.ts) | 页面 | ./list/route |
| [/api/ai/essay-derivative](../../../app/api/ai/essay-derivative/route.ts) | POST | writing_records |
| [/api/ai/evaluate](../../../app/api/ai/evaluate/route.ts) | POST | — |
| [/api/ai/generate-prompt](../../../app/api/ai/generate-prompt/route.ts) | POST | — |
| [/api/ai/parse-uploaded-writing-task](../../../app/api/ai/parse-uploaded-writing-task/route.ts) | POST | writing_task_uploads |
| [/api/auth/forgot-password](../../../app/api/auth/forgot-password/route.ts) | POST | — |
| [/api/auth/login](../../../app/api/auth/login/route.ts) | POST | — |
| [/api/auth/phone/send](../../../app/api/auth/phone/send/route.ts) | POST | profiles |
| [/api/auth/phone/verify](../../../app/api/auth/phone/verify/route.ts) | POST | profiles |
| [/api/auth/register](../../../app/api/auth/register/route.ts) | POST | email_verification_codes, profiles |
| [/api/auth/send-register-code](../../../app/api/auth/send-register-code/route.ts) | POST | email_verification_codes, profiles |
| [/api/auth/verify-register-code](../../../app/api/auth/verify-register-code/route.ts) | POST | email_verification_codes |
| [/api/billing/checkout](../../../app/api/billing/checkout/route.ts) | POST | — |
| [/api/billing/essay-review](../../../app/api/billing/essay-review/route.ts) | POST | — |
| [/api/billing/invoices](../../../app/api/billing/invoices/route.ts) | GET | — |
| [/api/billing/portal](../../../app/api/billing/portal/route.ts) | POST | — |
| [/api/billing/reconcile](../../../app/api/billing/reconcile/route.ts) | POST | — |
| [/api/billing/status](../../../app/api/billing/status/route.ts) | GET | stripe_billing_subscriptions |
| [/api/billing/trial](../../../app/api/billing/trial/route.ts) | POST | — |
| [/api/billing/webhook](../../../app/api/billing/webhook/route.ts) | POST | — |
| [/api/license/activate](../../../app/api/license/activate/route.ts) | POST | — |
| [/api/license/status](../../../app/api/license/status/route.ts) | GET | — |
| [/api/past-papers/[id]](../../../app/api/past-papers/[id]/route.ts) | GET | past_paper_questions |
| [/api/past-papers](../../../app/api/past-papers/route.ts) | GET | past_paper_questions |
| [/api/past-papers/years](../../../app/api/past-papers/years/route.ts) | GET | past_paper_questions |
| [/api/profile](../../../app/api/profile/route.ts) | GET / PATCH | profiles |
| [/api/study-plan/analysis-refresh](../../../app/api/study-plan/analysis-refresh/route.ts) | POST | study_plan_generation_jobs |
| [/api/study-plan/errors/[id]/exercise](../../../app/api/study-plan/errors/[id]/exercise/route.ts) | POST | — |
| [/api/study-plan/errors/[id]/occurrences](../../../app/api/study-plan/errors/[id]/occurrences/route.ts) | GET | writing_error_occurrences, writing_error_patterns |
| [/api/study-plan/errors/[id]/review](../../../app/api/study-plan/errors/[id]/review/route.ts) | POST / PATCH | save_error_notebook_review, set_error_notebook_archived |
| [/api/study-plan/errors/backfill](../../../app/api/study-plan/errors/backfill/route.ts) | POST | writing_records |
| [/api/study-plan/errors/backfill/status](../../../app/api/study-plan/errors/backfill/status/route.ts) | GET | writing_error_occurrences, writing_error_patterns, writing_records |
| [/api/study-plan/errors/extract](../../../app/api/study-plan/errors/extract/route.ts) | GET / POST | writing_error_occurrences, writing_records |
| [/api/study-plan/errors](../../../app/api/study-plan/errors/route.ts) | GET | get_error_notebook_overview, list_error_notebook |
| [/api/study-plan/generate](../../../app/api/study-plan/generate/route.ts) | POST | generate_study_plan_slot, study_plan_generation_events, study_plan_profiles |
| [/api/study-plan/generation-jobs/[id]/cancel](../../../app/api/study-plan/generation-jobs/[id]/cancel/route.ts) | POST | study_plan_generation_jobs |
| [/api/study-plan/generation-jobs/[id]/retry](../../../app/api/study-plan/generation-jobs/[id]/retry/route.ts) | POST | study_plan_generation_jobs |
| [/api/study-plan/generation-jobs/[id]](../../../app/api/study-plan/generation-jobs/[id]/route.ts) | GET | study_plan_generation_jobs |
| [/api/study-plan/generation-jobs/current](../../../app/api/study-plan/generation-jobs/current/route.ts) | GET | get_active_generation_job, study_plan_generation_jobs |
| [/api/study-plan/generation-jobs](../../../app/api/study-plan/generation-jobs/route.ts) | POST | study_plan_generation_jobs, study_plan_profiles, study_plans |
| [/api/study-plan/preferences](../../../app/api/study-plan/preferences/route.ts) | PATCH | study_plan_profiles |
| [/api/study-plan/regenerate-week](../../../app/api/study-plan/regenerate-week/route.ts) | POST | study_plan_tasks, study_plans |
| [/api/study-plan/review](../../../app/api/study-plan/review/route.ts) | GET | study_plan_tasks, study_plans, writing_records |
| [/api/study-plan](../../../app/api/study-plan/route.ts) | GET | study_plan_generation_jobs, study_plan_profiles, study_plan_tasks, study_plans |
| [/api/study-plan/settings](../../../app/api/study-plan/settings/route.ts) | PATCH | study_plan_profiles |
| [/api/study-plan/tasks/[id]/question](../../../app/api/study-plan/tasks/[id]/question/route.ts) | POST | past_paper_questions, study_plan_tasks |
| [/api/study-plan/tasks/[id]/replace](../../../app/api/study-plan/tasks/[id]/replace/route.ts) | POST | study_plan_tasks |
| [/api/study-plan/tasks/[id]/reschedule](../../../app/api/study-plan/tasks/[id]/reschedule/route.ts) | POST | study_plan_profiles, study_plan_tasks |
| [/api/study-plan/tasks/[id]](../../../app/api/study-plan/tasks/[id]/route.ts) | PATCH | complete_study_plan_task, study_plan_tasks, study_plans, writing_records |
| [/api/study-plan/tasks/[id]/skip](../../../app/api/study-plan/tasks/[id]/skip/route.ts) | POST | study_plan_tasks |
| [/api/study-plan/tasks/[id]/start](../../../app/api/study-plan/tasks/[id]/start/route.ts) | POST | study_plan_tasks |
| [/api/study-plan/update-settings](../../../app/api/study-plan/update-settings/route.ts) | PATCH | study_plan_profiles, study_plan_tasks, study_plans |
| [/api/support/feedback](../../../app/api/support/feedback/route.ts) | GET / POST | support_feedback |
| [/api/user/learning-data](../../../app/api/user/learning-data/route.ts) | DELETE | delete_user_learning_data, writing_task_uploads |
| [/api/user/privacy-consents](../../../app/api/user/privacy-consents/route.ts) | GET / POST / PATCH | change_learning_transfer_consent |
| [/api/user/uploaded-writing-tasks/[id]/image](../../../app/api/user/uploaded-writing-tasks/[id]/image/route.ts) | GET | writing_task_uploads |
| [/api/user/uploaded-writing-tasks/[id]](../../../app/api/user/uploaded-writing-tasks/[id]/route.ts) | GET / DELETE | writing_task_uploads |
| [/api/user/writing-activity](../../../app/api/user/writing-activity/route.ts) | GET | — |
| [/api/user/writing-drafts/list](../../../app/api/user/writing-drafts/list/route.ts) | GET | writing_drafts |
| [/api/user/writing-drafts/quota](../../../app/api/user/writing-drafts/quota/route.ts) | GET | get_writing_draft_delete_quota |
| [/api/user/writing-drafts](../../../app/api/user/writing-drafts/route.ts) | GET / POST / PUT / PATCH / DELETE | complete_writing_draft, create_writing_draft, delete_writing_drafts, get_writing_draft_delete_quota, sync_writing_draft, update_writing_draft, writing_drafts |
| [/api/user/writing-records/[id]](../../../app/api/user/writing-records/[id]/route.ts) | GET / DELETE | writing_records |
| [/api/user/writing-records/analytics](../../../app/api/user/writing-records/analytics/route.ts) | GET | writing_records |
| [/api/user/writing-records/list](../../../app/api/user/writing-records/list/route.ts) | GET | list_recent_writing_record_summaries |
| [/api/user/writing-records](../../../app/api/user/writing-records/route.ts) | GET / POST | writing_records |
| [/api/writing-records/[id]/compare/[revisionId]](../../../app/api/writing-records/[id]/compare/[revisionId]/route.ts) | GET | writing_records |

## 约定入口

- 根布局、代理、路由布局、页面加载占位、错误和 404 边界，以及 `robots.ts`、`sitemap.ts`，由 Next.js 文件约定发现。
- `/mock`、`/questions` 和裸域重定向由 `next.config.mjs` 定义。
- 应用目录未发现 `use server` 声明。业务写入通过 Route Handlers 或服务端库发起。

## 源文件和资产

### app（52 个）

- [`app/admin/AdminOverviewClient.tsx`](<../../../app/admin/AdminOverviewClient.tsx>)
- [`app/admin/bindings/loading.tsx`](<../../../app/admin/bindings/loading.tsx>)
- [`app/admin/error.tsx`](<../../../app/admin/error.tsx>)
- [`app/admin/essay-reviews/EssayReviewTableRegion.tsx`](<../../../app/admin/essay-reviews/EssayReviewTableRegion.tsx>)
- [`app/admin/feedback/AdminFeedbackClient.tsx`](<../../../app/admin/feedback/AdminFeedbackClient.tsx>)
- [`app/admin/feedback/loading.tsx`](<../../../app/admin/feedback/loading.tsx>)
- [`app/admin/layout.tsx`](<../../../app/admin/layout.tsx>)
- [`app/admin/licenses/loading.tsx`](<../../../app/admin/licenses/loading.tsx>)
- [`app/admin/loading.tsx`](<../../../app/admin/loading.tsx>)
- [`app/admin/login/AdminLoginClient.tsx`](<../../../app/admin/login/AdminLoginClient.tsx>)
- [`app/admin/memberships/AdminMembershipsClient.tsx`](<../../../app/admin/memberships/AdminMembershipsClient.tsx>)
- [`app/admin/memberships/loading.tsx`](<../../../app/admin/memberships/loading.tsx>)
- [`app/admin/models/AdminModelsClient.tsx`](<../../../app/admin/models/AdminModelsClient.tsx>)
- [`app/admin/models/loading.tsx`](<../../../app/admin/models/loading.tsx>)
- [`app/admin/not-found.tsx`](<../../../app/admin/not-found.tsx>)
- [`app/admin/past-papers/AdminPastPapersClient.tsx`](<../../../app/admin/past-papers/AdminPastPapersClient.tsx>)
- [`app/admin/past-papers/[id]/edit/AdminPastPaperEditClient.tsx`](<../../../app/admin/past-papers/[id]/edit/AdminPastPaperEditClient.tsx>)
- [`app/admin/past-papers/loading.tsx`](<../../../app/admin/past-papers/loading.tsx>)
- [`app/admin/settings/AdminSettingsClient.tsx`](<../../../app/admin/settings/AdminSettingsClient.tsx>)
- [`app/admin/settings/loading.tsx`](<../../../app/admin/settings/loading.tsx>)
- [`app/admin/users/AdminUsersClient.tsx`](<../../../app/admin/users/AdminUsersClient.tsx>)
- [`app/admin/users/loading.tsx`](<../../../app/admin/users/loading.tsx>)
- [`app/admin.css`](<../../../app/admin.css>)
- [`app/analytics/error.tsx`](<../../../app/analytics/error.tsx>)
- [`app/analytics/loading.tsx`](<../../../app/analytics/loading.tsx>)
- [`app/billing/loading.tsx`](<../../../app/billing/loading.tsx>)
- [`app/dashboard/LogoutButton.tsx`](<../../../app/dashboard/LogoutButton.tsx>)
- [`app/dashboard/loading.tsx`](<../../../app/dashboard/loading.tsx>)
- [`app/error.tsx`](<../../../app/error.tsx>)
- [`app/global-error.tsx`](<../../../app/global-error.tsx>)
- [`app/globals.css`](<../../../app/globals.css>)
- [`app/history/error.tsx`](<../../../app/history/error.tsx>)
- [`app/history/loading.tsx`](<../../../app/history/loading.tsx>)
- [`app/home.module.css`](<../../../app/home.module.css>)
- [`app/ielts/past-papers/loading.tsx`](<../../../app/ielts/past-papers/loading.tsx>)
- [`app/layout.tsx`](<../../../app/layout.tsx>)
- [`app/not-found.tsx`](<../../../app/not-found.tsx>)
- [`app/practice/loading.tsx`](<../../../app/practice/loading.tsx>)
- [`app/pricing/essay-review/essay-review.css`](<../../../app/pricing/essay-review/essay-review.css>)
- [`app/pricing/pricing.css`](<../../../app/pricing/pricing.css>)
- [`app/result/error.tsx`](<../../../app/result/error.tsx>)
- [`app/result/loading.tsx`](<../../../app/result/loading.tsx>)
- [`app/robots.ts`](<../../../app/robots.ts>)
- [`app/sitemap.ts`](<../../../app/sitemap.ts>)
- [`app/study-plan/errors/ErrorReviewSession.tsx`](<../../../app/study-plan/errors/ErrorReviewSession.tsx>)
- [`app/study-plan/errors/NotebookDetails.tsx`](<../../../app/study-plan/errors/NotebookDetails.tsx>)
- [`app/study-plan/errors/notebook-format.ts`](<../../../app/study-plan/errors/notebook-format.ts>)
- [`app/study-plan/errors/notebook.module.css`](<../../../app/study-plan/errors/notebook.module.css>)
- [`app/study-plan/loading.tsx`](<../../../app/study-plan/loading.tsx>)
- [`app/styles/visual-consistency.css`](<../../../app/styles/visual-consistency.css>)
- [`app/styles/web-audit-refactor.css`](<../../../app/styles/web-audit-refactor.css>)
- [`app/write/[mode]/loading.tsx`](<../../../app/write/[mode]/loading.tsx>)

### components（84 个）

- [`components/BrandLogo.tsx`](<../../../components/BrandLogo.tsx>)
- [`components/admin/AdminDataProvider.tsx`](<../../../components/admin/AdminDataProvider.tsx>)
- [`components/admin/AdminHeader.tsx`](<../../../components/admin/AdminHeader.tsx>)
- [`components/admin/AdminLayoutClient.tsx`](<../../../components/admin/AdminLayoutClient.tsx>)
- [`components/admin/AdminLogoutButton.tsx`](<../../../components/admin/AdminLogoutButton.tsx>)
- [`components/admin/AdminMembershipGrantDialog.tsx`](<../../../components/admin/AdminMembershipGrantDialog.tsx>)
- [`components/admin/AdminPageHeader.tsx`](<../../../components/admin/AdminPageHeader.tsx>)
- [`components/admin/AdminPreviewBanner.tsx`](<../../../components/admin/AdminPreviewBanner.tsx>)
- [`components/admin/AdminRouteSkeleton.tsx`](<../../../components/admin/AdminRouteSkeleton.tsx>)
- [`components/admin/AdminSidebar.tsx`](<../../../components/admin/AdminSidebar.tsx>)
- [`components/admin/AdminUI.tsx`](<../../../components/admin/AdminUI.tsx>)
- [`components/analytics/ErrorDistributionBars.tsx`](<../../../components/analytics/ErrorDistributionBars.tsx>)
- [`components/analytics/GoalStatusPanel.tsx`](<../../../components/analytics/GoalStatusPanel.tsx>)
- [`components/analytics/IeltsRadarChart.tsx`](<../../../components/analytics/IeltsRadarChart.tsx>)
- [`components/analytics/PracticePlan.tsx`](<../../../components/analytics/PracticePlan.tsx>)
- [`components/app-ui.tsx`](<../../../components/app-ui.tsx>)
- [`components/auth/AgreementConsent.tsx`](<../../../components/auth/AgreementConsent.tsx>)
- [`components/auth/AuthBrandHeader.tsx`](<../../../components/auth/AuthBrandHeader.tsx>)
- [`components/auth/AuthGuard.tsx`](<../../../components/auth/AuthGuard.tsx>)
- [`components/auth/AuthSubmitButton.tsx`](<../../../components/auth/AuthSubmitButton.tsx>)
- [`components/auth/OtpCodeInput.tsx`](<../../../components/auth/OtpCodeInput.tsx>)
- [`components/auth/PhoneOtpForm.tsx`](<../../../components/auth/PhoneOtpForm.tsx>)
- [`components/auth/UserSessionProvider.tsx`](<../../../components/auth/UserSessionProvider.tsx>)
- [`components/billing/BillingClient.tsx`](<../../../components/billing/BillingClient.tsx>)
- [`components/billing/BillingRecords.tsx`](<../../../components/billing/BillingRecords.tsx>)
- [`components/billing/MembershipAccessPrompt.tsx`](<../../../components/billing/MembershipAccessPrompt.tsx>)
- [`components/billing/PricingCheckout.tsx`](<../../../components/billing/PricingCheckout.tsx>)
- [`components/billing/PricingMotion.tsx`](<../../../components/billing/PricingMotion.tsx>)
- [`components/billing/PricingWaterfall.tsx`](<../../../components/billing/PricingWaterfall.tsx>)
- [`components/billing/TrialChoices.tsx`](<../../../components/billing/TrialChoices.tsx>)
- [`components/billing/membership-purchase.css`](<../../../components/billing/membership-purchase.css>)
- [`components/billing/pricing-checkout.css`](<../../../components/billing/pricing-checkout.css>)
- [`components/dashboard/AccountSettings.tsx`](<../../../components/dashboard/AccountSettings.tsx>)
- [`components/dashboard/WritingActivityHeatmap.tsx`](<../../../components/dashboard/WritingActivityHeatmap.tsx>)
- [`components/evaluation/AnnotatedEssay.tsx`](<../../../components/evaluation/AnnotatedEssay.tsx>)
- [`components/evaluation/AnnotationDialog.tsx`](<../../../components/evaluation/AnnotationDialog.tsx>)
- [`components/evaluation/EvaluationLayout.tsx`](<../../../components/evaluation/EvaluationLayout.tsx>)
- [`components/evaluation/ReportErrorCollection.module.css`](<../../../components/evaluation/ReportErrorCollection.module.css>)
- [`components/evaluation/ReportErrorCollection.tsx`](<../../../components/evaluation/ReportErrorCollection.tsx>)
- [`components/evaluation/ScoreLaurel.tsx`](<../../../components/evaluation/ScoreLaurel.tsx>)
- [`components/evaluation/ScoreSummary.tsx`](<../../../components/evaluation/ScoreSummary.tsx>)
- [`components/interaction-system.tsx`](<../../../components/interaction-system.tsx>)
- [`components/layout/AppHeader.tsx`](<../../../components/layout/AppHeader.tsx>)
- [`components/layout/AppRuntime.tsx`](<../../../components/layout/AppRuntime.tsx>)
- [`components/layout/AppShell.tsx`](<../../../components/layout/AppShell.tsx>)
- [`components/layout/ProfileAvatar.tsx`](<../../../components/layout/ProfileAvatar.tsx>)
- [`components/layout/Sidebar.tsx`](<../../../components/layout/Sidebar.tsx>)
- [`components/layout/StandaloneNavigation.tsx`](<../../../components/layout/StandaloneNavigation.tsx>)
- [`components/legal/LegalSections.tsx`](<../../../components/legal/LegalSections.tsx>)
- [`components/loading/ChartSkeleton.tsx`](<../../../components/loading/ChartSkeleton.tsx>)
- [`components/loading/PageSkeleton.tsx`](<../../../components/loading/PageSkeleton.tsx>)
- [`components/loading/PastPaperSkeleton.tsx`](<../../../components/loading/PastPaperSkeleton.tsx>)
- [`components/loading/QuestionSkeleton.tsx`](<../../../components/loading/QuestionSkeleton.tsx>)
- [`components/loading/WritingEditorSkeleton.tsx`](<../../../components/loading/WritingEditorSkeleton.tsx>)
- [`components/performance/UserPerformanceProvider.tsx`](<../../../components/performance/UserPerformanceProvider.tsx>)
- [`components/practice/DraftManager.tsx`](<../../../components/practice/DraftManager.tsx>)
- [`components/practice/UploadedTaskPanel.tsx`](<../../../components/practice/UploadedTaskPanel.tsx>)
- [`components/practice/WritingModeSelector.tsx`](<../../../components/practice/WritingModeSelector.tsx>)
- [`components/providers/SWRProvider.tsx`](<../../../components/providers/SWRProvider.tsx>)
- [`components/public-site/CharacterOcean.tsx`](<../../../components/public-site/CharacterOcean.tsx>)
- [`components/public-site/ProductScreenshot.tsx`](<../../../components/public-site/ProductScreenshot.tsx>)
- [`components/public-site/PublicSiteFrame.tsx`](<../../../components/public-site/PublicSiteFrame.tsx>)
- [`components/public-site/PublicThemeButton.tsx`](<../../../components/public-site/PublicThemeButton.tsx>)
- [`components/public-site/ResourceArticle.tsx`](<../../../components/public-site/ResourceArticle.tsx>)
- [`components/study-plan/MonthCalendar.tsx`](<../../../components/study-plan/MonthCalendar.tsx>)
- [`components/study-plan/StudyPlanDialogs.tsx`](<../../../components/study-plan/StudyPlanDialogs.tsx>)
- [`components/study-plan/styles.ts`](<../../../components/study-plan/styles.ts>)
- [`components/support/FaqDialog.tsx`](<../../../components/support/FaqDialog.tsx>)
- [`components/support/MyFeedbackList.tsx`](<../../../components/support/MyFeedbackList.tsx>)
- [`components/task1/BarChartQuestion.tsx`](<../../../components/task1/BarChartQuestion.tsx>)
- [`components/task1/LineChartQuestion.tsx`](<../../../components/task1/LineChartQuestion.tsx>)
- [`components/task1/MapQuestion.tsx`](<../../../components/task1/MapQuestion.tsx>)
- [`components/task1/MixedChartQuestion.tsx`](<../../../components/task1/MixedChartQuestion.tsx>)
- [`components/task1/PieChartQuestion.tsx`](<../../../components/task1/PieChartQuestion.tsx>)
- [`components/task1/ProcessDiagramQuestion.tsx`](<../../../components/task1/ProcessDiagramQuestion.tsx>)
- [`components/task1/TableQuestion.tsx`](<../../../components/task1/TableQuestion.tsx>)
- [`components/task1/Task1Legend.tsx`](<../../../components/task1/Task1Legend.tsx>)
- [`components/task1/Task1Visual.tsx`](<../../../components/task1/Task1Visual.tsx>)
- [`components/task1/map/Map1968.tsx`](<../../../components/task1/map/Map1968.tsx>)
- [`components/task1/map/MapElements.tsx`](<../../../components/task1/map/MapElements.tsx>)
- [`components/task1/map/MapNowFuture.tsx`](<../../../components/task1/map/MapNowFuture.tsx>)
- [`components/task1/map/Task1MapVisual.tsx`](<../../../components/task1/map/Task1MapVisual.tsx>)
- [`components/ui/CenteredDialog.tsx`](<../../../components/ui/CenteredDialog.tsx>)
- [`components/ui/useNativeModal.ts`](<../../../components/ui/useNativeModal.ts>)

### lib（136 个）

- [`lib/admin/admin-display-config.ts`](<../../../lib/admin/admin-display-config.ts>)
- [`lib/admin/admin-routes.ts`](<../../../lib/admin/admin-routes.ts>)
- [`lib/admin/admin-settings.ts`](<../../../lib/admin/admin-settings.ts>)
- [`lib/admin/ai-models-handler.ts`](<../../../lib/admin/ai-models-handler.ts>)
- [`lib/admin/audit-log.ts`](<../../../lib/admin/audit-log.ts>)
- [`lib/admin/essay-review-payments.ts`](<../../../lib/admin/essay-review-payments.ts>)
- [`lib/admin/fetch-json.ts`](<../../../lib/admin/fetch-json.ts>)
- [`lib/admin/mask-license.ts`](<../../../lib/admin/mask-license.ts>)
- [`lib/admin/membership-data.ts`](<../../../lib/admin/membership-data.ts>)
- [`lib/admin/membership-grants-handler.ts`](<../../../lib/admin/membership-grants-handler.ts>)
- [`lib/admin/membership.ts`](<../../../lib/admin/membership.ts>)
- [`lib/admin/number-utils.ts`](<../../../lib/admin/number-utils.ts>)
- [`lib/admin/request-race-guard.ts`](<../../../lib/admin/request-race-guard.ts>)
- [`lib/admin/retired-activation.ts`](<../../../lib/admin/retired-activation.ts>)
- [`lib/admin/settings-schema.ts`](<../../../lib/admin/settings-schema.ts>)
- [`lib/admin/trusted-origin.ts`](<../../../lib/admin/trusted-origin.ts>)
- [`lib/admin/user-usage-summary.ts`](<../../../lib/admin/user-usage-summary.ts>)
- [`lib/ai-model-secrets.ts`](<../../../lib/ai-model-secrets.ts>)
- [`lib/ai-model-settings.ts`](<../../../lib/ai-model-settings.ts>)
- [`lib/ai-provider.ts`](<../../../lib/ai-provider.ts>)
- [`lib/ai-usage.ts`](<../../../lib/ai-usage.ts>)
- [`lib/ai-writing-question-bank.ts`](<../../../lib/ai-writing-question-bank.ts>)
- [`lib/ai.ts`](<../../../lib/ai.ts>)
- [`lib/api/client.ts`](<../../../lib/api/client.ts>)
- [`lib/api-observability.ts`](<../../../lib/api-observability.ts>)
- [`lib/auth/email-otp.ts`](<../../../lib/auth/email-otp.ts>)
- [`lib/auth/email-utils.ts`](<../../../lib/auth/email-utils.ts>)
- [`lib/auth/email-verification.ts`](<../../../lib/auth/email-verification.ts>)
- [`lib/auth/error-messages.ts`](<../../../lib/auth/error-messages.ts>)
- [`lib/auth/otp-constants.ts`](<../../../lib/auth/otp-constants.ts>)
- [`lib/auth/otp-input-model.ts`](<../../../lib/auth/otp-input-model.ts>)
- [`lib/auth/password-recovery-handler.ts`](<../../../lib/auth/password-recovery-handler.ts>)
- [`lib/auth/password-recovery-rate-limit.ts`](<../../../lib/auth/password-recovery-rate-limit.ts>)
- [`lib/auth/password-recovery.ts`](<../../../lib/auth/password-recovery.ts>)
- [`lib/auth/route-access.ts`](<../../../lib/auth/route-access.ts>)
- [`lib/billing/checkout.ts`](<../../../lib/billing/checkout.ts>)
- [`lib/billing/client-navigation.ts`](<../../../lib/billing/client-navigation.ts>)
- [`lib/billing/config.ts`](<../../../lib/billing/config.ts>)
- [`lib/billing/entitlements.ts`](<../../../lib/billing/entitlements.ts>)
- [`lib/billing/essay-review-offer.ts`](<../../../lib/billing/essay-review-offer.ts>)
- [`lib/billing/essay-review.ts`](<../../../lib/billing/essay-review.ts>)
- [`lib/billing/invoices.ts`](<../../../lib/billing/invoices.ts>)
- [`lib/billing/membership.ts`](<../../../lib/billing/membership.ts>)
- [`lib/billing/navigation.ts`](<../../../lib/billing/navigation.ts>)
- [`lib/billing/prepaid.ts`](<../../../lib/billing/prepaid.ts>)
- [`lib/billing/presentation.ts`](<../../../lib/billing/presentation.ts>)
- [`lib/billing/service.ts`](<../../../lib/billing/service.ts>)
- [`lib/billing/stripe.ts`](<../../../lib/billing/stripe.ts>)
- [`lib/billing/trials.ts`](<../../../lib/billing/trials.ts>)
- [`lib/brand.ts`](<../../../lib/brand.ts>)
- [`lib/date-utils.ts`](<../../../lib/date-utils.ts>)
- [`lib/email/brand.ts`](<../../../lib/email/brand.ts>)
- [`lib/email/resend.ts`](<../../../lib/email/resend.ts>)
- [`lib/email/send-register-code.tsx`](<../../../lib/email/send-register-code.tsx>)
- [`lib/env-validation.ts`](<../../../lib/env-validation.ts>)
- [`lib/error-extraction.ts`](<../../../lib/error-extraction.ts>)
- [`lib/error-notebook-client.ts`](<../../../lib/error-notebook-client.ts>)
- [`lib/error-notebook-persistence.ts`](<../../../lib/error-notebook-persistence.ts>)
- [`lib/error-notebook-review.ts`](<../../../lib/error-notebook-review.ts>)
- [`lib/error-notebook-types.ts`](<../../../lib/error-notebook-types.ts>)
- [`lib/error-utils.ts`](<../../../lib/error-utils.ts>)
- [`lib/essay-annotation-schema.ts`](<../../../lib/essay-annotation-schema.ts>)
- [`lib/essay-annotations.ts`](<../../../lib/essay-annotations.ts>)
- [`lib/generated-prompt-history.ts`](<../../../lib/generated-prompt-history.ts>)
- [`lib/grading-performance.ts`](<../../../lib/grading-performance.ts>)
- [`lib/http.ts`](<../../../lib/http.ts>)
- [`lib/ielts-derivatives.ts`](<../../../lib/ielts-derivatives.ts>)
- [`lib/ielts-evaluation.ts`](<../../../lib/ielts-evaluation.ts>)
- [`lib/ielts-questions.ts`](<../../../lib/ielts-questions.ts>)
- [`lib/ielts-scoring.ts`](<../../../lib/ielts-scoring.ts>)
- [`lib/learning-analytics.ts`](<../../../lib/learning-analytics.ts>)
- [`lib/legal-agreements.ts`](<../../../lib/legal-agreements.ts>)
- [`lib/legal-content.ts`](<../../../lib/legal-content.ts>)
- [`lib/past-paper-practice.ts`](<../../../lib/past-paper-practice.ts>)
- [`lib/past-paper-readiness.ts`](<../../../lib/past-paper-readiness.ts>)
- [`lib/past-paper-types.ts`](<../../../lib/past-paper-types.ts>)
- [`lib/performance/cache-manager.ts`](<../../../lib/performance/cache-manager.ts>)
- [`lib/performance/prefetch-manager.ts`](<../../../lib/performance/prefetch-manager.ts>)
- [`lib/phone-auth.ts`](<../../../lib/phone-auth.ts>)
- [`lib/privacy-consents-server.ts`](<../../../lib/privacy-consents-server.ts>)
- [`lib/process-schema-v2.ts`](<../../../lib/process-schema-v2.ts>)
- [`lib/public-site.ts`](<../../../lib/public-site.ts>)
- [`lib/question-selection.ts`](<../../../lib/question-selection.ts>)
- [`lib/rate-limit.ts`](<../../../lib/rate-limit.ts>)
- [`lib/recent-error-code.ts`](<../../../lib/recent-error-code.ts>)
- [`lib/server-writing-records.ts`](<../../../lib/server-writing-records.ts>)
- [`lib/study-plan/allocator.ts`](<../../../lib/study-plan/allocator.ts>)
- [`lib/study-plan/config.ts`](<../../../lib/study-plan/config.ts>)
- [`lib/study-plan/criteria.ts`](<../../../lib/study-plan/criteria.ts>)
- [`lib/study-plan/materialize.ts`](<../../../lib/study-plan/materialize.ts>)
- [`lib/study-plan/question-allocation.ts`](<../../../lib/study-plan/question-allocation.ts>)
- [`lib/study-plan/rolling.ts`](<../../../lib/study-plan/rolling.ts>)
- [`lib/study-plan/scheduler.ts`](<../../../lib/study-plan/scheduler.ts>)
- [`lib/study-plan-adjustments.ts`](<../../../lib/study-plan-adjustments.ts>)
- [`lib/study-plan-analysis-refresh.ts`](<../../../lib/study-plan-analysis-refresh.ts>)
- [`lib/study-plan-diagnosis.ts`](<../../../lib/study-plan-diagnosis.ts>)
- [`lib/study-plan-generation.ts`](<../../../lib/study-plan-generation.ts>)
- [`lib/study-plan-live-analysis.ts`](<../../../lib/study-plan-live-analysis.ts>)
- [`lib/study-plan-types.ts`](<../../../lib/study-plan-types.ts>)
- [`lib/study-plan-window.ts`](<../../../lib/study-plan-window.ts>)
- [`lib/study-plan-writing.ts`](<../../../lib/study-plan-writing.ts>)
- [`lib/supabase/browser.ts`](<../../../lib/supabase/browser.ts>)
- [`lib/supabase/env.ts`](<../../../lib/supabase/env.ts>)
- [`lib/supabase/fetch.ts`](<../../../lib/supabase/fetch.ts>)
- [`lib/supabase/middleware.ts`](<../../../lib/supabase/middleware.ts>)
- [`lib/supabase/server.ts`](<../../../lib/supabase/server.ts>)
- [`lib/supabase/service.ts`](<../../../lib/supabase/service.ts>)
- [`lib/support-feedback-schema.ts`](<../../../lib/support-feedback-schema.ts>)
- [`lib/support-feedback.ts`](<../../../lib/support-feedback.ts>)
- [`lib/task1-chart-schema.ts`](<../../../lib/task1-chart-schema.ts>)
- [`lib/task1-fallback-questions.ts`](<../../../lib/task1-fallback-questions.ts>)
- [`lib/uploaded-writing-task-ai.ts`](<../../../lib/uploaded-writing-task-ai.ts>)
- [`lib/uploaded-writing-task.ts`](<../../../lib/uploaded-writing-task.ts>)
- [`lib/user-profile.ts`](<../../../lib/user-profile.ts>)
- [`lib/user-route-cache.ts`](<../../../lib/user-route-cache.ts>)
- [`lib/user-storage.ts`](<../../../lib/user-storage.ts>)
- [`lib/validators/mapSchema.ts`](<../../../lib/validators/mapSchema.ts>)
- [`lib/web-license/access.ts`](<../../../lib/web-license/access.ts>)
- [`lib/web-license/admin-api.ts`](<../../../lib/web-license/admin-api.ts>)
- [`lib/web-license/admin-license-data.ts`](<../../../lib/web-license/admin-license-data.ts>)
- [`lib/web-license/auth.ts`](<../../../lib/web-license/auth.ts>)
- [`lib/web-license/codes.ts`](<../../../lib/web-license/codes.ts>)
- [`lib/web-license/single-flight.ts`](<../../../lib/web-license/single-flight.ts>)
- [`lib/writing-activity.ts`](<../../../lib/writing-activity.ts>)
- [`lib/writing-draft-save.ts`](<../../../lib/writing-draft-save.ts>)
- [`lib/writing-drafts.ts`](<../../../lib/writing-drafts.ts>)
- [`lib/writing-editor-layout.ts`](<../../../lib/writing-editor-layout.ts>)
- [`lib/writing-evaluation.ts`](<../../../lib/writing-evaluation.ts>)
- [`lib/writing-options.ts`](<../../../lib/writing-options.ts>)
- [`lib/writing-prompt-generation.ts`](<../../../lib/writing-prompt-generation.ts>)
- [`lib/writing-question-generation.ts`](<../../../lib/writing-question-generation.ts>)
- [`lib/writing-record-persistence.ts`](<../../../lib/writing-record-persistence.ts>)
- [`lib/writing-record-types.ts`](<../../../lib/writing-record-types.ts>)
- [`lib/writing-records.ts`](<../../../lib/writing-records.ts>)
- [`lib/writing-resources.ts`](<../../../lib/writing-resources.ts>)
- [`lib/writing-session.ts`](<../../../lib/writing-session.ts>)

### stores（1 个）

- [`stores/user-profile-store.tsx`](<../../../stores/user-profile-store.tsx>)

### supabase（81 个）

- [`supabase/config.toml`](<../../../supabase/config.toml>)
- [`supabase/migrations/20260615000100_license_system.sql`](<../../../supabase/migrations/20260615000100_license_system.sql>)
- [`supabase/migrations/20260615052200_admin_update_release_system.sql`](<../../../supabase/migrations/20260615052200_admin_update_release_system.sql>)
- [`supabase/migrations/20260615081240_allow_manual_update_release_records.sql`](<../../../supabase/migrations/20260615081240_allow_manual_update_release_records.sql>)
- [`supabase/migrations/20260615103000_r2_release_and_annotation_records.sql`](<../../../supabase/migrations/20260615103000_r2_release_and_annotation_records.sql>)
- [`supabase/migrations/20260616093000_admin_settings.sql`](<../../../supabase/migrations/20260616093000_admin_settings.sql>)
- [`supabase/migrations/20260616135719_create_support_feedback.sql`](<../../../supabase/migrations/20260616135719_create_support_feedback.sql>)
- [`supabase/migrations/20260616190829_add_support_feedback_priority.sql`](<../../../supabase/migrations/20260616190829_add_support_feedback_priority.sql>)
- [`supabase/migrations/20260617170825_web_auth_license_activation.sql`](<../../../supabase/migrations/20260617170825_web_auth_license_activation.sql>)
- [`supabase/migrations/20260618055858_admin_portal_redesign.sql`](<../../../supabase/migrations/20260618055858_admin_portal_redesign.sql>)
- [`supabase/migrations/20260618093000_email_verification_codes.sql`](<../../../supabase/migrations/20260618093000_email_verification_codes.sql>)
- [`supabase/migrations/20260618103007_reconcile_admin_portal_schema.sql`](<../../../supabase/migrations/20260618103007_reconcile_admin_portal_schema.sql>)
- [`supabase/migrations/20260618122229_fix_license_activation.sql`](<../../../supabase/migrations/20260618122229_fix_license_activation.sql>)
- [`supabase/migrations/20260619232239_account_records_and_agreements.sql`](<../../../supabase/migrations/20260619232239_account_records_and_agreements.sql>)
- [`supabase/migrations/20260620131332_custom_task_uploads_and_phone_profiles.sql`](<../../../supabase/migrations/20260620131332_custom_task_uploads_and_phone_profiles.sql>)
- [`supabase/migrations/20260621040923_automate_uploaded_task_recognition.sql`](<../../../supabase/migrations/20260621040923_automate_uploaded_task_recognition.sql>)
- [`supabase/migrations/20260621100700_draft_limits_and_full_test_drafts.sql`](<../../../supabase/migrations/20260621100700_draft_limits_and_full_test_drafts.sql>)
- [`supabase/migrations/20260623120000_study_plans_and_past_papers.sql`](<../../../supabase/migrations/20260623120000_study_plans_and_past_papers.sql>)
- [`supabase/migrations/20260624120000_exam_sessions_and_recalled_questions.sql`](<../../../supabase/migrations/20260624120000_exam_sessions_and_recalled_questions.sql>)
- [`supabase/migrations/20260624150000_past_paper_admin_editing.sql`](<../../../supabase/migrations/20260624150000_past_paper_admin_editing.sql>)
- [`supabase/migrations/20260624160000_past_paper_ai_classification.sql`](<../../../supabase/migrations/20260624160000_past_paper_ai_classification.sql>)
- [`supabase/migrations/20260628120000_increase_draft_delete_limit.sql`](<../../../supabase/migrations/20260628120000_increase_draft_delete_limit.sql>)
- [`supabase/migrations/20260629120000_admin_audit_logs.sql`](<../../../supabase/migrations/20260629120000_admin_audit_logs.sql>)
- [`supabase/migrations/20260629120000_enhance_study_plans.sql`](<../../../supabase/migrations/20260629120000_enhance_study_plans.sql>)
- [`supabase/migrations/20260629150000_admin_overview_stats.sql`](<../../../supabase/migrations/20260629150000_admin_overview_stats.sql>)
- [`supabase/migrations/20260629160000_restrict_admin_rpc_permissions.sql`](<../../../supabase/migrations/20260629160000_restrict_admin_rpc_permissions.sql>)
- [`supabase/migrations/20260629170000_distributed_rate_limits.sql`](<../../../supabase/migrations/20260629170000_distributed_rate_limits.sql>)
- [`supabase/migrations/20260630120000_clean_map_v1_data.sql`](<../../../supabase/migrations/20260630120000_clean_map_v1_data.sql>)
- [`supabase/migrations/20260630190000_reconcile_study_plan_schema.sql`](<../../../supabase/migrations/20260630190000_reconcile_study_plan_schema.sql>)
- [`supabase/migrations/20260701120000_study_plan_jobs_and_adjustment_points.sql`](<../../../supabase/migrations/20260701120000_study_plan_jobs_and_adjustment_points.sql>)
- [`supabase/migrations/20260701150000_fix_background_plan_save.sql`](<../../../supabase/migrations/20260701150000_fix_background_plan_save.sql>)
- [`supabase/migrations/20260702120000_privacy_consents.sql`](<../../../supabase/migrations/20260702120000_privacy_consents.sql>)
- [`supabase/migrations/20260703120000_question_source_ratio.sql`](<../../../supabase/migrations/20260703120000_question_source_ratio.sql>)
- [`supabase/migrations/20260704120000_question_bank_display_metadata.sql`](<../../../supabase/migrations/20260704120000_question_bank_display_metadata.sql>)
- [`supabase/migrations/20260704120001_backfill_question_display_metadata.sql`](<../../../supabase/migrations/20260704120001_backfill_question_display_metadata.sql>)
- [`supabase/migrations/20260705120000_generation_job_reliability.sql`](<../../../supabase/migrations/20260705120000_generation_job_reliability.sql>)
- [`supabase/migrations/20260706120000_analysis_refresh.sql`](<../../../supabase/migrations/20260706120000_analysis_refresh.sql>)
- [`supabase/migrations/20260707120000_fix_task_type_and_timeout.sql`](<../../../supabase/migrations/20260707120000_fix_task_type_and_timeout.sql>)
- [`supabase/migrations/20260707120000_profile_display_name.sql`](<../../../supabase/migrations/20260707120000_profile_display_name.sql>)
- [`supabase/migrations/20260708120000_past_paper_performance_indexes.sql`](<../../../supabase/migrations/20260708120000_past_paper_performance_indexes.sql>)
- [`supabase/migrations/20260725101841_refine_drafts_plan_quota_and_manual_average.sql`](<../../../supabase/migrations/20260725101841_refine_drafts_plan_quota_and_manual_average.sql>)
- [`supabase/migrations/20260725122513_fix_verified_user_experience_issues.sql`](<../../../supabase/migrations/20260725122513_fix_verified_user_experience_issues.sql>)
- [`supabase/migrations/20260725153201_harden_admin_mutations.sql`](<../../../supabase/migrations/20260725153201_harden_admin_mutations.sql>)
- [`supabase/migrations/20260802095744_navigation_auth_performance.sql`](<../../../supabase/migrations/20260802095744_navigation_auth_performance.sql>)
- [`supabase/migrations/20260802184926_password_recovery_request_limits.sql`](<../../../supabase/migrations/20260802184926_password_recovery_request_limits.sql>)
- [`supabase/migrations/20261024120000_support_feedback_workflow.sql`](<../../../supabase/migrations/20261024120000_support_feedback_workflow.sql>)
- [`supabase/migrations/20261024130000_admin_list_pagination.sql`](<../../../supabase/migrations/20261024130000_admin_list_pagination.sql>)
- [`supabase/migrations/20261025033357_repair_support_feedback_workflow_schema.sql`](<../../../supabase/migrations/20261025033357_repair_support_feedback_workflow_schema.sql>)
- [`supabase/migrations/20261025160805_stripe_subscriptions.sql`](<../../../supabase/migrations/20261025160805_stripe_subscriptions.sql>)
- [`supabase/migrations/20261103194754_stripe_prepaid_memberships.sql`](<../../../supabase/migrations/20261103194754_stripe_prepaid_memberships.sql>)
- [`supabase/migrations/20261103231708_stripe_free_trials.sql`](<../../../supabase/migrations/20261103231708_stripe_free_trials.sql>)
- [`supabase/migrations/20261103233739_preserve_trial_fields_during_rollout.sql`](<../../../supabase/migrations/20261103233739_preserve_trial_fields_during_rollout.sql>)
- [`supabase/migrations/20261104041614_admin_membership_entitlements.sql`](<../../../supabase/migrations/20261104041614_admin_membership_entitlements.sql>)
- [`supabase/migrations/20261104041909_fix_membership_grant_permissions.sql`](<../../../supabase/migrations/20261104041909_fix_membership_grant_permissions.sql>)
- [`supabase/migrations/20261109201950_adaptive_study_planner.sql`](<../../../supabase/migrations/20261109201950_adaptive_study_planner.sql>)
- [`supabase/migrations/20261113053629_ai_writing_question_bank.sql`](<../../../supabase/migrations/20261113053629_ai_writing_question_bank.sql>)
- [`supabase/migrations/20261126002655_correct_australian_travel_table_growth_rates.sql`](<../../../supabase/migrations/20261126002655_correct_australian_travel_table_growth_rates.sql>)
- [`supabase/migrations/20261126013750_protect_learning_data_and_draft_sync.sql`](<../../../supabase/migrations/20261126013750_protect_learning_data_and_draft_sync.sql>)
- [`supabase/migrations/20261126014638_converge_error_notebook_writes.sql`](<../../../supabase/migrations/20261126014638_converge_error_notebook_writes.sql>)
- [`supabase/migrations/20261126015000_classify_nonpayment_membership_grants.sql`](<../../../supabase/migrations/20261126015000_classify_nonpayment_membership_grants.sql>)
- [`supabase/migrations/20261126015240_stabilize_study_plan_generation_and_record_queries.sql`](<../../../supabase/migrations/20261126015240_stabilize_study_plan_generation_and_record_queries.sql>)
- [`supabase/migrations/20261126054527_save_error_review_atomically.sql`](<../../../supabase/migrations/20261126054527_save_error_review_atomically.sql>)
- [`supabase/migrations/20261126175750_deduplicate_error_notebook_issues.sql`](<../../../supabase/migrations/20261126175750_deduplicate_error_notebook_issues.sql>)
- [`supabase/tests/adaptive_study_planner.sql`](<../../../supabase/tests/adaptive_study_planner.sql>)
- [`supabase/tests/ai_writing_question_bank.sql`](<../../../supabase/tests/ai_writing_question_bank.sql>)
- [`supabase/tests/error_notebook_identity.sql`](<../../../supabase/tests/error_notebook_identity.sql>)
- [`supabase/tests/error_notebook_reviews.sql`](<../../../supabase/tests/error_notebook_reviews.sql>)
- [`supabase/tests/learning_data_regressions.sql`](<../../../supabase/tests/learning_data_regressions.sql>)
- [`supabase/tests/license_activation.sql`](<../../../supabase/tests/license_activation.sql>)
- [`supabase/tests/membership_entitlements.sql`](<../../../supabase/tests/membership_entitlements.sql>)
- [`supabase/tests/stripe_free_trials.sql`](<../../../supabase/tests/stripe_free_trials.sql>)
- [`supabase/tests/stripe_prepaid_memberships.sql`](<../../../supabase/tests/stripe_prepaid_memberships.sql>)
- [`supabase/tests/stripe_subscriptions.sql`](<../../../supabase/tests/stripe_subscriptions.sql>)
- [`supabase/verify/admin_portal_schema.sql`](<../../../supabase/verify/admin_portal_schema.sql>)
- [`supabase/verify/deploy_error_notebook.sql`](<../../../supabase/verify/deploy_error_notebook.sql>)
- [`supabase/verify/deploy_fix_background_save.sql`](<../../../supabase/verify/deploy_fix_background_save.sql>)
- [`supabase/verify/deploy_jobs_and_points.sql`](<../../../supabase/verify/deploy_jobs_and_points.sql>)
- [`supabase/verify/deploy_privacy_consents.sql`](<../../../supabase/verify/deploy_privacy_consents.sql>)
- [`supabase/verify/deploy_question_bank_metadata.sql`](<../../../supabase/verify/deploy_question_bank_metadata.sql>)
- [`supabase/verify/repair_migration_20260703120000.sql`](<../../../supabase/verify/repair_migration_20260703120000.sql>)
- [`supabase/verify/verify_question_source_schema.sql`](<../../../supabase/verify/verify_question_source_schema.sql>)

### tests（34 个）

- [`tests/adaptive-study-plan.test.ts`](<../../../tests/adaptive-study-plan.test.ts>)
- [`tests/admin-ai-models.test.ts`](<../../../tests/admin-ai-models.test.ts>)
- [`tests/admin-essay-review-payments.test.ts`](<../../../tests/admin-essay-review-payments.test.ts>)
- [`tests/admin-hardening.test.ts`](<../../../tests/admin-hardening.test.ts>)
- [`tests/admin-membership.test.ts`](<../../../tests/admin-membership.test.ts>)
- [`tests/admin-user-usage-summary.test.ts`](<../../../tests/admin-user-usage-summary.test.ts>)
- [`tests/ai-model-settings.test.ts`](<../../../tests/ai-model-settings.test.ts>)
- [`tests/ai-writing-question-bank.test.ts`](<../../../tests/ai-writing-question-bank.test.ts>)
- [`tests/alias-loader.mjs`](<../../../tests/alias-loader.mjs>)
- [`tests/application-behavior.test.ts`](<../../../tests/application-behavior.test.ts>)
- [`tests/e2e/error-notebook.mjs`](<../../../tests/e2e/error-notebook.mjs>)
- [`tests/e2e/learning-flows.mjs`](<../../../tests/e2e/learning-flows.mjs>)
- [`tests/e2e/public-site.mjs`](<../../../tests/e2e/public-site.mjs>)
- [`tests/error-notebook.test.ts`](<../../../tests/error-notebook.test.ts>)
- [`tests/ielts-domain.test.ts`](<../../../tests/ielts-domain.test.ts>)
- [`tests/license-activation.test.ts`](<../../../tests/license-activation.test.ts>)
- [`tests/map-schema-validation.test.ts`](<../../../tests/map-schema-validation.test.ts>)
- [`tests/member-center.test.ts`](<../../../tests/member-center.test.ts>)
- [`tests/membership-entitlements.test.ts`](<../../../tests/membership-entitlements.test.ts>)
- [`tests/membership-gate.test.ts`](<../../../tests/membership-gate.test.ts>)
- [`tests/online-save-regressions.test.ts`](<../../../tests/online-save-regressions.test.ts>)
- [`tests/password-recovery.test.ts`](<../../../tests/password-recovery.test.ts>)
- [`tests/performance-guards.test.ts`](<../../../tests/performance-guards.test.ts>)
- [`tests/public-home.test.ts`](<../../../tests/public-home.test.ts>)
- [`tests/stripe-billing.test.ts`](<../../../tests/stripe-billing.test.ts>)
- [`tests/supabase-env.test.ts`](<../../../tests/supabase-env.test.ts>)
- [`tests/support-feedback.test.ts`](<../../../tests/support-feedback.test.ts>)
- [`tests/task1-responsive-layout.test.ts`](<../../../tests/task1-responsive-layout.test.ts>)
- [`tests/trial-access.test.ts`](<../../../tests/trial-access.test.ts>)
- [`tests/user-data-isolation.test.ts`](<../../../tests/user-data-isolation.test.ts>)
- [`tests/user-learning-regressions.test.ts`](<../../../tests/user-learning-regressions.test.ts>)
- [`tests/verified-fixes.test.ts`](<../../../tests/verified-fixes.test.ts>)
- [`tests/writing-drafts.test.ts`](<../../../tests/writing-drafts.test.ts>)
- [`tests/writing-evaluation.test.ts`](<../../../tests/writing-evaluation.test.ts>)

### scripts（7 个）

- [`scripts/check-admin-schema-migration.mjs`](<../../../scripts/check-admin-schema-migration.mjs>)
- [`scripts/check-no-legacy-map.mjs`](<../../../scripts/check-no-legacy-map.mjs>)
- [`scripts/import-task1-questions.mjs`](<../../../scripts/import-task1-questions.mjs>)
- [`scripts/listen-stripe.mjs`](<../../../scripts/listen-stripe.mjs>)
- [`scripts/setup-stripe.mjs`](<../../../scripts/setup-stripe.mjs>)
- [`scripts/verify-ai-models.mjs`](<../../../scripts/verify-ai-models.mjs>)
- [`scripts/verify-license-activation.mjs`](<../../../scripts/verify-license-activation.mjs>)

### emails（4 个）

- [`emails/AuthCodeEmailLayout.tsx`](<../../../emails/AuthCodeEmailLayout.tsx>)
- [`emails/PasswordRecoveryCodeEmail.tsx`](<../../../emails/PasswordRecoveryCodeEmail.tsx>)
- [`emails/RegisterVerificationEmail.tsx`](<../../../emails/RegisterVerificationEmail.tsx>)
- [`emails/WelcomeEmail.tsx`](<../../../emails/WelcomeEmail.tsx>)

### public（31 个）

- [`public/brand/kongyumeng-app-icon-20260725.png`](<../../../public/brand/kongyumeng-app-icon-20260725.png>)
- [`public/brand/kongyumeng-apple-icon-20260725.png`](<../../../public/brand/kongyumeng-apple-icon-20260725.png>)
- [`public/brand/kongyumeng-logo-128.webp`](<../../../public/brand/kongyumeng-logo-128.webp>)
- [`public/brand/kongyumeng-logo-256.webp`](<../../../public/brand/kongyumeng-logo-256.webp>)
- [`public/brand/kongyumeng-logo-512.webp`](<../../../public/brand/kongyumeng-logo-512.webp>)
- [`public/brand/kongyumeng-logo-64.webp`](<../../../public/brand/kongyumeng-logo-64.webp>)
- [`public/brand/kongyumeng-logo-original.jpg`](<../../../public/brand/kongyumeng-logo-original.jpg>)
- [`public/brand/kongyumeng-logo.png`](<../../../public/brand/kongyumeng-logo.png>)
- [`public/brand/kongyumeng-tab-icon-20260725-v2.png`](<../../../public/brand/kongyumeng-tab-icon-20260725-v2.png>)
- [`public/brand/writing-home-og.jpg`](<../../../public/brand/writing-home-og.jpg>)
- [`public/brand/writing-membership.png`](<../../../public/brand/writing-membership.png>)
- [`public/brand/writing-membership.svg`](<../../../public/brand/writing-membership.svg>)
- [`public/favicon.ico`](<../../../public/favicon.ico>)
- [`public/fonts/inter-400.ttf`](<../../../public/fonts/inter-400.ttf>)
- [`public/fonts/inter-400.woff2`](<../../../public/fonts/inter-400.woff2>)
- [`public/fonts/inter-500.ttf`](<../../../public/fonts/inter-500.ttf>)
- [`public/fonts/inter-500.woff2`](<../../../public/fonts/inter-500.woff2>)
- [`public/fonts/inter-600.ttf`](<../../../public/fonts/inter-600.ttf>)
- [`public/fonts/inter-600.woff2`](<../../../public/fonts/inter-600.woff2>)
- [`public/fonts/inter-700.ttf`](<../../../public/fonts/inter-700.ttf>)
- [`public/fonts/inter-700.woff2`](<../../../public/fonts/inter-700.woff2>)
- [`public/fonts/material-symbols-outlined-400.ttf`](<../../../public/fonts/material-symbols-outlined-400.ttf>)
- [`public/fonts/material-symbols-outlined-400.woff2`](<../../../public/fonts/material-symbols-outlined-400.woff2>)
- [`public/ielts/task1-bar-energy.svg`](<../../../public/ielts/task1-bar-energy.svg>)
- [`public/ielts/task1-line-remote-work.svg`](<../../../public/ielts/task1-line-remote-work.svg>)
- [`public/ielts/task1-map-harbour.svg`](<../../../public/ielts/task1-map-harbour.svg>)
- [`public/ielts/task1-process-water.svg`](<../../../public/ielts/task1-process-water.svg>)
- [`public/ielts/task1-table-commute.svg`](<../../../public/ielts/task1-table-commute.svg>)
- [`public/logo.svg`](<../../../public/logo.svg>)
- [`public/previews/writing-editor.webp`](<../../../public/previews/writing-editor.webp>)
- [`public/previews/writing-feedback.webp`](<../../../public/previews/writing-feedback.webp>)
