# 模块 00 · 当前架构

审计日期为 2026-11-28。审计起点为 `codex/ielts-writing-2-refactor` 的 `d0839299a55a3154f1035972bc32060e97642093`。远端 `AllenSYK/IELTS-Writing` 的 HEAD 和 main 均为 `85115a71ae74352c1450b4ba559479d0316c1ea6`，与本分支相差八个本地提交。运行验证使用模块开工时的工作树，其中有 244 个 Git 状态条目，暂存区为空。源码逐层盘点包括 42 个页面、95 个 API 路由和框架约定入口。线上基线来自独立只读核对。详见 [源码清单](evidence/source-inventory.md)、[数据库基线](DATABASE-BASELINE.md)。

```mermaid
flowchart LR
    Browser["官网、用户工作区、后台"] --> Gate["Next.js Proxy · 会话与会员路由"]
    Gate --> Pages["App Router · 页面与布局"]
    Pages --> Providers["UserSessionProvider · SWR · 主题与导航"]
    Providers --> Internal["Route Handlers · 校验、归属、权限"]
    Pages --> Server["服务端页面读取"]
    Internal --> Server
    Server --> Database["Supabase Auth、Postgres 与 Storage"]
    Server --> AI["AI completion · 出题、评分、OCR、错题"]
    Server --> Payments["Stripe Checkout、Portal 与订单"]
    Server --> Email["Resend 邮件 · Supabase Auth"]
    Payments --> Webhook["Webhook · 签名与事件去重"]
    Webhook --> Database
    Internal --> Jobs["规划生成、分析刷新与滚动更新"]
    Jobs --> Database
```

## 页面、样式与状态

| 层 | 当前入口与行为 |
| --- | --- |
| 根布局 | `app/layout.tsx` 获取 SSR 初始用户并加载字体、全局样式、结构化数据与 `AppRuntime`。官网和认证使用独立布局，会员工作区由 `AppShell` 判断路由和全屏模式。 |
| 导航 | `Sidebar` 支持侧栏、移动抽屉、选中识别、键盘移动与预取。 `AppHeader` 提供标题、快捷搜索和会员入口。后台有独立布局、导航与数据 Provider。 |
| 主题与 CSS | `app/globals.css` 有设计变量、字体、页面及组件规则。局部样式含 CSS Modules，后台、定价和会员各有样式入口，`app/styles/` 有可跨页面覆盖的规则。当前 11,580 行 CSS，写作工作台 1,871 行。HEAD 对应 11,584 和 1,787 行，远端 main 对应 11,421 和 1,863 行。具体耦合见问题清单。 |
| 弹窗 | `CenteredDialog` 和 `useNativeModal` 使用原生 `dialog`，覆盖练习配置、草稿、批注、支付、隐私与错题。后台和移动导航另有交互实现。 |
| 会话 | SSR、Proxy、`UserSessionProvider`、`web-license/auth` 分别在页面、浏览器和 API 边界处理身份。服务端用 Supabase claims 与账户快照，管理员变更检查可信来源，学习数据 API 另校验跨境同意及归属。 |
| 请求和缓存 | SWR 默认 5 秒去重、关闭焦点自动再验证。历史轻量列表另设 60 秒去重。存在 SWR 内存、路由预取、访问快照 TTL、请求内缓存、本地草稿及在途出题去重。账号切换清理用户缓存。预取管理监听可见性，编辑器在隐藏或离开时保存。 |
| 服务端 | 页面包含服务端读，写入通过 Route Handlers 和共享服务。源码未发现 `use server` 声明。数据库包含触发器、SQL RPC、RLS 及服务角色剥离边界。 |

## 外部调用

- `ai-provider` 解析环境、后台模型覆盖及任务配置，分别处理 streaming 与 non-streaming 的 `/chat/completions`。批改、出题、上传 OCR、改写和错题练习使用独立 Prompt 及校验。学习计划排程与诊断由代码和已保存记录推导，AI 用于分配题目等生成任务。核心公式见 [算法基线](ALGORITHMS.md)。
- `billing` 将订阅、预付、两类试用、管理员授予及历史权益归并到访问判定。Stripe 回调验签，服务层按事件更新本地订单与权益。单次作文服务走独立 Checkout 与人工提交指引。 [会员及支付基线](BASELINE.md#功能基线)
- Supabase service role 仅应在服务端使用。浏览器只消费公开配置。环境变量样本与代码比较包括 `NEXT_PUBLIC_SUPABASE_*`、Resend、AI 提供者、Stripe secret/webhook/价格/开关、管理员会话及 SEO。审计只记录名称和用途。 [环境样本](../../.env.example)
- 构建入口为 `npm run build` 的 Next Webpack，路由在 `next.config.mjs` 配置 CSP、兼容重定向及 noindex。源码无 `.github/workflows`。`.vercelignore` 排除本地凭据及工具状态。Vercel 项目框架为 Next.js，Node 设置为 24.x。生产域名对应伦敦时间 2026-11-28 06:15 创建的 Ready CLI 部署，服务区域为 icn1。部署元数据缺少 Git SHA，生产源码归属仍待确认。 [生产部署记录](https://vercel.com/allensyks-projects/ielts-writing/FCqupSS2hQMt9qm4N3GV15Uuq6fM)

## 实际工具链

Node 22.22.3、npm 10.9.8、Next.js 16.2.9、React 19.2.7、TypeScript 5.9.3、Supabase JS 2.108.1、Supabase SSR 0.12.0、SWR 2.4.1、Recharts 3.8.1、Stripe 23.0.1、Playwright 1.65.1。工作树包含此前的前端、后台、草稿、AI 题库、错题及规划等改动，生产部署信息只能证明线上部署来源。 [锁文件](../../package-lock.json) [验证结果](TEST-MATRIX.md)
