//! Voluma 自带 MCP（Model Context Protocol）stdio 服务。
//!
//! 同一个 `Voluma.exe` 加 `--mcp` 参数即进入本模块，不创建窗口、不读写 GUI 状态；
//! 只通过 stdin / stdout 交换 JSON-RPC。工具全部在本机执行，文件不离开这台电脑。

use lopdf::{Document, Object, ObjectId};
use serde_json::{json, Value};
use std::io::{BufRead, Write};
use std::path::{Path, PathBuf};

const PROTOCOL_FALLBACK: &str = "2024-11-05";

/// 进入 MCP stdio 循环；返回进程退出码。
pub fn run_stdio() -> i32 {
    eprintln!("[voluma-mcp] stdio server ready");
    let stdin = std::io::stdin();
    let mut stdout = std::io::stdout();
    for line in stdin.lock().lines() {
        let line = match line {
            Ok(v) => v,
            Err(e) => {
                eprintln!("[voluma-mcp] read error: {e}");
                return 1;
            }
        };
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let req: Value = match serde_json::from_str(trimmed) {
            Ok(v) => v,
            Err(e) => {
                eprintln!("[voluma-mcp] invalid json: {e}");
                let resp = error_response(Value::Null, -32700, "JSON 解析失败");
                let _ = writeln!(stdout, "{resp}");
                let _ = stdout.flush();
                continue;
            }
        };

        if req.get("method").and_then(Value::as_str) == Some("exit") {
            break;
        }

        let Some(id) = req.get("id").cloned() else {
            // 通知（initialized / cancelled / progress 等）不需要回包。
            continue;
        };
        let method = req.get("method").and_then(Value::as_str).unwrap_or("");
        let params = req.get("params").cloned().unwrap_or(Value::Null);
        let resp = match method {
            "initialize" => initialize_result(id, &params),
            "ping" => json!({ "jsonrpc": "2.0", "id": id, "result": {} }),
            "tools/list" => json!({ "jsonrpc": "2.0", "id": id, "result": { "tools": tool_definitions() } }),
            "tools/call" => {
                let name = params.get("name").and_then(Value::as_str).unwrap_or("");
                let args = params.get("arguments").cloned().unwrap_or_else(|| json!({}));
                tool_result(id, call_tool(name, &args))
            }
            _ => error_response(id, -32601, "不支持的方法"),
        };
        let _ = writeln!(stdout, "{resp}");
        let _ = stdout.flush();
    }
    eprintln!("[voluma-mcp] bye");
    0
}

fn initialize_result(id: Value, params: &Value) -> Value {
    let version = params
        .get("protocolVersion")
        .and_then(Value::as_str)
        .unwrap_or(PROTOCOL_FALLBACK);
    json!({
        "jsonrpc": "2.0",
        "id": id,
        "result": {
            "protocolVersion": version,
            "capabilities": { "tools": { "listChanged": false } },
            "serverInfo": {
                "name": "voluma",
                "title": "Voluma PDF 工作台",
                "version": env!("CARGO_PKG_VERSION")
            },
            "instructions": "Voluma 的本地 PDF 工具。所有路径都是本机绝对路径；合并 / 拆分 / 裁切只生成新文件，不覆盖原件；apply_page_plan 默认不备份，除非 backup=true。"
        }
    })
}

fn error_response(id: Value, code: i64, message: &str) -> Value {
    json!({
        "jsonrpc": "2.0",
        "id": id,
        "error": { "code": code, "message": message }
    })
}

fn tool_result(id: Value, output: Result<Value, String>) -> Value {
    match output {
        Ok(v) => json!({
            "jsonrpc": "2.0",
            "id": id,
            "result": {
                "content": [{ "type": "text", "text": serde_json::to_string_pretty(&v).unwrap_or_default() }],
                "isError": false
            }
        }),
        Err(e) => json!({
            "jsonrpc": "2.0",
            "id": id,
            "result": {
                "content": [{ "type": "text", "text": e }],
                "isError": true
            }
        }),
    }
}

