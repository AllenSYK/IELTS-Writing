# 重构进度

## 2026-11-28 · 总控规范落库完成

- 本次交付包括总控规范、仓库开工入口、原版 `modern-web-guidance` 技能说明、算法与数据协议索引及决策记录。模块 00–10 等待用户指定后逐项开始。
- 核实远端为 `AllenSYK/IELTS-Writing`。以本地实际分支 `codex/fix-online-save-feedback` 的 `8cde2d7` 为起点创建 `codex/ielts-writing-2-refactor`。生产使用的提交和数据库迁移状态待核验。
- 锁文件与本地安装版本一致，Next.js 16.2.9、React 19.2.7、TypeScript 5.9.3、Supabase JS 2.108.1、Supabase SSR 0.12.0、Recharts 3.8.1。
- 当前工作区的 `npm run ci` 通过旧地图协议检查、类型检查和 323 项测试，ESLint 报告 0 个错误和 4 条已有警告。测试覆盖现有 Task 1 布局、地图校验、题目与评分逻辑等。Task 1 改动来自初始化前的工作区，原样保留。
- 浏览器图表回归、真实数据库集成测试、付费 AI 调用和真实支付测试本次未执行。业务代码、API、迁移和算法参数均未更改。生产部署和推送均未执行。

后续模块记录范围、状态、提交、验证证据、回归结果、依赖与风险。跨模块事项同步登记至 [DECISIONS.md](DECISIONS.md)。

## 2026-11-28 · 模块 00 部分完成

- 已交付 [架构](ARCHITECTURE.md)、[业务映射](BASELINE.md)、[数据库](DATABASE-BASELINE.md)、[Task 1 保护](TASK1-PROTECTION.md)、[性能](PERFORMANCE-BASELINE.md)、[测试矩阵](TEST-MATRIX.md)、[问题](ISSUES.md)、[依赖](MODULE-DEPENDENCIES.md)、[设计现状](DESIGN-SYSTEM.md) 和 [发布验收](RELEASE-CHECKLIST.md)。总控仍以已落库规范为准。
- 42 个页面、95 个 API 路由已列入源码索引。生产读取核实 155 条已发布题目、33 条当前可见，3 条未见图表数据的 Academic Task 1 均隐藏，另有 91 条 Task 2 考试日期集中于 1 月 1 日。记录 R01 RPC 授权偏差、R02 迁移版本差异及 R03 PDF 基线缺口。
- 323 项测试、类型检查、两组既有业务 E2E、官网 E2E 和构建通过。Lint 有 4 条已有 warnings。后台静态迁移检查在旧 reveal 断言处失败。Task 1 30 张图复跑一致，浏览器测量覆盖 12 个主要页面、客户端切换与标签页冻结恢复。
- 现有 10 个 SQL 事务脚本因本机缺少可用 Supabase/Docker 仍待运行，PDF 真实原入口和生产 Git SHA 待确认。功能、API、算法和生产数据原样，测试通过的范围见各份证据。仅提交模块 00 文档与测试夹具，生产写入、真实收费、推送和部署均未执行。
- 后续模块等待用户指定。

## 2026-11-28 · 模块 01 部分完成

- 交付语义化主题、共享控件、组件预览、最终导航顺序、请求与会话恢复以及返回状态，细目和复现见 [模块 01 验收](MODULE-01.md)。
- 验证覆盖 CI、构建、Chrome、WebKit、Safari 实机、学习流程、错题流程、公开官网和 Task 1 保护样本。现有数据协议、学习算法、评分、支付规则与生产数据保持原样。
- 同版本 Claude 实际界面校准、物理触屏设备与整机休眠、真实会员用量上限待补。页面局部视觉及剩余依赖在后续模块继续收敛。 [设计系统](DESIGN-SYSTEM.md) [测试矩阵](TEST-MATRIX.md)
