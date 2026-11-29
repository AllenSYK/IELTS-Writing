# V8 预发布验收

用户已批准现有团队和零新增费用。独立 Supabase 由全空应用目录开始，19 批实际执行 71 个迁移文件，18 组实际托管 SQL 通过。独立 Vercel 项目启用认证保护，本地回环和托管验收证据各自记录。 [托管执行清单](evidence/module10b-hosted-schema.json)

## 配置与归属

| 组件 | 待核实配置 |
| --- | --- |
| Vercel/Supabase | 候选 Git SHA、部署保护、独立项目或测试分支、仅测试回调域。独立值 NEXT_PUBLIC_SUPABASE_URL、公开 anon 或 publishable key、服务端 SUPABASE_SERVICE_ROLE_KEY。构建和运行进程核对同一隔离数据库。 |
| Auth 与邮件 | 测试邮箱和验证码、RESEND_API_KEY、EMAIL_VERIFICATION_SECRET、发送域、站点回跳、管理员身份和同意版本。 |
| 模型 | AI_SETTINGS_ENCRYPTION_KEY、仅服务端受限供应商密钥、AI_ALLOWED_ENDPOINT_ORIGINS、已核验并发布的价格与业务绑定。批准单次及总成本上限。Preview 使用 IELTS_AI_STRICT_QUOTA=true 验证生产失败关闭条件。 |
| 支付 | 授权 test key、对应 STRIPE_ACCOUNT_ID、独立 STRIPE_WEBHOOK_SECRET。启用 MEMBERSHIP_TEST_PAYMENTS 前发布测试目录及测试扫码渠道。STRIPE_ESSAY_REVIEW_TEST_ENABLED 缺省关闭。 |
| 回滚 | 可核验旧 build、隔离旧备份、恢复窗口、扩展 schema 内回滚和权限复验。 |

## 连续旅程

1. 真实测试邮箱注册、验证码、登录及邀请码绑定。两设备核对持久化及账户隔离。
2. 创建真实测试 Checkout 并用测试卡支付。接收签名回调，核对订单、身份、人民币金额、权益起止、双方奖励和额度版本。重复回调不新增权益。
3. 同一账号设置目标、真实受限模型出题、保存作文、批改。记录供应商请求 ID，核对输入/输出和最终计费。核对内部账本、供应商用量、附加费、人民币 FX 与已用余额。
4. 原报告进入错题，完成专项、重复提交、检查首答和 BKT，查看推荐、日历和近 14 天，保存实际 PNG、验证二维码。公告一次且不覆盖正在写作的内容。两浏览器验证反馈与已读。
5. 逐一跟踪管理员真实 API、权限及落库。按历史合同校验旧会员 PDF，复验新 A4 打印图表及分页。整条旅程必须来自同一托管候选。

## 支付进度

| 场景 | 已验证范围 |
| --- | --- |
| CNY Checkout | 真实试验会话、单次价格、币种、同订单重试复用、未支付不履约通过。会话含 card/Link，hCaptcha 请求中断且没有卡输入，实际 Checkout 付款未发生。 |
| 卡、退款与拒付 | 模块 10 单独 PaymentIntent 真实测试扣款、部分和全额退款、拒付。当前 Checkout 同订单的实际履约及后续事件未验证。 |
| 支付宝与微信 | 当前沙箱两者 available=false 且显示偏好 off。管理员核对账户地区、资格、币种和 Dashboard 启用状态后分别实付验证。 |
| 签名、异步、重复、退款、争议 | 本地 [Webhook 单测](../../tests/module08-stripe-webhook.test.ts) 与 [事务 SQL](../../supabase/tests/membership_payments_v2.sql) 有覆盖。真实 Stripe、商家结算、汇率和隔离 SQL 的同单联动待验。 |
| 扫码及 £5 | [运营核验](../../app/admin/memberships/payments/page.tsx) 依靠商户流水、订单号、金额及归属，截图辅助 OCR。£5 保持独立测试开关。 |

## 人工审核和恢复

- 保存部署 ID、候选 Git SHA、环境名称、备份标识、隔离回放及验证时间。先验证旧应用在扩展后 schema 上工作，再切当前候选，随后实际回退验证旧草稿、报告、题库、订单、权益和权限。
- 保留操作截图、录屏及浏览器、屏幕、主题、账户与 API 证据。Claude 同版本 APP、登录后网页、真实 Safari、物理移动设备、系统睡眠及隔夜仍需人工或实机验收。
- 独立测试邮箱、供应商真实计量、旧备份和生产发布另需相应授权。零新增费用环境下使用测试语料、独立 Auth 和默认关闭的正式支付配置。

## 独立环境设置与处置记录

- 新建 Supabase 项目仅有测试账户、合成记录和正式应用 schema。服务端凭据只写入独立项目的 Preview 设置。该项目以 0 新增费用运行，生产不作为测试后端。
- 独立 Vercel 项目启用认证保护。CLI 初次上传把该独立项目目标标记为 production，构建随即取消。后续以 API 显式指定 staging 并验证实际目标，正式项目及域名无关联。
- 真实隔离 Supabase Auth 已为两名合成账号验证口令登录，资料和权益读取通过，匿名任务 RPC 返回 401。它们由测试 Auth 管理方式建立。真实邮件注册、邀请至测试付款到实际模型对账的完整旅程仍须单独验收。