fn call_tool(name: &str, args: &Value) -> Result<Value, String> {
    match name {
        "voluma_pdf_info" => tool_info(args),
        "voluma_extract_pages" => tool_extract(args),
        "voluma_export_clean" => tool_export_clean(args),
        "voluma_apply_page_plan" => tool_apply_plan(args),
        "voluma_merge_pdfs" => tool_merge(args),
        "voluma_split_pdf" => tool_split(args),
        "voluma_crop_pages" => tool_crop(args),
        "voluma_crop_info" => tool_crop_info(args),
        "voluma_flatten_form" => tool_flatten(args),
        "voluma_list_bookmarks" => tool_list_bookmarks(args),
        "voluma_add_bookmark" => tool_add_bookmark(args),
        "voluma_export_bookmarks" => tool_export_bookmarks(args),
        "voluma_search_text" => tool_search_text(args),
        "voluma_page_rotation" => tool_page_rotation(args),
        other => Err(format!("不认识的工具：{other}")),
    }
}

fn tool_definitions() -> Value {
    json!([
        {
            "name": "voluma_pdf_info",
            "description": "读取本机 PDF 元信息：页数、每页尺寸/旋转、注释数量、是否含 AcroForm。只读。",
            "inputSchema": {
                "type": "object",
                "properties": { "path": { "type": "string", "description": "PDF 绝对路径" } },
                "required": ["path"]
            }
        },
        {
            "name": "voluma_extract_pages",
            "description": "把指定页提取成一个新 PDF。pages 支持 \"1-3,5\" 或 [1,2,3]；不会改原文件。",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "path": { "type": "string", "description": "原 PDF 绝对路径" },
                    "dest": { "type": "string", "description": "输出 PDF 绝对路径，不能与原文件相同" },
                    "pages": {
                        "oneOf": [
                            { "type": "string", "description": "如 1-3,5" },
                            { "type": "array", "items": { "type": "integer" } }
                        ]
                    }
                },
                "required": ["path", "dest", "pages"]
            }
        },
        {
            "name": "voluma_export_clean",
            "description": "导出不含注释的干净版 PDF：删除高亮/便签等注释，保留链接与表单 Widget。dest 省略时生成 <原名>-clean.pdf。",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "path": { "type": "string", "description": "原 PDF 绝对路径" },
                    "dest": { "type": "string", "description": "输出路径，省略则自动命名" }
                },
                "required": ["path"]
            }
        },
        {
            "name": "voluma_apply_page_plan",
            "description": "按页面计划原地重排/旋转/删除页面，可选插入 PDF 或图片。order 为保留页的 1-based 顺序；backup=true 先留 .bak。",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "path": { "type": "string", "description": "原 PDF 绝对路径（会被原地写回）" },
                    "order": { "type": "array", "items": { "type": "integer" }, "description": "保留页顺序；省略则保持全部页" },
                    "rotations": {
                        "type": "object",
                        "additionalProperties": { "type": "integer" },
                        "description": "页号 -> 追加旋转 90/-90/180"
                    },
                    "inserts": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "properties": {
                                "index": { "type": "integer", "description": "插入到最终页序的位置，0 表示最前" },
                                "kind": { "type": "string", "enum": ["pdf", "image"] },
                                "path": { "type": "string" }
                            },
                            "required": ["index", "kind", "path"]
                        }
                    },
                    "backup": { "type": "boolean", "description": "写回前是否保留 .bak，默认 false" }
                },
                "required": ["path"]
            }
        },
        {
            "name": "voluma_merge_pdfs",
            "description": "按 inputs 顺序把多个 PDF 合并成一个新文件；原件不动，dest 不能与任一输入相同。",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "inputs": {
                        "type": "array",
                        "items": { "type": "string" },
                        "minItems": 2,
                        "description": "参与合并的 PDF 绝对路径，按合并顺序排列"
                    },
                    "dest": { "type": "string", "description": "输出 PDF 绝对路径" }
                },
                "required": ["inputs", "dest"]
            }
        },
        {
            "name": "voluma_split_pdf",
            "description": "拆分 PDF：mode=chunk 时每 chunk 页一份；mode=ranges 时 ranges 每个区间一份。默认输出到原目录，文件名加页码后缀，不覆盖已有文件。",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "path": { "type": "string", "description": "原 PDF 绝对路径" },
                    "mode": { "type": "string", "enum": ["chunk", "ranges"], "description": "默认 chunk" },
                    "chunk": { "type": "integer", "minimum": 1, "description": "mode=chunk 时每份页数，默认 1" },
                    "ranges": {
                        "type": "array",
                        "items": { "type": "string" },
                        "description": "mode=ranges 时的区间列表，如 [\"1-3\",\"4-6\"]"
                    },
                    "destDir": { "type": "string", "description": "输出目录，省略则原文件所在目录" },
                    "prefix": { "type": "string", "description": "输出文件名前缀，省略则用原文件名" }
                },
                "required": ["path"]
            }
        },
        {
            "name": "voluma_crop_pages",
            "description": "按视觉方向四边内缩裁切页面，输出新文件；margins 单位毫米，pages 省略为全部页。resetCrop=true 时恢复整页。",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "path": { "type": "string", "description": "原 PDF 绝对路径" },
                    "dest": { "type": "string", "description": "输出路径，省略则生成 <原名>-cropped.pdf" },
                    "pages": {
                        "oneOf": [
                            { "type": "string", "description": "如 1-3,5；省略为全部页" },
                            { "type": "array", "items": { "type": "integer" } }
                        ]
                    },
                    "margins": {
                        "type": "object",
                        "properties": {
                            "top": { "type": "number", "minimum": 0 },
                            "right": { "type": "number", "minimum": 0 },
                            "bottom": { "type": "number", "minimum": 0 },
                            "left": { "type": "number", "minimum": 0 }
                        },
                        "description": "四边内缩，毫米；按当前页面视觉方向"
                    },
                    "resetCrop": { "type": "boolean", "description": "忽略 margins，恢复完整页面" }
                },
                "required": ["path", "margins"]
            }
        },
        {
            "name": "voluma_crop_info",
            "description": "只读：读取某页当前 MediaBox 与 CropBox（PDF 坐标 [x0,y0,x1,y1]，单位 pt）及旋转角。裁边写能力不通过本工具暴露；写操作请在 GUI 会话内完成，或使用 voluma_crop_pages 生成新文件。",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "path": { "type": "string", "description": "PDF 绝对路径" },
                    "page": { "type": "integer", "minimum": 1, "description": "1-based 页码" }
                },
                "required": ["path", "page"]
            }
        },
        {
            "name": "voluma_flatten_form",
            "description": "把 AcroForm 表单按当前值展平（中文用矢量路径），输出新文件。dest 省略时生成 <原名>-flat.pdf。",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "path": { "type": "string", "description": "原 PDF 绝对路径" },
                    "dest": { "type": "string", "description": "输出路径，省略则自动命名" }
                },
                "required": ["path"]
            }
        },
        {
            "name": "voluma_list_bookmarks",
            "description": "列出本机某 PDF 按页阅读书签（页码 / 名称 / 备注 / 创建时间 / 滚动偏移）。只读。",
            "inputSchema": {
                "type": "object",
                "properties": { "path": { "type": "string", "description": "PDF 绝对路径" } },
                "required": ["path"]
            }
        },
        {
            "name": "voluma_add_bookmark",
            "description": "向某 PDF 的书签集合追加一条书签；按记录 id 幂等，不读写 GUI 会话状态。",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "path": { "type": "string", "description": "PDF 绝对路径" },
                    "page": { "type": "integer", "minimum": 1, "description": "1-based 页码" },
                    "name": { "type": "string", "description": "书签名称" },
                    "note": { "type": "string", "description": "备注，可选" },
                    "scrollOffset": { "type": "number", "description": "添加时的滚动偏移 px，可选" }
                },
                "required": ["path", "page", "name"]
            }
        },
        {
            "name": "voluma_export_bookmarks",
            "description": "把某 PDF 的书签集合导出为 .json 或 .csv 数据交换文件（字段 page/name/note/createdAt/scrollOffset）。",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "path": { "type": "string", "description": "PDF 绝对路径" },
                    "dest": { "type": "string", "description": "输出路径，省略则自动命名" },
                    "format": { "type": "string", "enum": ["json", "csv"], "description": "默认 json" }
                },
                "required": ["path"]
            }
        },
        {
            "name": "voluma_search_text",
            "description": "只读：在本机 PDF 全文检索关键词，返回命中页码与上下文片段（不依赖 GUI 会话）。",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "path": { "type": "string", "description": "PDF 绝对路径" },
                    "query": { "type": "string", "description": "检索关键词" },
                    "maxHits": { "type": "integer", "minimum": 1, "description": "最多返回命中数，默认 50" }
                },
                "required": ["path", "query"]
            }
        },
        {
            "name": "voluma_page_rotation",
            "description": "只读：读取某页当前 /Rotate 角度（0/90/180/270）。旋转写能力依赖 GUI 会话，不通过本工具暴露。",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "path": { "type": "string", "description": "PDF 绝对路径" },
                    "page": { "type": "integer", "minimum": 1, "description": "1-based 页码" }
                },
                "required": ["path", "page"]
            }
        }
    ])
}

