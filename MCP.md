# Voluma MCP

Voluma 自带 MCP，不需要额外安装服务、不联网、不写账号。同一个 `Voluma.exe`：

- 双击：正常打开 PDF 工作台。
- 加 `--mcp`：进入 stdio MCP 服务，由 AI 客户端拉起来用。

## 客户端配置

Claude Desktop / Cursor / 其他支持 stdio MCP 的客户端：

```json
{
  "mcpServers": {
    "voluma": {
      "command": "D:\\20533\\deskbox\\fangwork\\Papyra\\Voluma\\Voluma.exe",
      "args": ["--mcp"]
    }
  }
}
```

把 `command` 换成实际安装路径即可。`env`、`cwd` 都不需要。

## 工具

| 工具 | 作用 | 是否写盘 |
| --- | --- | --- |
| `voluma_pdf_info` | 页数、每页尺寸与旋转、注释数、是否含 AcroForm | 只读 |
| `voluma_extract_pages` | 按 `1-3,5` 或 `[1,2,3]` 提取新 PDF | 写新文件 |
| `voluma_export_clean` | 导出无注释版，保留链接与表单 Widget | 写新文件 |
| `voluma_apply_page_plan` | 原地重排 / 旋转 / 删除 / 插入 PDF 或图片 | 原地写回 |
| `voluma_merge_pdfs` | 按 `inputs` 顺序合并多个 PDF | 写新文件 |
| `voluma_split_pdf` | 按每份页数或自定义区间拆分，输出到指定目录 | 写多个新文件 |
| `voluma_crop_pages` | 四边按毫米内缩裁切，只改 CropBox | 写新文件 |
| `voluma_crop_info` | 只读：读某页当前 MediaBox / CropBox（pt 坐标）与旋转角 | 只读 |
| `voluma_flatten_form` | 把 AcroForm 按当前值展平（含中文矢量） | 写新文件 |
| `voluma_list_bookmarks` | 列出某 PDF 的按页阅读书签（页码 / 名称 / 备注 / 创建时间 / 滚动偏移） | 只读 |
| `voluma_add_bookmark` | 向某 PDF 书签集合追加一条书签，按记录 id 幂等，不触碰 GUI 会话状态 | 写本地书签库 |
| `voluma_export_bookmarks` | 把书签集合导出为 `.json` 或 `.csv` 数据交换文件 | 写新文件 |
| `voluma_search_text` | 只读：全文检索关键词，返回命中页码与上下文片段（不依赖 GUI 会话） | 只读 |
| `voluma_page_rotation` | 只读：读取某页当前 `/Rotate` 角度（0/90/180/270） | 只读 |

所有路径都用本机绝对路径。`voluma_apply_page_plan` 默认 `backup=false`，要留底传 `backup=true`；合并 / 拆分 / 裁切只生成新文件，不碰原件。

裁剪的 `margins` 是视觉方向的上 / 右 / 下 / 左，单位毫米，即使页面有 90° / 180° / 270° 旋转也按用户看到的方向算。拆分默认输出到原文件目录，重名自动加序号，不覆盖已有文件。

`voluma_crop_info` 是只读查询，返回 `mediaBox` / `cropBox`（PDF 坐标 `[x0, y0, x1, y1]`，单位 pt）与 `rotation`；`cropped=true` 表示页面带显式 CropBox。裁边的写能力不在 MCP 暴露：按会话的实时预览、撤销与导出请在 GUI 工作台内完成；需要脚本化写新文件时使用 `voluma_crop_pages`。

`voluma_search_text` 直接解析内容流里的文本片段做大小写不敏感匹配，返回 `{ page, index, snippet }` 列表与 `count`；`maxHits` 默认 50。文本解码以内容流字面量 / 十六进制串为准，复杂 CID 字体下片段可能不完整。`voluma_page_rotation` 返回归一后的旋转角。页面旋转的写能力（会话内即时预览、撤销、按当前页 / 全部页生效）依赖 GUI 会话，不在 MCP 暴露；需要脚本化批量改角时使用 `voluma_apply_page_plan` 的 `rotations` 字段。

