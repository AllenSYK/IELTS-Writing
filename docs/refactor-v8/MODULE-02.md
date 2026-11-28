# 模块 02 · AI Gateway、模型配置中心与成本账本

## 交付

| 范围 | 入口 |
| --- | --- |
| 管理界面与旧配置 | [模型管理页](../../app/admin/models/GatewayModelsPanel.tsx) [管理员 API](../../app/api/admin/models/gateway/route.ts) [既有设置兼容](../../lib/admin/ai-models-handler.ts) |
| 执行、储存和安全 | [服务入口](../../lib/ai-provider.ts) [身份和调用结算](../../lib/ai-gateway.ts) [端点验证与固定地址](../../lib/ai-endpoint.ts) [SQL 迁移](../../supabase/migrations/20261128093718_ai_gateway_usage_ledger.sql) |
| 新业务接口 | [能力证据](../../app/api/ai/ability-evidence/route.ts) [付款凭证识别](../../app/api/admin/models/receipt-ocr/route.ts) |
| 业务接入 | [批改](../../app/api/ai/evaluate/route.ts) [出题](../../app/api/ai/generate-prompt/route.ts) [OCR](../../app/api/ai/parse-uploaded-writing-task/route.ts) [范文及改写](../../app/api/ai/essay-derivative/route.ts) [后台真题](../../app/api/admin/past-papers/analyze/route.ts) |

每个供应商调用统一执行授权端点检查、超时、适用的输出校验、预留和结算。原始模型响应及作文正文不写成本账本。已缓存题库领用、作文批改及 OCR 按原业务权限复用，只有发出的供应商请求形成成本。个别上游中断时，已写的调用 ID 和预留可在后台按官方用量或账单人工对账。待核实的附加费用使配置总额暂为空。已核实供应商账单金额独立保存。

管理台支持版本草稿、文本流式及图片连接测试、UTC 发布和取消、回滚、业务引用及价格录入。内置公开 HTTPS 端点和授权自定义端点共用同一验证。旧接口继续提供向后兼容。模块 03 读取影子账本推进正式额度，模块 10 执行统一发布。两个旧计划入口使用原有确定性方案，保留原数据库 API。Task 1 的 Prompt、原始图表数据与校验、渲染组件、样式和历史快照继续使用现有实现。出题适配只选择业务模型、传递调用元数据以及遵守该模型的重试上限。 [Supabase Data API 权限](https://supabase.com/docs/guides/api/securing-your-api) [Chat Completions 用量协议](https://developers.openai.com/api/reference/resources/chat)

## 验收与复跑

- `npm run ci` 通过旧地图检查、TypeScript、ESLint 及 329 项测试。保留任务 start 的 `z`、规划刷新 `JobStatus`、上传类型 `_index` 三条既有 lint warning。
- [网关测试](../../tests/ai-gateway.test.ts) 使用无收费的本地 HTTP 流和数据库 RPC 夹具，覆盖随流用量、隐藏凭证、取消、实际失败用量、缺失 usage、重试、业务校验、重复请求和跨账号隔离。
- 在隔离 PGlite 0.6.1 执行原有审计迁移、网关迁移及 [账本 SQL 断言](../../supabase/tests/ai_gateway_ledger.sql)。覆盖权限、版本与生效、撤回及回滚、不同模型价格、供应商调用去重、配置总额和账单金额、同业务汇总及缺失 usage。该实例只提供这两份迁移的依赖对象。
- 在无环境文件的临时副本用 [测试矩阵](TEST-MATRIX.md#复跑浏览器基线) 的回环环境构建。依次运行 `node tests/audit/module02-browser.mjs` 和 `AUDIT_PUBLIC_SMOKE=1 node tests/audit/browser-baseline.mjs <输出目录> <基线截图目录>`。浏览器对比 30 张图逐字节一致。管理页在 1440px 走完草稿到回滚并核验权限，390px 未出现正文横向溢出。 [机器证据](evidence/module02-verification.json)

- `npm run test:e2e` 与 `npm run test:e2e:notebook` 均通过。纯提交候选另行通过 TypeScript 和 63 项网关、管理、IELTS 相关测试。浏览器静态产物扫描未发现服务端主密钥名称、加密字段、加密函数或 service role 密钥名称。

## 剩余验收

- 工作区既有未跟踪的错题练习端点和自适应学习题目装配已经接入调用身份与业务绑定。该两处及题库、错题端到端测试的夹具调整需在其原始文件被纳入 Git 后随对应文件提交。独立提交基于当前已跟踪版本。
- 尚未在完整 Supabase 栈从全量历史迁移重放，尚未接触供应商真实收费、账单或真实支付。对账由管理员核对官方用量或账单资料。老配置切换到版本模型时，需要已有服务端独立加密密钥、可靠的调用时价格和所需端点授权。
