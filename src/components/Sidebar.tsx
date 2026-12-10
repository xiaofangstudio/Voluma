import React, { useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { IconBookmark, IconClose, IconSearch } from "./Icons";
import type { Bookmark } from "../lib/bookmarks";
import {
  renderThumbnail,
  type OutlineNode,
  type PDFDocumentProxy,
  type SearchHit,
} from "../lib/pdf";
import {
  ANNOT_COLORS,
  ANNOT_LABEL,
  annotSnippet,
  type Annot,
} from "../lib/annots";

export type PanelKind = "outline" | "thumbs" | "search" | "annots" | "bookmarks";

type Props = {
  kind: PanelKind;
  doc: PDFDocumentProxy;
  numPages: number;
  currentPage: number;
  outline: OutlineNode[] | null;
  outlineLoading: boolean;
  query: string;
  onQuery: (q: string) => void;
  hits: SearchHit[];
  hitIndex: number;
  searching: boolean;
  searched: number;
  annots: Annot[];
  annotsLoading: boolean;
  selectedAnnot: string | null;
  onPickHit: (i: number) => void;
  onPrev: () => void;
  onJump: (page: number) => void;
  onPickAnnot: (a: Annot) => void;
  onDeleteAnnot: (id: string) => void;
  onRecolorAnnot: (id: string, color: string) => void;
  onNotice?: (msg: string) => void;
  onClose: () => void;
  inputRef: React.RefObject<HTMLInputElement>;
  onEnter: () => void;
  onOpenThumbs: () => void;
  bookmarks?: Bookmark[];
  selectedBookmark?: string | null;
  onPickBookmark?: (b: Bookmark) => void;
  onDeleteBookmark?: (id: string) => void;
  onAddBookmark?: () => void;
  onUpdateBookmark?: (id: string, patch: Partial<Bookmark>) => void;
  onExportBookmarks?: (format: "json" | "csv") => void;
  onImportBookmarks?: (file: File) => void;
  bookmarkBusy?: boolean;
  importErrors?: string[];
};

function OutlineRows({
  nodes,
  depth,
  current,
  onJump,
}: {
  nodes: OutlineNode[];
  depth: number;
  current: number;
  onJump: (p: number) => void;
}) {
  return (
    <>
      {nodes.map((n, i) => (
        <div key={`${depth}-${i}-${n.title}`} className="outline-item">
          <button
            className={`outline-row${n.page === current ? " current" : ""}`}
            style={{ paddingLeft: 12 + depth * 14 }}
            disabled={n.page == null}
            onClick={() => n.page && onJump(n.page)}
            title={n.page ? `跳到第 ${n.page} 页` : "该项无跳转目标"}
          >
            <span className="outline-title">{n.title}</span>
            {n.page != null && <span className="outline-page">{n.page}</span>}
          </button>
          {n.children.length > 0 && (
            <OutlineRows nodes={n.children} depth={Math.min(depth + 1, 3)} current={current} onJump={onJump} />
          )}
        </div>
      ))}
    </>
  );
}

const THUMB_ITEM_H = 216;
const THUMB_WINDOW = 10;

function Thumbs({ doc, numPages, current, onJump }: { doc: PDFDocumentProxy; numPages: number; current: number; onJump: (p: number) => void }) {
  const listRef = useRef<HTMLDivElement>(null);
  const [range, setRange] = useState({ first: 1, last: Math.min(numPages, THUMB_WINDOW + 8) });

  useEffect(() => {
    const root = listRef.current;
    if (!root) return;
    const onScroll = () => {
      const first = Math.max(1, Math.floor(root.scrollTop / THUMB_ITEM_H) - 4);
      const last = Math.min(numPages, first + THUMB_WINDOW + 8);
      setRange((prev) => (prev.first === first && prev.last === last ? prev : { first, last }));
    };
    onScroll();
    root.addEventListener("scroll", onScroll, { passive: true });
    return () => root.removeEventListener("scroll", onScroll);
  }, [numPages]);

  useEffect(() => {
    const root = listRef.current;
    if (!root) return;
    const canvases = Array.from(root.querySelectorAll<HTMLCanvasElement>("canvas[data-page]"));
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const canvas = entry.target as HTMLCanvasElement;
          if (canvas.dataset.ready === "1") continue;
          canvas.dataset.ready = "1";
          const n = Number(canvas.dataset.page);
          renderThumbnail(doc, n, canvas, 168).catch(() => {
            canvas.dataset.ready = "0";
          });
        }
      },
      { root, rootMargin: "120px 0px" }
    );
    canvases.forEach((c) => observer.observe(c));
    return () => observer.disconnect();
  }, [doc, range]);

  useEffect(() => {
    const root = listRef.current;
    const cur = root?.querySelector<HTMLElement>(`.thumb[data-page="${current}"]`);
    cur?.scrollIntoView({ block: "nearest" });
  }, [current]);

  const cards: number[] = [];
  for (let n = range.first; n <= range.last; n++) cards.push(n);
  const topPad = (range.first - 1) * THUMB_ITEM_H;
  const bottomPad = Math.max(0, numPages - range.last) * THUMB_ITEM_H;

  return (
    <div className="thumb-list" ref={listRef}>
      <div className="thumb-spacer" style={{ height: topPad }} />
      {cards.map((n) => (
        <button
          key={n}
          data-page={n}
          className={`thumb${n === current ? " current" : ""}`}
          onClick={() => onJump(n)}
        >
          <canvas data-page={n} data-ready="0" />
          <span className="thumb-no">{n}</span>
        </button>
      ))}
      <div className="thumb-spacer" style={{ height: bottomPad }} />
    </div>
  );
}