/* ------------------------------------------------------------------ */
/* 工具实现                                                             */
/* ------------------------------------------------------------------ */

fn tool_info(args: &Value) -> Result<Value, String> {
    let path = req_str(args, "path")?;
    let src = PathBuf::from(&path);
    if !src.is_file() {
        return Err("文件不存在".into());
    }
    let bytes = std::fs::metadata(&src).map_err(|e| format!("读文件信息失败：{e}"))?.len();
    let doc = Document::load_mem(&std::fs::read(&src).map_err(|e| format!("读取失败：{e}"))?)
        .map_err(|e| format!("解析 PDF 失败：{e}"))?;
    let pages = doc.get_pages();
    let mut sizes = Vec::new();
    let mut annotations = 0usize;
    for (no, id) in pages.iter() {
        let page = doc.get_object(*id).and_then(|o| o.as_dict()).map_err(|_| "页面对象不是字典".to_string())?;
        let (w, h) = page_box(&doc, page);
        let rotate = page.get(b"Rotate").ok().and_then(|o| o.as_i64().ok()).unwrap_or(0);
        let count = page
            .get(b"Annots")
            .ok()
            .and_then(|o| resolve(&doc, o))
            .and_then(|o| o.as_array().ok())
            .map(|a| a.len())
            .unwrap_or(0);
        annotations += count;
        sizes.push(json!({ "page": no, "width": round1(w), "height": round1(h), "rotate": rotate, "annots": count }));
    }
    let has_form = doc
        .trailer
        .get(b"Root")
        .ok()
        .and_then(|o| resolve(&doc, o))
        .and_then(|o| o.as_dict().ok())
        .map(|d| d.get(b"AcroForm").is_ok())
        .unwrap_or(false);
    Ok(json!({
        "path": src.to_string_lossy(),
        "bytes": bytes,
        "pages": pages.len(),
        "version": doc.version,
        "hasAcroForm": has_form,
        "annotations": annotations,
        "pageSizes": sizes
    }))
}

