# V8 需求与证据矩阵

“本地”包括候选的单元、回环浏览器或隔离 PostgreSQL。托管和实机需要独立证据。

| 要求 | 源码或测试证据 | 决定和待验 |
| --- | --- | --- |
| P0.1 Git 与完整测试 | [文件和测试名差集](evidence/module10b-git-inventory.json)，[CI 及 E2E scripts](../../package.json)，[测试矩阵](TEST-MATRIX.md) | 开工 365 对 316，差集为 55 条与 6 条。约定源码融合后重新从 Git 安装，针对唯一 SHA 复跑。工作树的历史素材、已有替代设计、旧付款后台和受保护的原始生成差异仍保留在原工作区。 |
| P0.2 迁移、恢复、旧账户与数据 | [逐文件登记和哈希](MIGRATION-RECONCILIATION.md)，[系统目录和 18 组测试](evidence/module10b-replay.json) | 本地空库和旧库冷备升级目录一致，合成旧数据逐值保持。生产备份、托管迁移、云上恢复时间及老应用回滚未完成。 |
| P0.3 RPC 权限和服务依赖 | [API](../../app/api/study-plan/generation-jobs/current/route.ts)，[ACL](../../supabase/migrations/20261129022558_restrict_generation_job_rpc.sql)，[角色回归](../../tests/audit/module10-postgres.mjs) | 生产目录复核有风险，本地通过匿名与普通登录拒绝、本人 RLS 及服务角色。最小修复与回滚等待独立生产授权。 |
| P0.4 老会员、欠缺预算和 PDF | [历史期限迁移](../../supabase/migrations/20261104041614_admin_membership_entitlements.sql)，[候选权限读取](../../lib/web-license/access.ts)，[严格额度](../../lib/ai-gateway.ts)，[五人审批字段](RELEASE-BLOCKERS.md#旧会员逐人审批清单) | 5 个有效权益，全部为现有非新订单权益，具体真实承诺、PDF 和过渡预算待审核。访问资格与新 AI 预算须分别落账。 |
| P0.5 新档位与生命周期 | [订单入口](../../app/api/billing/checkout/route.ts)，[Stripe scope](../../lib/billing/config.ts)，[履约](../../lib/billing/membership-stripe.ts)，[旧订阅 Portal](../../lib/billing/service.ts)，[新条款](../../lib/legal-content.ts) | Pro、Max、Ultra/CNY/一次性 30 天。无新 Free、订阅或试用入口。已有付款政策和旧期限保留。正式新订单仍有沙箱门控。Portal 需历史已关联客户、同模式配置且禁止变更订阅档位。旧积分用于兼容的作业调节，未定位它改变新网关额度的调用。 |
| P0.5 付款、退款、拒付、异步、结算和扫码 | [Webhook](../../app/api/billing/webhook/route.ts)，[Webhook 测试](../../tests/module08-stripe-webhook.test.ts)，[订单权益 SQL](../../supabase/tests/membership_payments_v2.sql)，[运营核验](../../app/admin/memberships/payments/page.tsx)，[沙盒脚本](../../tests/audit/module08-stripe-sandbox.ts) | 局部外部测试与本地 SQL 通过，完整真实 Checkout 付款后的签名、单据和模型调用链未验。分渠道原因和净结算待办见[预发布](STAGING-ACCEPTANCE.md)。 |
| P0.6 Base URL、Key、Model ID、业务绑定、价格、Max Output | [模型管理](../../app/admin/models/GatewayModelsPanel.tsx)，[API](../../app/api/admin/models/gateway/route.ts)，[模型参数与验证](../../lib/ai-gateway-settings.ts)，[账本 SQL](../../supabase/tests/ai_gateway_ledger.sql) | 版本化保存、绑定、发布、回滚与审计均有代码及本地测试。实际模型启用和跨供应商核对待验。 |
| P0.6 P/F/B/R/M/T、档位、奖励和额度 | [运营控件](../../app/admin/models/quota/AdminQuotaPanel.tsx)，[配置协议](../../lib/ai-quota-admin.ts)，[额度 SQL](../../supabase/tests/ai_member_quota.sql)，[操作预留](../../lib/ai-quota-plans.ts) | NUMERIC 成本、最大安全预算、三滚动窗口、周期硬上限、扫码/邀请及异常处理有覆盖。实际批准的预算可能保守低于公式上界。无配置的正式费用调用失败关闭。 |
| P0.6 Gateway 覆盖与对账 | [统一传输](../../lib/ai-provider.ts)，[入口核对](../../lib/ai-gateway-settings.ts)，[严格模式](../../lib/ai-gateway.ts)，[用量/价格与失败测试](../../tests/ai-gateway.test.ts) | 生产网页的评分、题目、OCR、范文、句子及专项走 provider。使用 HTTP 传输的测试或运维脚本不属于应用路由。需托管验证每一用途及供应商结算。 |
| P0.7 独立预发布和回退 | [环境与连续旅程](STAGING-ACCEPTANCE.md) | 用户批准现有免费团队和零新增费用，隔离库已完成迁移与 SQL。已验证无生产资源联接是预览部署门槛，真实模型预算尚待确认。 |
| P1.1 算法源及校准 | [逐公式、函数、实体和测试](FINAL-ALGORITHM-AUDIT.md) | 固定合成回放和源码审核，有真实校准授权及足够历史后再量化教学效果。 |
| P1.2 Task 1 绘制、旧协议、截图和 PDF | [保护区](TASK1-PROTECTION.md)，[地图守卫](../../scripts/check-no-legacy-map.mjs)，[坏协议测试](../../tests/map-schema-validation.test.ts)，[15 组样本](../../tests/audit/task1-fixtures.json)，[页面与 PDF 验证](../../tests/audit/module05-browser.mjs) | 基线工作树与 Git 的保护差异保留。严格写入、旧读和测试例外具有不同证据。真实全细分出题、旧地图显示和旧 PDF 权益尚未全量验收。 |
| P1.3 实际页面、键盘、响应式和动效 | [共享控件](../../components/ui/overlays.tsx)，[应用壳](../../components/layout/AppShell.tsx)，[报告](../../app/result/page.tsx)，[额度](../../components/layout/SidebarQuota.tsx)，[可视采集](../../tests/audit/module10b-review.mjs) | 路径和实际渲染可回看。完整 Claude APP 与已登录网页参照和预发布真实数据待人工走查。分项见下表。 |
| P1.4 性能、恢复和现存警告 | [同条件基线](PERFORMANCE-BASELINE.md)，[回环验证](../../tests/audit/browser-baseline.mjs)，[会话恢复](../../lib/browser-recovery.ts) | 浏览器记录区分 CSP、功能缺陷和代码体积。实机与长闲置未齐。 |
| P1.5 注册至分享，公告、反馈与后台 | [连续旅程](STAGING-ACCEPTANCE.md#连续旅程)，[分段测试](../../tests/audit/module10-browser-suite.mjs)，[学习](../../tests/e2e/learning-flows.mjs)，[错题](../../tests/e2e/error-notebook.mjs) | 可复跑七段回环及两套 E2E。待同一个独立托管账户及数据库实际证明全部步骤。后台逐按钮、跨设备已读、实际扫码及旧 PDF 权益有待托管查看。 |

## 真实页面视觉矩阵

截图用 1440×900 Chrome 桌面及 390×844 的移动视口，按浅/深偏好采集。浏览器截图证明实际页面渲染，业务加载、UI 感知和 Claude 对照的结论按场景独立验收。

| 场景 | 截图及交互走查范围 | 未覆盖 |
| --- | --- | --- |
| 官网、登录、注册、定价、帮助、法律 | [官网回归](../../tests/e2e/public-site.mjs) 与 [模块 09](../../tests/audit/module09-browser.mjs) 改查 SSR、无 JS、键盘和分享。 | 同版本 Claude 参照，真实验证码及实际用户设备。 |
| 写作、真题、上传、完整模考 | [模块 04](../../tests/audit/module04-browser.mjs)、[Task 1](TASK1-PROTECTION.md)；已核对连续写作界面、草稿保存、编辑锁与滚动。 | 所有 AI 子类供应商输出及所有 fallback。 |
| 批改、历史、长评价、Overall、PDF | [模块 05](../../tests/audit/module05-browser.mjs) 核对排版、键盘、原文和长文阅读。 | 旧生产 PDF 入口、旧合同和授权。 |
| 学习规划、动态日历、错题、专项、分析 | [模块 06、07](FINAL-ALGORITHM-AUDIT.md) 和两套页面 E2E 检查状态变化、返回与小屏复习。 | 真实跨账户完整数据、后台停用、浏览器间长期一致性。 |
| 会员中心、悬浮额度、公告、邀请、反馈 | [模块 03 额度](../../tests/audit/module03-browser.mjs)、[模块 08](../../tests/audit/module08-browser.mjs)、[模块 09](../../tests/audit/module09-browser.mjs) 覆盖 hover、tap、Esc、弹出、反馈对话和系统去重。 | 真实 Checkout、系统扫码、确切设计细节与物理设备。 |
| 所有后台页 | [可视采集路径](../../tests/audit/module10b-review.mjs) 与模块 02/04/06/08/09 管理写路径。逐页截图供人工审核。 | 每按钮在真实 Auth、数据库和权限上的动作证据。 |
| 通用 UI | 焦点名和键盘路径、弹窗、侧栏收起/展开由 [模块 01](../../tests/audit/module01-browser.mjs) 验证。人工检查字体、圆角、颜色、间距、对齐、图标、点击反馈、动画和回弹。 | Claude 实物同版本、设备与全网页人工逐项签核。 |
