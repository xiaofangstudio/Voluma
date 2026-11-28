# Voluma 1.1.0 发布说明

> 小方工作室 · Papyra 办公套件之一 · 2026-11-28

1.1.0 补齐双页阅读的封面规则，以及把 PDF 文字层导出成纯文本。

## 新增

- **封面单页**：双页对开默认把第 1 页单独显示，之后 `2–3`、`4–5` 成对；开关状态写 `voluma:coverSingle`，下次打开沿用。关闭后按 `1–2`、`3–4` 成对。
- **导出纯文本**：工具栏「导出纯文本」或 `Ctrl+Shift+E`，按页读取文字层，页间空一行，写出标准 `.txt`。
- 扫描版没有文字层时明确提示，不写空文件；浏览器预览模式同样明确提示不可用。

## 兼容

- 文件名默认取当前 PDF 名，保存对话框只允许 `.txt`，不产生自造后缀。
- 封面单页只影响双页视图；单页视图、缩放、搜索、打印、合并拆分等既有功能不变。

## 验收

- `npm run build` PASS（58 modules）；`cargo check` PASS。
- `scripts/e2e-cover-text.mjs` PASS：封面 1 页、关闭后 1–2、下一屏 2–3、回到封面。
- 5 页样本导出 1,168 字符 / 1,168 B，保留分页阅读顺序；截图 `review-features/voluma-cover-text.png`。

## 文件

- `Voluma.exe`：Windows x64 发布件
- `Voluma_1.1.0_x64-setup.exe`：NSIS 安装包
- `Voluma-1.1.0-portable-win64.zip`：便携包（exe + LICENSE）

未签名。Windows SmartScreen 首次运行可能提示。
