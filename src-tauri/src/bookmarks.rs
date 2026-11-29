//! 按页阅读书签：按 PDF 指纹持久化到应用本地数据目录。
//!
//! - 不写 PDF 本体，不在 PDF 旁生成 sidecar，不使用自造文件后缀。
//! - 指纹 = 规范化路径 + 文件大小 + 修改时间（毫秒）的 FNV-1a 64 位哈希；
//!   条目内同时保留原始 path / size / mtime，便于解释与按路径兜底命中。
//! - 存储文件：`%APPDATA%\com.fangstudio.voluma\bookmarks.json`（无 APPDATA 时回落 LOCALAPPDATA）。

use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::fs;
use std::path::PathBuf;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BookmarkRecord {
    pub id: String,
    pub page: u32,
    pub name: String,
    pub note: String,
    pub created_at: u64,
    pub scroll_offset: f64,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
struct Entry {
    path: String,
    size: u64,
    mtime_ms: u64,
    bookmarks: Vec<BookmarkRecord>,
}

#[derive(Debug, Default, Deserialize, Serialize)]
struct Store {
    version: u32,
    entries: BTreeMap<String, Entry>,
}

fn store_path() -> Result<PathBuf, String> {
    let base = if let Ok(a) = std::env::var("APPDATA") {
        PathBuf::from(a)
    } else if let Ok(l) = std::env::var("LOCALAPPDATA") {
        PathBuf::from(l)
    } else {
        std::env::current_dir().map_err(|e| format!("无法确定本地数据目录：{e}"))?
    };
    let dir = base.join("com.fangstudio.voluma");
    fs::create_dir_all(&dir).map_err(|e| format!("创建数据目录失败：{e}"))?;
    Ok(dir.join("bookmarks.json"))
}

fn normalize_path(path: &str) -> String {
    path.replace('\\', "/").trim_end_matches('/').to_lowercase()
}

/// FNV-1a 64 位哈希（非加密用途，仅做稳定可复现的指纹键）。
fn fnv1a64(input: &str) -> String {
    let mut hash: u64 = 0xcbf29ce484222325;
    for b in input.bytes() {
        hash ^= b as u64;
        hash = hash.wrapping_mul(0x100000001b3);
    }
    format!("{hash:016x}")
}

/// 读取文件元信息并计算指纹。
pub fn fingerprint_for(path: &str) -> Result<(String, u64, u64), String> {
    let meta = fs::metadata(path).map_err(|e| format!("读取文件信息失败：{e}"))?;
    let size = meta.len();
    let mtime_ms = meta
        .modified()
        .ok()
        .and_then(|m| m.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0);
    let key = format!("{}|{}|{}", normalize_path(path), size, mtime_ms);
    Ok((fnv1a64(&key), size, mtime_ms))
}

fn load_store() -> Store {
    let Ok(raw) = fs::read_to_string(store_path().unwrap_or_default()) else {
        return Store::default();
    };
    serde_json::from_str::<Store>(&raw).unwrap_or_default()
}

fn save_store(store: &Store) -> Result<(), String> {
    let path = store_path()?;
    let text = serde_json::to_string_pretty(store).map_err(|e| format!("序列化书签失败：{e}"))?;
    fs::write(&path, text.as_bytes()).map_err(|e| format!("写入书签文件失败：{e}"))?;
    Ok(())
}

/// 按指纹读取某 PDF 的书签；指纹未命中时按同路径 + 同大小兜底。
pub fn load_for_path(path: &str) -> Result<Vec<BookmarkRecord>, String> {
    let store = load_store();
    let (fp, size, _) = fingerprint_for(path)?;
    if let Some(entry) = store.entries.get(&fp) {
        return Ok(entry.bookmarks.clone());
    }
    // 兜底：路径相同且大小相同（mtime 因注释写回发生过变化）。
    let normalized = normalize_path(path);
    let fallback = store
        .entries
        .values()
        .find(|e| normalize_path(&e.path) == normalized && e.size == size);
    Ok(fallback.map(|e| e.bookmarks.clone()).unwrap_or_default())
}

/// 整份覆盖写入某 PDF 的书签列表（同一指纹幂等替换）。
pub fn save_for_path(path: &str, bookmarks: &[BookmarkRecord]) -> Result<(), String> {
    let mut store = load_store();
    let (fp, size, mtime_ms) = fingerprint_for(path)?;
    let normalized = normalize_path(path);
    // 清掉同路径的旧指纹条目，避免改写后留下陈旧副本。
    store.entries.retain(|_, e| normalize_path(&e.path) != normalized);
    store.entries.insert(
        fp,
        Entry {
            path: path.to_string(),
            size,
            mtime_ms,
            bookmarks: bookmarks.to_vec(),
        },
    );
    save_store(&store)
}

/* ------------------------------------------------------------------ */
/* Tauri 命令（GUI 前端调用）                                            */
/* ------------------------------------------------------------------ */

#[tauri::command]
pub fn bookmarks_load(path: String) -> Result<Vec<BookmarkRecord>, String> {
    load_for_path(&path)
}

#[tauri::command]
pub fn bookmarks_save(path: String, bookmarks: String) -> Result<(), String> {
    let records: Vec<BookmarkRecord> =
        serde_json::from_str(&bookmarks).map_err(|e| format!("书签数据格式非法：{e}"))?;
    save_for_path(&path, &records)
}

/* ------------------------------------------------------------------ */
/* MCP 复用                                                             */
/* ------------------------------------------------------------------ */

/// 列出某 PDF 的书签（MCP 只读能力）。
pub fn list_bookmarks(path: &str) -> Result<Vec<BookmarkRecord>, String> {
    load_for_path(path)
}

/// 追加 /  Upsert 一条书签（MCP 写能力：按 id 幂等；不触碰 GUI 会话状态）。
pub fn add_bookmark(
    path: &str,
    page: u32,
    name: &str,
    note: &str,
    scroll_offset: f64,
) -> Result<BookmarkRecord, String> {
    if page == 0 {
        return Err("页码必须从 1 开始".into());
    }
    let mut list = load_for_path(path)?;
    let id = format!(
        "voluma-bm-{}-{}",
        chrono_like_now(),
        rand_like_suffix()
    );
    let record = BookmarkRecord {
        id,
        page,
        name: name.to_string(),
        note: note.to_string(),
        created_at: std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0),
        scroll_offset,
    };
    list.push(record.clone());
    save_for_path(path, &list)?;
    Ok(record)
}

