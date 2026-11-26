# 支付宝单次会员开通（2026-11-06）

## 方案与原因

用户确认同时保留两种人民币会员方案：

| 方案 | 价格 | 续费方式 |
| --- | --- | --- |
| 单次开通30天 | CNY 19.99 | 到期手动再次购买，不自动续费 |
| 月度写作会员 | CNY 19.99 / 月 | 自动续费，可取消下一期 |

正式 Stripe 账户 `acct_1UUWeyIZyGc3gMiy` 的默认支付配置中，支付宝已经为 `available=true`、`display_preference=on`。此前用户进入的是 `mode=subscription` 的收银台，仅返回 `card` 和 `link`。支付宝用于 Checkout 订阅或保存供未来扣款，需要另外申请支付宝自动续费权限，参见 [Stripe 支付宝说明](https://docs.stripe.com/payments/alipay#recurring-payments)。普通支付宝开通可以先用于现有的 `mode=payment` 单次付款功能。

## 发布

- Vercel 项目：`allensyks-projects/ielts-writing`，`prj_OK3wG8WNwuRj3bLgj4WkHwNWivk1`。
- Production 新增 Config 变量 `STRIPE_PREPAID_ENABLED=true`。单次方案仍由服务端固定金额与30天期限；原有订阅配置继续使用。
- 从当前正式部署 `dpl_HfFmTSse6wGfDEYXLmBTFAjHdLSy` 的源文件重新构建，无需上传本地工作区的其他改动。
- 新正式构建：`dpl_5HQZxstUzs3c11yRGWJZbtv5jggo`，先通过 `autoAssignCustomDomains=false` 暂存并验证，再推广到正式域名。
- 已核对 `www.ieltswriting.online` 指向该部署。地址：[会员中心](https://www.ieltswriting.online/billing)。

## 验证

- 现有支付回归测试39项通过，覆盖单次付款、订阅、条款确认、固定金额、未付款无权益、幂等、异步事件和切换方案。
- 新部署的已登录状态接口同时返回 CNY 1999 / 30天单次方案和 CNY 1999 / 月订阅方案，`testMode=false`。
- 暂存版单次 Checkout 的 `mode=payment`、金额 CNY 1999、价格类型 `one_time`、`subscription=null`，可用方式包含 `alipay`。
- 浏览器实际确认单次收银台显示“支付宝”“30天写作会员”“¥19.99”和“不自动续费”。
- 原有订阅 Checkout 继续为 `mode=subscription`，价格为 CNY 1999 / 月；切换方案仅关闭临时账号旧的未付款会话。未付款不授予会员权益，也没有生成账单。
- 正式域名登录、状态接口和新单次 Checkout 均通过验证，正式新订单包含 `alipay`。
- 新部署的 error / fatal 日志查询未返回记录。
- 全程没有提交支付、填写银行卡或支付宝授权；验证不代表真实扣款与到账验收。

发布与验证证据保存在被 Git 忽略的 `.logs/alipay-enablement-staged-deployment.json`、`.logs/alipay-enablement-promotion.json` 和 `.logs/alipay-enablement-verification.json`。临时账号、会话与客户的清理结果以验证文件的 `cleanup` 字段为准。

此前 [钱包接入记录](stripe-wallets-setup-2026-11-03.md) 中人民币单次方案“默认关闭、等待支付宝开通”的状态由本次记录更新。未开通的支付方式仍由 Stripe 动态筛选，英镑 PayPal 单次方案未开启。