fn tool_extract(args: &Value) -> Result<Value, String> {
    let path = req_str(args, "path")?;
    let dest = req_str(args, "dest")?;
    let total = crate::pages::document_page_count(path.clone())?;
    let pages = parse_pages(args.get("pages").ok_or("缺少 pages")?, total)?;
    let r = crate::pages::extract_pages(path, pages, dest.clone())?;
    Ok(json!({ "dest": dest, "pages": r.pages, "bytes": r.bytes }))
}

fn tool_export_clean(args: &Value) -> Result<Value, String> {
    let path = req_str(args, "path")?;
    let dest = optional_dest(args, &path, "-clean.pdf")?;
    ensure_distinct(&path, &dest)?;
    let r = crate::export::export_without_annotations(path, dest.clone())?;
    Ok(json!({ "dest": dest, "bytes": r.bytes, "removed": r.removed }))
}

fn tool_apply_plan(args: &Value) -> Result<Value, String> {
    let path = req_str(args, "path")?;
    let total = crate::pages::document_page_count(path.clone())?;
    let order = match args.get("order") {
        Some(v) => {
            let arr = v.as_array().ok_or("order 必须是数组")?;
            let mut out = Vec::new();
            for x in arr {
                let n = x.as_u64().ok_or("order 里必须是页号")? as u32;
                out.push(n);
            }
            out
        }
        None => (1..=total as u32).collect(),
    };
    let mut rotations = serde_json::Map::new();
    if let Some(obj) = args.get("rotations").and_then(Value::as_object) {
        for (k, v) in obj {
            let n: u32 = k.parse().map_err(|_| format!("页号不合法：{k}"))?;
            let d = v.as_i64().ok_or_else(|| format!("第 {n} 页旋转值不合法"))?;
            rotations.insert(k.clone(), json!(d));
        }
    }
    let inserts = args.get("inserts").cloned().unwrap_or_else(|| json!([]));
    let backup = args.get("backup").and_then(Value::as_bool).unwrap_or(false);
    let plan = json!({ "order": order, "rotations": rotations, "inserts": inserts });
    let r = crate::pages::apply_page_plan(path, plan.to_string(), backup)?;
    Ok(json!({ "pages": r.pages, "bytes": r.bytes }))
}

