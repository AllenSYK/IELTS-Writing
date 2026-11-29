# 10C V2 · UI 迁移交付

从隔离 Preview 已知 Git 树建立独立工作树，避免与原目录中的未提交业务和图表改动混提交。

| 范围 | 交付 |
| --- | --- |
| 公共基础 | 语义颜色与尺寸、Panel、Badge、Radio、SVG 图标、UsageIndicator、Calendar、Dialog、Drawer，以及共享字段和主要操作。 |
| 写作 | 内容尺寸确认窗、失败可重试、轻量计时和加载、输入反馈。 |
| 批改 | Overall 一位小数、四项评分列、报告 Tab、桌面锚定和手机详情批注。 |
| 会员 | 会员同行额度、合并历史账单、三档真实价格及可用付款方式。 |
| 其他页面 | 公开与认证、历史、真题、学习、支持、法律、错误边界与后台接入共享主要控件。 |

评分、BKT、能力画像、推荐、排程、额度与成本、付款、数据库和 API 沿用原实现。Task 1 绘制、原始生成及协议单独核对。生产部署、正式收费、生产写入均未执行。隔离 Preview 以部署记录和完整 Git SHA 核对，Stripe 托管收银台使用自身能力。

[旧 UI 审计](UI-LEGACY-AUDIT.md) · [组件尺寸](COMPONENT-SIZING.md) · [对齐](ALIGNMENT-AUDIT.md) · [弹窗回归](DIALOG-REGRESSION.md) · [视觉验收](UI-VISUAL-ACCEPTANCE.md)

## 本模块文件清单

