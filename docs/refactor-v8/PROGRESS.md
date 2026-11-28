# 重构进度

## 2026-11-28 · 总控规范落库完成

- 本次交付包括总控规范、仓库开工入口、原版 `modern-web-guidance` 技能说明、算法与数据协议索引及决策记录。模块 00–10 等待用户指定后逐项开始。
- 核实远端为 `AllenSYK/IELTS-Writing`。以本地实际分支 `codex/fix-online-save-feedback` 的 `8cde2d7` 为起点创建 `codex/ielts-writing-2-refactor`。生产使用的提交和数据库迁移状态待核验。
- 锁文件与本地安装版本一致，Next.js 16.2.9、React 19.2.7、TypeScript 5.9.3、Supabase JS 2.108.1、Supabase SSR 0.12.0、Recharts 3.8.1。
- 当前工作区的 `npm run ci` 通过旧地图协议检查、类型检查和 323 项测试，ESLint 报告 0 个错误和 4 条已有警告。测试覆盖现有 Task 1 布局、地图校验、题目与评分逻辑等。Task 1 改动来自初始化前的工作区，原样保留。
- 浏览器图表回归、真实数据库集成测试、付费 AI 调用和真实支付测试本次未执行。业务代码、API、迁移和算法参数均未更改。生产部署和推送均未执行。

后续模块记录范围、状态、提交、验证证据、回归结果、依赖与风险。跨模块事项同步登记至 [DECISIONS.md](DECISIONS.md)。