## 示例

```json
{"name":"voluma_pdf_info","arguments":{"path":"D:\\书\\样本.pdf"}}
```

```json
{"name":"voluma_extract_pages","arguments":{"path":"D:\\书\\样本.pdf","dest":"D:\\书\\前三页.pdf","pages":"1-3"}}
```

```json
{"name":"voluma_export_clean","arguments":{"path":"D:\\书\\已批注.pdf","dest":"D:\\书\\交出去.pdf"}}
```

```json
{"name":"voluma_apply_page_plan","arguments":{"path":"D:\\书\\样本.pdf","order":[1,3,2,4,5],"rotations":{"1":90}}}
```

```json
{"name":"voluma_merge_pdfs","arguments":{"inputs":["D:\\书\\封面.pdf","D:\\书\\正文.pdf"],"dest":"D:\\书\\合订.pdf"}}
```

```json
{"name":"voluma_split_pdf","arguments":{"path":"D:\\书\\合订.pdf","mode":"chunk","chunk":10,"destDir":"D:\\书\\拆分","prefix":"合订"}}
```

```json
{"name":"voluma_split_pdf","arguments":{"path":"D:\\书\\合订.pdf","mode":"ranges","ranges":["1-3","4-6"],"destDir":"D:\\书\\拆分"}}
```

```json
{"name":"voluma_crop_pages","arguments":{"path":"D:\\书\\扫描件.pdf","dest":"D:\\书\\扫描件-裁切.pdf","margins":{"top":8,"right":8,"bottom":8,"left":8}}}
```

```json
{"name":"voluma_crop_info","arguments":{"path":"D:\\书\\扫描件.pdf","page":1}}
```

```json
{"name":"voluma_flatten_form","arguments":{"path":"D:\\书\\表单.pdf","dest":"D:\\书\\表单-展平.pdf"}}
```

```json
{"name":"voluma_list_bookmarks","arguments":{"path":"D:\\书\\样本.pdf"}}
```

```json
{"name":"voluma_add_bookmark","arguments":{"path":"D:\\书\\样本.pdf","page":3,"name":"第三章开头","note":"重点章节","scrollOffset":120}}
```

```json
{"name":"voluma_export_bookmarks","arguments":{"path":"D:\\书\\样本.pdf","dest":"D:\\书\\样本-bookmarks.json","format":"json"}}
```

```json
{"name":"voluma_search_text","arguments":{"path":"D:\\书\\样本.pdf","query":"第三章","maxHits":20}}
```

```json
{"name":"voluma_page_rotation","arguments":{"path":"D:\\书\\扫描件.pdf","page":1}}
```

## 协议

- JSON-RPC 2.0，一行一个 JSON 对象，UTF-8。
- 支持 `initialize`、`notifications/initialized`、`ping`、`tools/list`、`tools/call`。
- 服务信息：`name=voluma`、`version=1.5.0`。
- 日志只走 stderr，stdout 全部留给协议。

## 边界

- 不提供完整文字提取、OCR、渲染截图：`voluma_search_text` 只做关键词命中与片段截取，不做全文转写；字体映射与完整版面需要 PDF.js，当前工具集不做半成品。
- 不提供 GUI 打印：系统打印必须由用户在桌面里确认。
- 不做路径白名单：MCP 客户端就是本机调用方，按传入的绝对路径读写；不接受 URL、云盘路径。
- 写操作不弹窗、不询问，调用前请先确认目标文件；合并 / 拆分 / 裁切不会覆盖原文件，但会写入调用方指定的新路径。
- 合并与拆分件会清掉目录、PageLabels、AcroForm 等跨页引用，避免原文件的多页结构在新文件里悬空；页面内容、链接与注释保留。