fn tool_merge(args: &Value) -> Result<Value, String> {
    let dest = req_str(args, "dest")?;
    let arr = args
        .get("inputs")
        .and_then(Value::as_array)
        .ok_or("inputs 必须是数组")?;
    let mut inputs = Vec::with_capacity(arr.len());
    for item in arr {
        let path = item
            .as_str()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .ok_or("inputs 里每一项都必须是 PDF 路径")?;
        inputs.push(path);
    }
    let r = crate::pages::merge_documents(inputs, dest.clone())?;
    Ok(json!({ "dest": dest, "pages": r.pages, "bytes": r.bytes }))
}

fn tool_split(args: &Value) -> Result<Value, String> {
    let path = req_str(args, "path")?;
    let mode = args.get("mode").and_then(Value::as_str).unwrap_or("chunk");
    let chunk = args
        .get("chunk")
        .and_then(Value::as_u64)
        .unwrap_or(1)
        .max(1) as usize;
    let ranges: Vec<String> = args
        .get("ranges")
        .and_then(Value::as_array)
        .map(|a| {
            a.iter()
                .filter_map(|v| v.as_str().map(|s| s.trim().to_string()))
                .filter(|s| !s.is_empty())
                .collect()
        })
        .unwrap_or_default();
    let req = json!({
        "mode": mode,
        "chunk": chunk,
        "ranges": ranges,
        "destDir": args.get("destDir").and_then(Value::as_str),
        "prefix": args.get("prefix").and_then(Value::as_str)
    });
    let r = crate::pages::split_document(path, req.to_string())?;
    let files: Vec<Value> = r
        .files
        .iter()
        .map(|f| json!({ "path": f.path, "pages": f.pages, "bytes": f.bytes }))
        .collect();
    Ok(json!({ "files": files, "pages": r.pages }))
}

fn tool_crop(args: &Value) -> Result<Value, String> {
    let path = req_str(args, "path")?;
    let dest = optional_dest(args, &path, "-cropped.pdf")?;
    ensure_distinct(&path, &dest)?;
    let total = crate::pages::document_page_count(path.clone())?;
    let pages = match args.get("pages") {
        Some(v) => parse_pages(v, total)?,
        None => Vec::new(),
    };
    let m = args.get("margins").ok_or("缺少 margins")?;
    let mut margins = [0.0f64; 4];
    for (i, key) in ["top", "right", "bottom", "left"].iter().enumerate() {
        let v = m.get(*key).and_then(Value::as_f64).unwrap_or(0.0);
        if !v.is_finite() || v < 0.0 {
            return Err(format!("{key} 边距不能是负数"));
        }
        margins[i] = v;
    }
    let reset = args
        .get("resetCrop")
        .and_then(Value::as_bool)
        .unwrap_or(false);
    if !reset && margins.iter().all(|v| *v <= 0.0001) {
        return Err("至少设置一边裁切边距，或 resetCrop=true".into());
    }
    let req = json!({
        "dest": dest,
        "pages": pages,
        "margins": margins,
        "resetCrop": reset
    });
    let r = crate::pages::crop_pages(path, req.to_string())?;
    Ok(json!({ "dest": dest, "pages": r.pages, "bytes": r.bytes }))
}

fn tool_crop_info(args: &Value) -> Result<Value, String> {
    let path = req_str(args, "path")?;
    let page = args
        .get("page")
        .and_then(Value::as_u64)
        .ok_or("缺少页码 page")? as u32;
    let (media, crop, rotation) = crate::pages::crop_info(path.clone(), page)?;
    let box_arr = |b: Option<[f64; 4]>| {
        b.map(|v| json!([round1(v[0]), round1(v[1]), round1(v[2]), round1(v[3])]))
    };
    Ok(json!({
        "path": path,
        "page": page,
        "mediaBox": box_arr(media),
        "cropBox": box_arr(crop),
        "cropped": crop.is_some(),
        "rotation": rotation
    }))
}

fn tool_flatten(args: &Value) -> Result<Value, String> {
    let path = req_str(args, "path")?;
    let dest = optional_dest(args, &path, "-flat.pdf")?;
    ensure_distinct(&path, &dest)?;
    let r = crate::form::flatten_form(path, dest.clone(), "{\"fields\":[]}".into())?;
    Ok(json!({ "dest": dest, "fields": r.fields, "bytes": r.bytes }))
}

