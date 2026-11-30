# Module 10C V5 · 焦点审计

| 旧版证据 | 触发原因 | V5-A 验收 |
| --- | --- | --- |
| 真题筛选控件 | 通用 `.ds-field:focus` 改写边界色，浏览器可在点击文本框后判定 `:focus-visible` | 内部作用域保持输入基础边框，鼠标点按搜索框时背景、边框、轮廓和阴影实测一致 |
| 写作练习确认弹窗 | 原生 `showModal()` 自动移动焦点 | 点击时焦点保留在取消操作且无外框；键盘启动时仍显示 2px 指示，Esc 返回触发点 |
| 组件预览关闭按钮 | 点击打开后浏览器程序化移动焦点 | 点按打开与关闭验证通过。Chromium 强制颜色下用系统色显示键盘位置 |
| 正式写作编辑器及字数不足确认 | 旧 `.editor-textarea.ds-field:focus` 切换背景，`:focus-visible` 附加左侧阴影 | V5-B 随正式写作外围整改 |
| 内部批改总评与原文批注 | 原生对话框与锚定弹层各自处理初始焦点 | V5-F 随报告验收 |

输入方式记录在内页主体元素上。键盘 Tab 进入工作区时会恢复焦点样式，文字输入与输入法保持原有事件。弹窗由原生 `dialog` 管理层级与键盘焦点。原生关闭事件异步派发。工作台回退处理只在焦点仍停在关闭前的位置、弹窗或页面主体时运行，避免覆盖用户随后按 Tab 获得的焦点。Chromium 生产模式覆盖这段连续操作，WebKit 验证触屏打开后可恢复触发点。首页依赖当前的独立焦点保护。


## 2026-11-30 · Antigravity 接管全站焦点纪律收口验收

1. **全局指针 vs 键盘输入模态守卫**：
   - 在 `components/layout/AppShell.tsx` 中为非首页内页（严格排除 `pathname === '/'`，保护官网独立焦点体系）维护 `document.documentElement.dataset.appModality = 'pointer' | 'keyboard'`。
   - 任何 `pointerdown` 切换为 `pointer`；任何 `Tab` / 方向键 / `Enter` / `Space` / `Escape` 切换为 `keyboard`。
   - `app/styles/design-components.css` 在 `:root[data-app-modality="pointer"]` 下统一抑制所有鼠标/触屏点击产生的外轮廓与焦点阴影；键盘 `Tab` 立即恢复 `2px solid var(--ds-focus)` 清晰聚焦环；`@media (forced-colors: active)` 下保留 `Highlight` 系统高对比度轮廓。
2. **作文编辑器零变色、零棕色内线**：
   - 修复 `app/globals.css` 中 `.editor-textarea.ds-field:focus` 与 `:focus-visible`：背景严格保持 `transparent`，`box-shadow: none`，`outline: none`，仅通过标准文本光标提示编辑态。
   - Chromium 实测点击编辑区前后：`backgroundColor` 完全一致、`boxShadow === 'none'`、`outlineStyle === 'none'`。
3. **认证输入与弹窗关闭按钮**：
   - 清除 `.auth-form input:focus` 与 `.auth-input-shell:focus-within` 鼠标点击蓝框/厚阴影，改用柔和边框微调；键盘导航保持清晰可见。
   - Chromium 实测 `/result` 点击打开总体评价弹窗并关闭 `×`：`outlineStyle === 'none'`；随后按 `Tab` 立即切换 `data-app-modality === 'keyboard'` 并恢复清晰聚焦环。