- 修改 `app/admin.css`
- 修改 `app/admin/AdminOverviewClient.tsx`
- 修改 `app/admin/bindings/AdminBindingsClient.tsx`
- 修改 `app/admin/error.tsx`
- 修改 `app/admin/feedback/AdminFeedbackClient.tsx`
- 修改 `app/admin/licenses/AdminLicensesClient.tsx`
- 修改 `app/admin/login/AdminLoginClient.tsx`
- 修改 `app/admin/memberships/AdminMembershipsClient.tsx`
- 修改 `app/admin/memberships/page.tsx`
- 修改 `app/admin/memberships/payments/MembershipPaymentsAdmin.tsx`
- 修改 `app/admin/models/AdminModelsClient.tsx`
- 修改 `app/admin/not-found.tsx`
- 修改 `app/admin/past-papers/AdminPastPapersClient.tsx`
- 修改 `app/admin/past-papers/[id]/edit/AdminPastPaperEditClient.tsx`
- 修改 `app/admin/past-papers/features/FeatureReview.tsx`
- 修改 `app/admin/past-papers/intake/QuestionBankIntake.tsx`
- 修改 `app/admin/past-papers/intake/page.tsx`
- 修改 `app/admin/settings/AdminSettingsClient.tsx`
- 修改 `app/admin/users/AdminUsersClient.tsx`
- 修改 `app/analytics/page.tsx`
- 修改 `app/dashboard/LogoutButton.tsx`
- 修改 `app/design-system/ComponentPreview.tsx`
- 修改 `app/error.tsx`
- 修改 `app/forgot-password/page.tsx`
- 修改 `app/global-error.tsx`
- 修改 `app/globals.css`
- 修改 `app/history/page.tsx`
- 删除 `app/home.module.css`
- 修改 `app/ielts/past-papers/page.tsx`
- 修改 `app/login/page.tsx`
- 修改 `app/not-found.tsx`
- 修改 `app/practice/page.tsx`
- 修改 `app/practice/upload/page.tsx`
- 修改 `app/pricing/essay-review/essay-review.css`
- 修改 `app/pricing/essay-review/page.tsx`
- 修改 `app/pricing/page.tsx`
- 修改 `app/pricing/pricing.css`
- 修改 `app/privacy/page.tsx`
- 修改 `app/register/page.tsx`
- 修改 `app/result/page.tsx`
- 修改 `app/settings/page.tsx`
- 修改 `app/study-plan/errors/ErrorReviewSession.tsx`
- 修改 `app/study-plan/errors/NotebookDetails.tsx`
- 修改 `app/study-plan/errors/notebook.module.css`
- 修改 `app/study-plan/errors/page.tsx`
- 修改 `app/study-plan/errors/skills/SkillWorkspace.tsx`
- 修改 `app/study-plan/page.tsx`
- 修改 `app/styles/design-components.css`
- 修改 `app/styles/design-tokens.css`
- 修改 `app/styles/theme.css`
- 修改 `app/styles/web-audit-refactor.css`
- 修改 `app/styles/workspace.css`
- 修改 `app/support/page.tsx`
- 修改 `app/terms/page.tsx`
- 修改 `app/website.module.css`
- 修改 `app/write/[mode]/page.tsx`
- 修改 `components/adaptive-learning/Workspace.tsx`
- 修改 `components/adaptive-learning/workspace.module.css`
- 修改 `components/admin/AdminHeader.tsx`
- 修改 `components/admin/AdminLayoutClient.tsx`
- 修改 `components/admin/AdminSidebar.tsx`
- 修改 `components/admin/AdminUI.tsx`
- 修改 `components/analytics/GoalStatusPanel.tsx`
- 修改 `components/analytics/IeltsRadarChart.tsx`
- 修改 `components/analytics/PracticePlan.tsx`
- 修改 `components/app-ui.tsx`
- 修改 `components/auth/AgreementConsent.tsx`
- 修改 `components/auth/AuthSubmitButton.tsx`
- 修改 `components/auth/OtpCodeInput.tsx`
- 修改 `components/auth/PhoneOtpForm.tsx`
- 删除 `components/billing/BillingClient.tsx`
- 修改 `components/billing/BillingRecords.tsx`
- 删除 `components/billing/MembershipAccessPrompt.tsx`
- 修改 `components/billing/MembershipCenter.tsx`
- 修改 `components/billing/MembershipInvitations.tsx`
- 修改 `components/billing/MembershipPurchase.tsx`
- 删除 `components/billing/PricingMotion.tsx`
- 删除 `components/billing/TrialChoices.tsx`
- 删除 `components/billing/membership-purchase.css`
- 修改 `components/billing/membership-v2.module.css`
- 修改 `components/dashboard/AccountSettings.tsx`
- 修改 `components/evaluation/AnnotationDialog.tsx`
- 修改 `components/evaluation/ReportErrorCollection.tsx`
- 修改 `components/evaluation/ScoreSummary.tsx`
- 修改 `components/evaluation/report.module.css`
- 修改 `components/interaction-system.tsx`
- 修改 `components/layout/Sidebar.tsx`
- 修改 `components/layout/SidebarQuota.tsx`
- 修改 `components/layout/sidebar-quota.module.css`
- 修改 `components/loading/PageSkeleton.tsx`
- 修改 `components/practice/DraftManager.tsx`
- 修改 `components/practice/UploadedTaskPanel.tsx`
- 修改 `components/practice/WritingModeSelector.tsx`
- 修改 `components/practice/practice.module.css`
- 修改 `components/study-plan/MonthCalendar.tsx`
- 修改 `components/study-plan/StudyPlanDialogs.tsx`
- 修改 `components/study-plan/styles.ts`
- 修改 `components/support/FaqDialog.tsx`
- 修改 `components/support/MyFeedbackList.tsx`
- 新增 `components/ui/AnchoredPopover.tsx`
- 修改 `components/ui/controls.tsx`
- 修改 `components/ui/overlays.tsx`
- 修改 `components/website/WebsiteDemo.tsx`
- 修改 `components/writing/WritingTextArea.tsx`
- 新增 `docs/refactor-v8/ALIGNMENT-AUDIT.md`
- 新增 `docs/refactor-v8/COMPONENT-SIZING.md`
- 修改 `docs/refactor-v8/DECISIONS.md`
- 修改 `docs/refactor-v8/DESIGN-SYSTEM.md`
- 新增 `docs/refactor-v8/DIALOG-REGRESSION.md`
- 修改 `docs/refactor-v8/PROGRESS.md`
- 修改 `docs/refactor-v8/RELEASE-CHECKLIST.md`
- 新增 `docs/refactor-v8/UI-LEGACY-AUDIT.md`
- 新增 `docs/refactor-v8/UI-MIGRATION-REPORT.md`
- 新增 `docs/refactor-v8/UI-VISUAL-ACCEPTANCE.md`
- 修改 `tests/application-behavior.test.ts`
- 修改 `tests/audit/browser-baseline.mjs`
- 修改 `tests/audit/module03-browser.mjs`
- 修改 `tests/audit/module09-browser.mjs`
- 修改 `tests/audit/module10b-review.mjs`
- 新增 `tests/audit/module10c-browser.mjs`
- 修改 `tests/e2e/learning-flows.mjs`
- 修改 `tests/performance-guards.test.ts`
- 修改 `tests/writing-drafts.test.ts`
- 修改 `tests/e2e/public-site.mjs`