fn tool_list_bookmarks(args: &Value) -> Result<Value, String> {
    let path = req_str(args, "path")?;
    let bookmarks = crate::bookmarks::list_bookmarks(&path)?;
    Ok(json!({ "path": path, "count": bookmarks.len(), "bookmarks": bookmarks }))
}

fn tool_add_bookmark(args: &Value) -> Result<Value, String> {
    let path = req_str(args, "path")?;
    let page = args
        .get("page")
        .and_then(Value::as_u64)
        .ok_or("缺少页码 page")? as u32;
    let name = args.get("name").and_then(Value::as_str).unwrap_or("书签").to_string();
    let note = args.get("note").and_then(Value::as_str).unwrap_or("").to_string();
    let scroll_offset = args.get("scrollOffset").and_then(Value::as_f64).unwrap_or(0.0);
    let record = crate::bookmarks::add_bookmark(&path, page, &name, &note, scroll_offset)?;
    Ok(json!({ "bookmark": record }))
}

fn tool_export_bookmarks(args: &Value) -> Result<Value, String> {
    let path = req_str(args, "path")?;
    let format = args.get("format").and_then(Value::as_str).unwrap_or("json");
    if format != "json" && format != "csv" {
        return Err("format 只支持 json 或 csv".into());
    }
    let path_buf = PathBuf::from(&path);
    let stem = path_buf
        .file_stem()
        .and_then(|s| s.to_str())
        .ok_or("原文件路径没有文件名")?;
    let suffix = if format == "csv" { "-bookmarks.csv" } else { "-bookmarks.json" };
    let dest = match args.get("dest").and_then(Value::as_str) {
        Some(v) if !v.trim().is_empty() => v.to_string(),
        _ => {
            let mut p = PathBuf::from(&path);
            p.set_file_name(format!("{stem}{suffix}"));
            p.to_string_lossy().to_string()
        }
    };
    let (dest, bytes) = crate::bookmarks::export_bookmarks(&path, &dest, format)?;
    let count = crate::bookmarks::list_bookmarks(&path)?.len();
    Ok(json!({ "dest": dest, "format": format, "count": count, "bytes": bytes }))
}

fn tool_search_text(args: &Value) -> Result<Value, String> {
    let path = req_str(args, "path")?;
    let query = req_str(args, "query")?;
    let max_hits = args
        .get("maxHits")
        .and_then(Value::as_u64)
        .unwrap_or(50)
        .max(1) as usize;
    let doc = Document::load_mem(&std::fs::read(&path).map_err(|e| format!("读取失败：{e}"))?)
        .map_err(|e| format!("解析 PDF 失败：{e}"))?;
    let pages = doc.get_pages();
    let q = query.trim().to_lowercase();
    if q.is_empty() {
        return Err("关键词不能为空".into());
    }
    let mut hits: Vec<Value> = Vec::new();
    for (no, id) in pages.iter() {
        let text = page_plain_text(&doc, *id);
        let lower = text.to_lowercase();
        let mut from = 0usize;
        while hits.len() < max_hits {
            let rel = match lower[from..].find(&q) {
                Some(at) => at,
                None => break,
            };
            let at = from + rel;
            let start = at.saturating_sub(26);
            let end = (at + q.len() + 40).min(text.len());
            let prefix = if start > 0 { "…" } else { "" };
            let snippet = format!("{prefix}{}", text[start..end].trim());
            hits.push(json!({ "page": no, "index": at, "snippet": snippet }));
            from = at + q.len();
        }
    }
    Ok(json!({ "path": path, "query": query, "count": hits.len(), "hits": hits }))
}

fn tool_page_rotation(args: &Value) -> Result<Value, String> {
    let path = req_str(args, "path")?;
    let page = args
        .get("page")
        .and_then(Value::as_u64)
        .ok_or("缺少页码 page")? as u32;
    let rotation = crate::pages::page_rotation(path.clone(), page)?;
    Ok(json!({ "path": path, "page": page, "rotation": rotation }))
}

/* ------------------------------------------------------------------ */
/* 小工具                                                               */
/* ------------------------------------------------------------------ */

fn req_str(args: &Value, key: &str) -> Result<String, String> {
    args.get(key)
        .and_then(Value::as_str)
        .map(|s| s.to_string())
        .filter(|s| !s.trim().is_empty())
        .ok_or_else(|| format!("缺少参数 {key}"))
}