fn chrono_like_now() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn rand_like_suffix() -> String {
    use std::collections::hash_map::DefaultHasher;
    use std::hash::{Hash, Hasher};
    let mut hasher = DefaultHasher::new();
    chrono_like_now().hash(&mut hasher);
    std::process::id().hash(&mut hasher);
    format!("{:05}", (hasher.finish() % 100000) as u32)
}

/// 导出书签集合为 .json 或 .csv 数据交换文件，返回 (dest, 字节数)。
pub fn export_bookmarks(path: &str, dest: &str, format: &str) -> Result<(String, u64), String> {
    let bookmarks = load_for_path(path)?;
    let bytes = match format {
        "csv" => crate::bookmarks::to_csv(&bookmarks)?,
        _ => serde_json::to_vec_pretty(&bookmarks).map_err(|e| format!("序列化 JSON 失败：{e}"))?,
    };
    fs::write(dest, &bytes).map_err(|e| format!("写入导出文件失败：{e}"))?;
    Ok((dest.to_string(), bytes.len() as u64))
}

fn csv_escape(value: &str) -> String {
    if value.contains(',') || value.contains('"') || value.contains('\n') || value.contains('\r') {
        format!("\"{}\"", value.replace('"', "\"\""))
    } else {
        value.to_string()
    }
}

fn to_csv(bookmarks: &[BookmarkRecord]) -> Result<Vec<u8>, String> {
    let mut out = String::from("page,name,note,createdAt,scrollOffset\n");
    for b in bookmarks {
        out.push_str(&format!(
            "{},{},{},{},{}\n",
            b.page,
            csv_escape(&b.name),
            csv_escape(&b.note),
            b.created_at,
            (b.scroll_offset * 100.0).round() / 100.0
        ));
    }
    Ok(out.into_bytes())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fingerprint_stable_and_explainable() {
        let key1 = format!("{}|4764|1732800000000", normalize_path("D:/书/样本.PDF"));
        let key2 = format!("{}|4764|1732800000000", normalize_path("d:\\书\\样本.pdf"));
        assert_eq!(fnv1a64(&key1), fnv1a64(&key2));
        assert_ne!(fnv1a64(&key1), fnv1a64("other|1|2"));
    }

    #[test]
    fn csv_escapes_quotes_and_commas() {
        assert_eq!(csv_escape("普通"), "普通");
        assert_eq!(csv_escape("a,b"), "\"a,b\"");
        assert_eq!(csv_escape("说\"你好\""), "\"说\"\"你好\"\"\"");
    }
}
