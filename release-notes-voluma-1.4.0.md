# Voluma 1.4.0 发布说明

小方工作室 ｜ Papyra 办公套件 ｜ 2026-11-29

## 新功能：页面裁边（CropBox）

- **两种作用域**：当前页 / 全部页，可随时切换。
- **四边独立边距**：上、右、下、左分别按 pt（PDF 点）设置，范围 0–200；非数字、负数、超上限、裁完不足 18pt 都会被拦截并提示，非法状态下导出按钮禁用。
- **画布即时预览**：调整边距后阅读画布立即按可视区域收窄，不是只在导出时生效。
- **可撤销**：一次打开裁边面板后的连续调整合并为一条完整操作，`Ctrl+Z` 整体回退到裁边前；也可点「恢复整页」。
- **导出新 PDF**：每页写入正确 CropBox，MediaBox 保持原页面尺寸；不改写原文件，导出仍为标准 `.pdf`，不自造后缀。
- **MCP 只读查询**：新增 `voluma_crop_info`，读取某页当前 MediaBox / CropBox（pt 坐标）与旋转角；裁边写能力不通过 MCP 暴露，按会话的预览与导出请在 GUI 内完成。

## 测试与质量

- `npm run build`：61 模块，主包 JS 600.84 kB（gzip 186.90 kB），CSS 58.07 kB（gzip 11.29 kB），pdf.worker 1375.84 kB。
- `cargo test --lib`：30 passed / 0 failed。
- `scripts/e2e-1.4.mjs`：15 PASS / 0 FAIL（单页裁边 → 画布收窄 → 撤销回退 → 全部页裁边 → 导出 → pdf-lib 回读 CropBox 与 MediaBox → 非法输入拦截 → 重开可视区域正确）。
- 31 个既有脚本全部 PASS；`e2e-1.3` 22/0、`e2e-mcp` 0 FAIL。
- 打印对话框用例改为替身验证：拦截 `window.print`，直接驱动打印 DOM 构建与分页路径并断言页数 / 版式；真机手测步骤见 BUILD.md。

## 安装

- 安装包：`Voluma_1.4.0_x64-setup.exe`（NSIS，未签名）。
- 便携包：`Voluma-1.4.0-portable-win64.zip`，解压即用，内含 `Voluma.exe`、`LICENSE`、exe 哈希与本说明。
- 校验值见 `release-1.4.0.sha256`。
