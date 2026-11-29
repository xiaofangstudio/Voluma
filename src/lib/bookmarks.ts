/** 按页阅读书签模型与数据交换（JSON / CSV）。 */

import { IS_TAURI, bookmarksLoad, bookmarksSave } from "./tauri";

export type Bookmark = {
  id: string;
  page: number;
  name: string;
  note: string;
  createdAt: number;
  scrollOffset: number;
};

const LS_KEY = "voluma.bookmarks.v1";

export function nextBookmarkId(): string {
  return `voluma-bm-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

/* ------------------------------------------------------------------ */
/* 持久化：Tauri 走 Rust 本地数据目录；浏览器/预览模式回落 localStorage  */
/* ------------------------------------------------------------------ */

type LsStore = Record<string, Bookmark[]>;

function lsLoad(): LsStore {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (!raw) return {};
    const obj = JSON.parse(raw) as LsStore;
    return obj && typeof obj === "object" ? obj : {};
  } catch {
    return {};
  }
}

function lsPersist(store: LsStore) {
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(store));
  } catch {
    /* 隐私模式写入失败不影响阅读 */
  }
}

/** 读取当前文档的书签；Tauri 下由 Rust 按指纹命中，浏览器模式按路径回落。 */
export async function loadBookmarks(path: string): Promise<Bookmark[]> {
  if (IS_TAURI) {
    const rows = await bookmarksLoad(path);
    return rows.map(normalizeRecord);
  }
  return lsLoad()[path] ?? [];
}

/** 整份覆盖写入当前文档的书签集合。 */
export async function persistBookmarks(path: string, list: Bookmark[]): Promise<void> {
  if (IS_TAURI) {
    await bookmarksSave(path, list);
    return;
  }
  const store = lsLoad();
  store[path] = list;
  lsPersist(store);
}

function normalizeRecord(r: Partial<Bookmark>): Bookmark {
  return {
    id: typeof r.id === "string" && r.id ? r.id : nextBookmarkId(),
    page: Number(r.page) || 1,
    name: typeof r.name === "string" && r.name.trim() ? r.name.trim() : "书签",
    note: typeof r.note === "string" ? r.note : "",
    createdAt: Number(r.createdAt) || Date.now(),
    scrollOffset: Number(r.scrollOffset) || 0,
  };
}

/* ------------------------------------------------------------------ */
/* 导出序列化                                                           */
/* ------------------------------------------------------------------ */

export function buildBookmarksJson(list: Bookmark[]): string {
  return JSON.stringify(
    list.map((b) => ({
      page: b.page,
      name: b.name,
      note: b.note,
      createdAt: b.createdAt,
      scrollOffset: b.scrollOffset,
    })),
    null,
    2
  );
}

function csvEscape(value: string): string {
  if (/[",\n\r]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
  return value;
}

export function buildBookmarksCsv(list: Bookmark[]): string {
  const header = "page,name,note,createdAt,scrollOffset";
  const rows = list.map((b) =>
    [b.page, csvEscape(b.name), csvEscape(b.note), b.createdAt, Math.round(b.scrollOffset * 100) / 100]
      .map((v) => String(v))
      .join(",")
  );
  return [header, ...rows].join("\n") + "\n";
}

/* ------------------------------------------------------------------ */
/* 导入解析：行级错误，不整包失败                                        */
/* ------------------------------------------------------------------ */

export type ImportResult = {
  bookmarks: Bookmark[];
  errors: string[];
};

function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          quoted = false;
        }
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === ",") {
      out.push(cur);
      cur = "";
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}

/** 解析导入文件；numPages 用于页码越界校验。返回可用记录与逐行错误。 */
export function parseBookmarks(
  text: string,
  format: "json" | "csv",
  numPages: number
): ImportResult {
  const bookmarks: Bookmark[] = [];
  const errors: string[] = [];

  if (format === "json") {
    let raw: unknown;
    try {
      raw = JSON.parse(text);
    } catch (e) {
      return { bookmarks, errors: [`文件不是合法 JSON：${String(e)}`] };
    }
    if (!Array.isArray(raw)) {
      return { bookmarks, errors: ["JSON 顶层必须是书签数组"] };
    }
    raw.forEach((item, i) => {
      const row = i + 1;
      const rec = validateRecord(item, row, numPages, errors);
      if (rec) bookmarks.push(rec);
    });
    return { bookmarks, errors };
  }

  const lines = text.split(/\r?\n/);
  const start = lines[0] && lines[0].toLowerCase().includes("page,name") ? 1 : 0;
  lines.slice(start).forEach((line, idx) => {
    const row = start + idx + 1;
    if (!line.trim()) return;
    const cols = parseCsvLine(line);
    const [pageRaw, name, note, createdAtRaw, offsetRaw] = cols;
    const rec = validateRecord(
      { page: pageRaw, name, note, createdAt: createdAtRaw, scrollOffset: offsetRaw },
      row,
      numPages,
      errors
    );
    if (rec) bookmarks.push(rec);
  });
  return { bookmarks, errors };
}

function validateRecord(
  item: unknown,
  row: number,
  numPages: number,
  errors: string[]
): Bookmark | null {
  if (item === null || typeof item !== "object") {
    errors.push(`第 ${row} 行：不是对象，已跳过`);
    return null;
  }
  const o = item as Record<string, unknown>;
  const page = Number(o.page);
  if (!Number.isInteger(page) || page < 1 || page > numPages) {
    errors.push(`第 ${row} 行：页码 ${String(o.page)} 越界（共 ${numPages} 页），已跳过`);
    return null;
  }
  const name = typeof o.name === "string" && o.name.trim() ? o.name.trim() : `书签 ${page}`;
  const note = typeof o.note === "string" ? o.note : "";
  const createdAt = Number(o.createdAt);
  const scrollOffset = Number(o.scrollOffset);
  return {
    id: nextBookmarkId(),
    page,
    name,
    note,
    createdAt: Number.isFinite(createdAt) && createdAt > 0 ? createdAt : Date.now(),
    scrollOffset: Number.isFinite(scrollOffset) && scrollOffset >= 0 ? scrollOffset : 0,
  };
}

/** 合并导入记录：按 id 不去重（导入即新增），返回合并后的列表。 */
export function mergeBookmarks(existing: Bookmark[], imported: Bookmark[]): Bookmark[] {
  return [...existing, ...imported];
}