fn optional_dest(args: &Value, src: &str, suffix: &str) -> Result<String, String> {
    if let Some(v) = args.get("dest").and_then(Value::as_str) {
        if !v.trim().is_empty() {
            return Ok(v.to_string());
        }
    }
    let src_path = PathBuf::from(src);
    let stem = src_path
        .file_stem()
        .and_then(|s| s.to_str())
        .ok_or("原文件路径没有文件名")?;
    let name = format!("{stem}{suffix}");
    let mut p = src_path;
    p.set_file_name(name);
    Ok(p.to_string_lossy().to_string())
}

fn ensure_distinct(src: &str, dest: &str) -> Result<(), String> {
    let a = path_key(src);
    let b = path_key(dest);
    if a == b {
        return Err("输出不能覆盖原文件，请换一个路径".into());
    }
    Ok(())
}

fn path_key(p: &str) -> String {
    let path = Path::new(p);
    let abs = if path.is_absolute() {
        path.to_path_buf()
    } else {
        std::env::current_dir().unwrap_or_default().join(path)
    };
    abs.to_string_lossy().to_lowercase()
}

fn parse_pages(v: &Value, total: usize) -> Result<Vec<u32>, String> {
    let mut out = Vec::new();
    match v {
        Value::Array(a) => {
            for x in a {
                let n = x.as_u64().ok_or("pages 里必须是页号")? as u32;
                out.push(n);
            }
        }
        Value::String(s) => {
            for part in s.split(',') {
                let part = part.trim();
                if part.is_empty() {
                    continue;
                }
                if let Some((a, b)) = part.split_once('-') {
                    let start: u32 = a.trim().parse().map_err(|_| format!("页号不合法：{part}"))?;
                    let end: u32 = b.trim().parse().map_err(|_| format!("页号不合法：{part}"))?;
                    if start > end {
                        return Err(format!("页码范围反了：{part}"));
                    }
                    for n in start..=end {
                        out.push(n);
                    }
                } else {
                    out.push(part.parse().map_err(|_| format!("页号不合法：{part}"))?);
                }
            }
        }
        _ => return Err("pages 必须是字符串或数组".into()),
    }
    if out.is_empty() {
        return Err("没有选择任何页".into());
    }
    for n in &out {
        if *n == 0 || *n as usize > total {
            return Err(format!("第 {n} 页不存在（共 {total} 页）"));
        }
    }
    Ok(out)
}

fn page_box(doc: &Document, page: &lopdf::Dictionary) -> (f64, f64) {
    for key in [b"CropBox".as_slice(), b"MediaBox".as_slice()] {
        if let Ok(o) = page.get(key) {
            if let Some(arr) = resolve(doc, o).and_then(|v| v.as_array().ok()) {
                if arr.len() == 4 {
                    let nums: Vec<f64> = arr.iter().filter_map(obj_num).collect();
                    if nums.len() == 4 {
                        return ((nums[2] - nums[0]).abs(), (nums[3] - nums[1]).abs());
                    }
                }
            }
        }
    }
    (612.0, 792.0)
}

fn resolve<'a>(doc: &'a Document, o: &'a Object) -> Option<&'a Object> {
    match o {
        Object::Reference(id) => doc.get_object(*id).ok(),
        _ => Some(o),
    }
}

fn obj_num(o: &Object) -> Option<f64> {
    match o {
        Object::Integer(i) => Some(*i as f64),
        Object::Real(r) => Some(*r as f64),
        _ => None,
    }
}

fn round1(v: f64) -> f64 {
    (v * 10.0).round() / 10.0
}

fn page_plain_text(doc: &Document, page_id: ObjectId) -> String {
    let Some(page) = doc.get_object(page_id).ok().and_then(|o| o.as_dict().ok()) else {
        return String::new();
    };
    let mut contents: Vec<ObjectId> = Vec::new();
    match page.get(b"Contents") {
        Ok(Object::Reference(id)) => contents.push(*id),
        Ok(Object::Array(arr)) => {
            for o in arr {
                if let Object::Reference(id) = o {
                    contents.push(*id);
                }
            }
        }
        _ => {}
    }
    let mut out = String::new();
    for cid in contents {
        let Some(stream) = doc.get_object(cid).ok().and_then(|o| o.as_stream().ok()) else {
            continue;
        };
        let raw = stream
            .decompressed_content()
            .unwrap_or_else(|_| stream.content.clone());
        if let Ok(s) = String::from_utf8(raw) {
            out.push_str(&s);
            out.push(' ');
        }
    }
    extract_pdf_strings(&out)
}

