# 模块 00 · 设计系统现状

当前视觉来源是仓库实际工作树。后续视觉和交互遵循总控指定的 Claude 网页与 APP 参考，保留雅思产品信息架构及 Task 1 锁定范围。 [总控规范](MASTER-SPEC.md) [Task 1 保护](TASK1-PROTECTION.md)

| 范围 | 当前来源 |
| --- | --- |
| 色彩、表面与角色 | `app/globals.css` 的 `--surface*`、`--on-surface*`、`--outline*`、焦点和品牌变量，配合主题类和响应式规则 |
| 字体和图标 | 本地 Inter、Material Symbols、Lucide；后台和公共内容另有局部字号、间距和排列规则 |
| 全局组件 | `app-ui` 的 GlassPanel、MaterialIcon 等，交互系统管理 toast、全局搜索和快捷键。AppShell 确定侧栏、头部、全屏和正文滚动 |
| 弹层 | `CenteredDialog` 使用原生 `showModal`、命名与 cancel，`useNativeModal` 对旧浏览器补处理 backdrop。移动侧栏和部分业务组件有独立策略 |
| 模块样式 | 官网 `home.module.css`、错题本 CSS Module、`app/styles/` 的全局覆盖、后台 `admin.css`、定价及会员样式 |
| 当前验收 | 官网检查 1440、768、390、320 宽度，覆盖关闭 JS、键盘跳过链接、主题、动画暂停。错题 E2E 覆盖 390 宽度。Task 1 有桌面/移动图像和滚动范围样本。 |

后续设计验收检查键盘焦点、对话框关闭和返回焦点、移动视口、主题及无障碍名称。浏览器结果与不同层的样式来源见 [架构](ARCHITECTURE.md) 和 [测试矩阵](TEST-MATRIX.md)。