/** 片段里把命中关键词包成 <mark> */
function SnippetText({ text, query }: { text: string; query: string }) {
  const q = query.trim().toLowerCase();
  if (!q) return <>{text}</>;
  const lower = text.toLowerCase();
  const parts: React.ReactNode[] = [];
  let i = 0;
  let k = 0;
  while (i < text.length) {
    const at = lower.indexOf(q, i);
    if (at < 0) {
      parts.push(text.slice(i));
      break;
    }
    if (at > i) parts.push(text.slice(i, at));
    parts.push(<mark key={k++}>{text.slice(at, at + q.length)}</mark>);
    i = at + q.length;
  }
  return <>{parts}</>;
}

const orderedBookmarks = (list: Bookmark[]): Bookmark[] =>
  list
    .slice()
    .sort((a, b) => a.page - b.page || a.createdAt - b.createdAt);

export default function Sidebar({
  kind,
  doc,
  numPages,
  currentPage,
  outline,
  outlineLoading,
  query,
  onQuery,
  hits,
  hitIndex,
  searching,
  searched,
  annots,
  annotsLoading,
  selectedAnnot,
  onPickHit,
  onPrev,
  onJump,
  onPickAnnot,
  onDeleteAnnot,
  onRecolorAnnot,
  onNotice,
  onClose,
  inputRef,
  onEnter,
  onOpenThumbs,
  bookmarks = [],
  selectedBookmark = null,
  onPickBookmark,
  onDeleteBookmark,
  onAddBookmark,
  onUpdateBookmark,
  onExportBookmarks,
  onImportBookmarks,
  bookmarkBusy = false,
  importErrors = [],
}: Props) {
  const [sort, setSort] = useState<"page" | "time">("page");
  const [collapsed, setCollapsed] = useState(false);
  const [kindFilter, setKindFilter] = useState<"all" | Annot["type"]>("all");
  const [annotQuery, setAnnotQuery] = useState("");
  const kindCounts = useMemo(() => {
    const counts: Array<{ type: Annot["type"]; count: number }> = [];
    for (const annot of annots) {
      const slot = counts.find((item) => item.type === annot.type);
      if (slot) slot.count += 1;
      else counts.push({ type: annot.type, count: 1 });
    }
    return counts.sort((a, b) => b.count - a.count);
  }, [annots]);
  const ordered = useMemo(() => {
    const query = annotQuery.trim().toLowerCase();
    const list = annots.filter((annot) => {
      if (kindFilter !== "all" && annot.type !== kindFilter) return false;
      if (!query) return true;
      const haystack = `${annot.text ?? ""} ${ANNOT_LABEL[annot.type]} 第${annot.page}页`.toLowerCase();
      return haystack.includes(query);
    });
    if (sort === "page") {
      list.sort((a, b) => (a.page - b.page) || (a.createdAt - b.createdAt));
    } else {
      list.sort((a, b) => b.createdAt - a.createdAt);
    }
    return list;
  }, [annots, kindFilter, sort, annotQuery]);

  const copyAnnots = async () => {
    const text = ordered
      .map((a) => `第 ${a.page} 页 · ${ANNOT_LABEL[a.type]} · ${annotSnippet(a)}`)
      .join("\r\n");
    try {
      await invoke("copy_text", { text });
      onNotice?.(`${ordered.length} 条注释清单已复制`);
    } catch (error) {
      onNotice?.(`复制失败：${String(error)}`);
    }
  };

  const title =
    kind === "outline"
      ? "目录"
      : kind === "thumbs"
        ? "缩略图"
        : kind === "search"
          ? "搜索"
          : kind === "bookmarks"
            ? "书签"
            : "注释";

  return (
    <aside className={`sidepanel${collapsed ? " collapsed" : ""}`} aria-label={title}>
      <div className="panel-head">
        <span>{title}</span>
        <div className="panel-head-actions">
          {kind === "thumbs" && (
            <button
              className="iconbtn"
              onClick={() => setCollapsed((c) => !c)}
              aria-label={collapsed ? "展开缩略图栏" : "折叠缩略图栏"}
              title={collapsed ? "展开缩略图栏" : "折叠缩略图栏"}
            >
              {collapsed ? "›" : "‹"}
            </button>
          )}
          <button className="iconbtn" onClick={onClose} aria-label="关闭侧栏">
            <IconClose />
          </button>
        </div>
      </div>

      {kind === "thumbs" && collapsed && (
        <div className="thumb-rail">
          <button className="thumb-rail-page" onClick={() => onJump(currentPage)}>
            {currentPage}
          </button>
          <button className="link-btn" onClick={() => setCollapsed(false)}>
            展开缩略图
          </button>
        </div>
      )}

      {kind === "outline" && (
        <div className="panel-body outline-body">
          {outlineLoading && <div className="panel-empty">正在读取目录…</div>}
          {!outlineLoading && outline && outline.length > 0 && (
            <OutlineRows nodes={outline} depth={0} current={currentPage} onJump={onJump} />
          )}
          {!outlineLoading && (!outline || outline.length === 0) && (
            <div className="panel-empty">
              这份 PDF 没有书签目录。
              <button className="link-btn" onClick={onOpenThumbs}>
                改用缩略图浏览
              </button>
            </div>
          )}
        </div>
      )}

      {kind === "thumbs" && (
        <div className="panel-body">
          <Thumbs doc={doc} numPages={numPages} current={currentPage} onJump={onJump} />
        </div>
      )}

      {kind === "search" && (
        <div className="panel-body search-body">
          <div className="search-box">
            <IconSearch size={16} />
            <input
              ref={inputRef}
              value={query}
              onChange={(e) => onQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  onEnter();
                }
              }}
              placeholder="在全文里搜索…"
              aria-label="全文搜索"
              spellCheck={false}
            />
          </div>
          <div className="search-meta">
            {searching
              ? `正在搜索 ${searched}/${numPages} 页…`
              : hits.length
                ? `${hits.length} 条结果`
                : query
                  ? "没有找到"
                  : "输入关键词开始搜索"}
          </div>
          <div className="search-list">
            {hits.map((h, i) => (
              <button
                key={`${h.page}-${h.index}`}
                data-index={i}
                className={`search-row${i === hitIndex ? " current" : ""}`}
                onClick={() => onPickHit(i)}
              >
                <span className="search-page">第 {h.page} 页</span>
                <span className="search-snippet">
                  <SnippetText text={h.snippet} query={query} />
                </span>
              </button>
            ))}
          </div>
          {query.trim() && !searching && hits.length === 0 && (
            <div className="search-empty">
              没有找到「{query.trim()}」相关内容，换个关键词试试。
            </div>
          )}
          {hits.length > 0 && (
            <div className="search-foot">
              <div className="search-nav">
                <button className="link-btn" onClick={onPrev} aria-label="上一处">
                  上一处
                </button>
                <button className="link-btn" onClick={onEnter} aria-label="下一处">
                  下一处
                </button>
              </div>
              <span className="search-count">
                第 {hitIndex + 1} / 共 {hits.length} 处
              </span>
            </div>
          )}
        </div>
      )}

      {kind === "annots" && (
        <div className="panel-body annots-body">
          <div className="annots-head">
            <span>
              {annotsLoading
                ? "正在读取…"
                : kindFilter === "all" && !annotQuery.trim()
                  ? `${annots.length} 条注释`
                  : `${ordered.length} / ${annots.length} 条`}
            </span>
            <div className="annots-tools">
              <button
                className="annots-copy"
                onClick={() => void copyAnnots()}
                disabled={annotsLoading || ordered.length === 0}
                title="把注释按页序拼成纯文本，方便贴进待办或发给别人"
              >
                复制清单
              </button>
              <div className="annots-sort">
                <button className={sort === "page" ? "on" : ""} onClick={() => setSort("page")}>
                  按页
                </button>
                <button className={sort === "time" ? "on" : ""} onClick={() => setSort("time")}>
                  按时间
                </button>
              </div>
            </div>
          </div>

          {!annotsLoading && annots.length > 0 && (
            <div className="annots-filter" aria-label="按注释类型筛选">
              <button
                className={`annot-chip${kindFilter === "all" ? " on" : ""}`}
                onClick={() => setKindFilter("all")}
              >
                全部<em>{annots.length}</em>
              </button>
              {kindCounts.map((item) => (
                <button
                  key={item.type}
                  className={`annot-chip${kindFilter === item.type ? " on" : ""}`}
                  onClick={() => setKindFilter(item.type)}
                >
                  {ANNOT_LABEL[item.type]}
                  <em>{item.count}</em>
                </button>
              ))}
            </div>
          )}

          {!annotsLoading && annots.length === 0 && (
            <div className="panel-empty">
              还没有注释。选中文字后用高亮，或在上方工具栏里选矩形、画笔、便签。
            </div>
          )}

          {!annotsLoading && annots.length > 0 && (
            <div className="annots-search">
              <input
                value={annotQuery}
                onChange={(event) => setAnnotQuery(event.target.value)}
                placeholder="搜注释内容、页码或类型"
                spellCheck={false}
              />
              {annotQuery.trim() ? (
                <button className="annots-search-clear" onClick={() => setAnnotQuery("")} title="清空搜索">
                  清空
                </button>
              ) : null}
            </div>
          )}

          {!annotsLoading && annots.length > 0 && ordered.length === 0 && (
            <div className="panel-empty">
              {annotQuery.trim()
                ? "没有匹配的注释，换个关键词或切回全部类型。"
                : "这一类还没有注释，换个类型看看。"}
            </div>
          )}

          <div className="annot-list">
            {ordered.map((a) => (
              <div
                key={a.id}
                className={`annot-row${a.id === selectedAnnot ? " current" : ""}`}
              >
                <button className="annot-jump" onClick={() => onPickAnnot(a)}>
                  <span
                    className="annot-dot"
                    style={{ background: a.color }}
                    aria-hidden="true"
                  />
                  <span className="annot-main">
                    <span className="annot-meta">
                      {ANNOT_LABEL[a.type]} · 第 {a.page} 页
                    </span>
                    <span className="annot-text">{annotSnippet(a)}</span>
                  </span>
                </button>
                <button
                  className="annot-del"
                  onClick={() => onDeleteAnnot(a.id)}
                  aria-label="删除这条注释"
                  title="删除"
                >
                  ×
                </button>
                {a.id === selectedAnnot && (
                  <div className="annot-colors">
                    {ANNOT_COLORS.map((c) => (
                      <button
                        key={c}
                        className={`color-dot${a.color === c ? " on" : ""}`}
                        style={{ background: c }}
                        onClick={() => onRecolorAnnot(a.id, c)}
                        aria-label={`改为${c}`}
                      />
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {kind === "bookmarks" && (
        <BookmarkPanel
          bookmarks={bookmarks}
          selectedBookmark={selectedBookmark}
          busy={bookmarkBusy}
          errors={importErrors}
          onPick={onPickBookmark}
          onDelete={onDeleteBookmark}
          onAdd={onAddBookmark}
          onUpdate={onUpdateBookmark}
          onExport={onExportBookmarks}
          onImportFile={onImportBookmarks}
        />
      )}
    </aside>
  );
}

function BookmarkPanel({
  bookmarks,
  selectedBookmark,
  busy,
  errors,
  onPick,
  onDelete,
  onAdd,
  onUpdate,
  onExport,
  onImportFile,
}: {
  bookmarks: Bookmark[];
  selectedBookmark: string | null;
  busy: boolean;
  errors: string[];
  onPick?: (b: Bookmark) => void;
  onDelete?: (id: string) => void;
  onAdd?: () => void;
  onUpdate?: (id: string, patch: Partial<Bookmark>) => void;
  onExport?: (format: "json" | "csv") => void;
  onImportFile?: (file: File) => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const list = orderedBookmarks(bookmarks);

  const handleImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (file) onImportFile?.(file);
  };

  return (
    <div className="panel-body bm-body">
      <div className="bm-toolbar">
        <button className="btn btn-primary bm-add" onClick={onAdd} disabled={busy}>
          <IconBookmark size={14} /> 添加当前页
        </button>
        <div className="bm-io">
          <button
            className="link-btn bm-io-btn"
            onClick={() => onExport?.("json")}
            disabled={busy || bookmarks.length === 0}
          >
            导出 JSON
          </button>
          <button
            className="link-btn bm-io-btn"
            onClick={() => onExport?.("csv")}
            disabled={busy || bookmarks.length === 0}
          >
            导出 CSV
          </button>
          <button className="link-btn bm-io-btn" onClick={() => fileRef.current?.click()} disabled={busy}>
            导入
          </button>
          <input ref={fileRef} type="file" accept=".json,.csv" hidden onChange={handleImport} />
        </div>
      </div>

      {errors.length > 0 && (
        <div className="bm-errors">
          {errors.map((e, i) => (
            <div key={i}>{e}</div>
          ))}
        </div>
      )}

      {list.length === 0 ? (
        <div className="panel-empty">
          还没有书签。翻到想记住的位置，点「添加当前页」存成书签。
          <button className="link-btn" onClick={onAdd}>
            添加第一条书签
          </button>
        </div>
      ) : (
        <div className="bm-list">
          {list.map((b) => (
            <div key={b.id} className={`bm-row${b.id === selectedBookmark ? " current" : ""}`}>
              <div className="bm-row-main">
                <button className="bm-jump" onClick={() => onPick?.(b)}>
                  <span className="bm-page">{b.page}</span>
                  <span className="bm-main">
                    <span className="bm-name">{b.name}</span>
                    {b.note && <span className="bm-note">{b.note}</span>}
                  </span>
                </button>
                <button
                  className="bm-del"
                  aria-label="删除书签"
                  title="删除"
                  disabled={b.id !== selectedBookmark}
                  onClick={() => onDelete?.(b.id)}
                >
                  ×
                </button>
              </div>
              {b.id === selectedBookmark && (
                <div className="bm-edit">
                  <input
                    value={b.name}
                    placeholder="书签名称"
                    onChange={(e) => onUpdate?.(b.id, { name: e.target.value })}
                  />
                  <textarea
                    value={b.note}
                    placeholder="备注（可选）"
                    rows={2}
                    onChange={(e) => onUpdate?.(b.id, { note: e.target.value })}
                  />
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
