# 成绩单揭晓动效（AssessmentReveal）与真实批改状态机说明

## 1. 产品美学与物理动效设计

- **视觉统一**：严格复用官网首页暖白画布磨砂层（`#faf9f5` 86% 透明度 + `10px blur`）、纯白纸质封印卡片（`392px -> 440px`、`20px` 圆角、顶部 `3px` 陶土红 `#c6613f` 细标尺）、`Newsreader` 衬线标题与 `tabular-nums` 等宽分数，深色模式自动切换至暖黑 `#181715` / `#24221e` / `#d99272`。
- **弹簧与稳定交互**：
  - 容器入场使用对齐官网弹簧参数的 CSS `linear()` 曲线（对应 `stiffness ≈ 240, damping ≈ 27`）；
  - 浏览器实测中发现外层 `.vessel` 悬浮呼吸会引起内部「取消等待」按钮轻微位移，已立即将呼吸动效下沉至纯装饰徽标 `.crestWrap`，确保容器与交互按钮 100% 物理稳固、首击必中；
  - 完整支持 `@media (prefers-reduced-motion: reduce)`，在减弱动态效果模式下平滑降级为极简淡入。

## 2. 真实批改状态机（`lib/assessment-reveal-state.ts`）

严禁播放“假进度条”或“未拿回结果先伪造分数”，全部状态严格驱动自真实网络请求与落库事件：

```text
idle
 └─(用户点击提交)─▶ submitting ─▶ processing（展示真实已用时秒数 + 静谧扫光 + 可取消）
                      │                 ├─(用户点击取消等待 -> AbortController.abort)─▶ cancelling ─▶ canceled（保留原文，返回编辑区）
                      │                 ├─(网络/额度/超时/模型失败)───────────────────▶ failed（展示真实原因、保留原文、可重试或返回修改）
                      │                 └─(AI 批改返回 + writing_records 持久化成功)──▶ revealing（展开 Overall + 4 维分卡，支持随时点击「立即查看完整报告」）
                      │                                                                  └─(倒计时结束或立即点击)─▶ ready -> router.push(/result?id=...)
```

## 3. 真实业务接入核实（`app/write/[mode]/page.tsx`）

- **单题写作（Task 1 / Task 2）**：替换全部旧静态等待面板，完整接管提交、等待、真实 `AbortController` 取消、错误重试及持久化后揭晓跳转。
- **完整模考（Mock）**：同步接入 `AssessmentReveal`，展示双任务总分及分项状态；对仅一篇成功、一篇失败的真实部分成功场景（`partialFailed: true`），明确展示状态提示而不虚报未批改分项；并修复原 `submitMock` 在 `flushDraftSave()` 后未检查中止信号的并发缺陷。

## 4. 测试与视觉证据

- **单元测试**：`tests/assessment-reveal.test.ts`（3/3 通过，覆盖全部合法与非法状态跃迁、模考双任务摘要及部分失败提示、取消与重试重置）。
- **实时 Chromium 浏览器验收**：
  - **真实取消测试**：点击 `提交作文` -> 等待封印容器出现 -> 点击 `取消等待` -> 出现 `返回写作编辑区` -> 点击返回后验证 175 词作文一字未丢；
  - **完整揭晓与跳转测试**：捕获 `assessment-reveal-processing.png`（等待态）、`assessment-reveal-opened.png`（揭晓 Band 7.0 + TA 7 / CC 7 / LR 7 / GRA 6.5）、完整交互录屏 `assessment-reveal-flow.webm`，点击 `立即查看完整报告` 成功导航至 `/result?id=...`。