fn extract_pdf_strings(src: &str) -> String {
    let bytes = src.as_bytes();
    let mut res = String::new();
    let mut i = 0usize;
    while i < bytes.len() {
        match bytes[i] {
            b'(' => {
                let mut depth = 1usize;
                let mut j = i + 1;
                let mut buf: Vec<u8> = Vec::new();
                while j < bytes.len() && depth > 0 {
                    match bytes[j] {
                        b'\\' if j + 1 < bytes.len() => {
                            let esc = bytes[j + 1];
                            match esc {
                                b'n' => buf.push(b'\n'),
                                b'r' => buf.push(b'\r'),
                                b't' => buf.push(b'\t'),
                                b'(' => buf.push(b'('),
                                b')' => buf.push(b')'),
                                b'\\' => buf.push(b'\\'),
                                d @ b'0'..=b'7' => {
                                    let mut oct = (d - b'0') as u16;
                                    let mut k = j + 2;
                                    let mut digits = 1;
                                    while k < bytes.len()
                                        && digits < 3
                                        && (bytes[k] as char).is_digit(8)
                                    {
                                        oct = oct * 8 + (bytes[k] - b'0') as u16;
                                        k += 1;
                                        digits += 1;
                                    }
                                    buf.push((oct & 0xFF) as u8);
                                    j = k - 1;
                                }
                                _ => buf.push(esc),
                            }
                            j += 2;
                        }
                        b'(' => {
                            depth += 1;
                            buf.push(b'(');
                            j += 1;
                        }
                        b')' => {
                            depth -= 1;
                            if depth > 0 {
                                buf.push(b')');
                            }
                            j += 1;
                        }
                        _ => {
                            buf.push(bytes[j]);
                            j += 1;
                        }
                    }
                }
                res.push_str(&decode_string_bytes(&buf));
                res.push(' ');
                i = j;
            }
            b'<' => {
                let end = src[i + 1..].find('>').unwrap_or(src.len() - i - 1) + i + 1;
                let hex: String = src[i + 1..end]
                    .chars()
                    .filter(|c| c.is_ascii_hexdigit())
                    .collect();
                let hex_bytes: Vec<u8> = (0..hex.len() / 2)
                    .filter_map(|k| u8::from_str_radix(&hex[2 * k..2 * k + 2], 16).ok())
                    .collect();
                res.push_str(&decode_string_bytes(&hex_bytes));
                res.push(' ');
                i = end + 1;
            }
            _ => i += 1,
        }
    }
    res
}

fn decode_string_bytes(b: &[u8]) -> String {
    if b.len() >= 2 && b[0] == 0xFE && b[1] == 0xFF {
        let units: Vec<u16> = b[2..]
            .chunks_exact(2)
            .map(|c| u16::from_be_bytes([c[0], c[1]]))
            .collect();
        return String::from_utf16_lossy(&units);
    }
    String::from_utf8_lossy(b).into_owned()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_page_ranges_and_list() {
        let v = json!("1-3,5");
        assert_eq!(parse_pages(&v, 5).unwrap(), vec![1, 2, 3, 5]);
        let v = json!([2, 4]);
        assert_eq!(parse_pages(&v, 5).unwrap(), vec![2, 4]);
    }

    #[test]
    fn reject_page_out_of_range() {
        assert!(parse_pages(&json!("1-6"), 5).is_err());
        assert!(parse_pages(&json!("3-1"), 5).is_err());
        assert!(parse_pages(&json!([]), 5).is_err());
    }

    #[test]
    fn exposes_fourteen_tools() {
        let defs = tool_definitions();
        let list = defs.as_array().unwrap();
        assert_eq!(list.len(), 14);
        let names: Vec<&str> = list
            .iter()
            .filter_map(|t| t.get("name").and_then(Value::as_str))
            .collect();
        for name in [
            "voluma_pdf_info",
            "voluma_extract_pages",
            "voluma_export_clean",
            "voluma_apply_page_plan",
            "voluma_merge_pdfs",
            "voluma_split_pdf",
            "voluma_crop_pages",
            "voluma_crop_info",
            "voluma_flatten_form",
            "voluma_list_bookmarks",
            "voluma_add_bookmark",
            "voluma_export_bookmarks",
            "voluma_search_text",
            "voluma_page_rotation",
        ] {
            assert!(names.contains(&name), "缺少工具 {name}");
        }
    }
}
