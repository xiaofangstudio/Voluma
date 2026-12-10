import React, { useState } from "react";
import { BrandMark, IconDoc, IconOpen } from "./Icons";
import ThemeMenu from "./ThemeMenu";
import { RecentItem, relativeTime } from "../lib/recents";
import { humanSize } from "../lib/tauri";

type Props = {
  recents: RecentItem[];
  onOpenPicker: () => void;
  onOpenRecent: (item: RecentItem) => void;
  onClearRecents: () => void;
  onRemoveRecent: (path: string) => void;
  busy: boolean;
};

export default function Welcome({ recents, onOpenPicker, onOpenRecent, onClearRecents, onRemoveRecent, busy }: Props) {
  const cards = recents.slice(0, 8);
  const [confirmClear, setConfirmClear] = useState(false);

  return (
    <div className="welcome">
      <aside className="welcome-rail">
        <div className="welcome-brand">
          <BrandMark size={40} />
          <div>
            <h1>Voluma</h1>
            <p>PDF 工作台</p>
          </div>
        </div>

        <div className="welcome-actions">
          <button className="btn btn-primary" onClick={onOpenPicker} disabled={busy}>
            <IconOpen size={18} />
            {busy ? "正在打开…" : "打开 PDF"}
          </button>
        </div>

        <section className="welcome-recent" aria-label="最近文件">
          <div className="welcome-recent-head">
            <h2>最近文件</h2>
            {recents.length > 0 && (
              <button
                className={"recent-clear" + (confirmClear ? " is-confirm" : "")}
                onClick={() => {
                  if (!confirmClear) {
                    setConfirmClear(true);
                    window.setTimeout(() => setConfirmClear(false), 3000);
                    return;
                  }
                  setConfirmClear(false);
                  onClearRecents();
                }}
              >
                {confirmClear ? "再点一次清空" : "清空记录"}
              </button>
            )}
          </div>
          {recents.length === 0 && (
            <div className="welcome-empty">
              还没有打开过文件。
              <br />
              按 Ctrl+O 选一份 PDF 开始。
            </div>
          )}
          {recents.map((r) => (
            <div
              key={r.path}
              className="recent-row"
              role="button"
              tabIndex={0}
              onClick={() => onOpenRecent(r)}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  onOpenRecent(r);
                }
              }}
              title={r.path}
            >
              <span className="mini">
                {r.cover ? <img src={r.cover} alt="" draggable={false} /> : <IconDoc size={16} />}
              </span>
              <span className="meta">
                <span className="nm">{r.name}</span>
                <span className="pg">
                  读到 {r.lastPage}/{r.pages || "?"} 页 · {relativeTime(r.updatedAt)}
                </span>
              </span>
              <button
                type="button"
                className="recent-remove"
                title="从最近记录移除（不删除文件）"
                aria-label={`从最近记录移除 ${r.name}`}
                onClick={(event) => {
                  event.stopPropagation();
                  onRemoveRecent(r.path);
                }}
              >
                ×
              </button>
            </div>
          ))}
        </section>

        <div className="welcome-foot">
          <span>本地优先 · 零账号</span>
          <span className="welcome-foot-right">
            <ThemeMenu variant="chip" placement="up" />
            <span>v1.14.0</span>
          </span>
        </div>
      </aside>

      <main className="welcome-main">
        <div className="welcome-hero">
          <h2>
            看 PDF、标重点、<em>交出去</em>——
            <br />
            不用再装 Acrobat。
          </h2>
          <p>
            阅读、注释、页面管理、表单、打印，五件事做到顺手。文件只留在你自己这台电脑上。
          </p>
        </div>

        {cards.length === 0 ? (
          <div className="card-wall-empty">
            最近打开的 PDF 会出现在这里。
            <br />
            封面取自第一页，进度会记到关闭前的那一页。
          </div>
        ) : (
          <div className="card-wall">
            {cards.map((r, i) => (
              <button
                key={r.path}
                className="pdf-card"
                style={{ animationDelay: `${i * 40}ms` }}
                onClick={() => onOpenRecent(r)}
                title={r.path}
              >
                <span className="cover">
                  {r.cover ? (
                    <img src={r.cover} alt="" draggable={false} />
                  ) : (
                    <BrandMark size={44} />
                  )}
                </span>
                <span className="info">
                  <span className="t">{r.name}</span>
                  <span className="s">
                    {r.pages ? `${r.pages} 页` : "页数未知"} · {humanSize(r.size)}
                  </span>
                  <span className="bar">
                    <i
                      style={{
                        width: `${r.pages ? Math.min(100, Math.max(2, (r.lastPage / r.pages) * 100)) : 2}%`,
                      }}
                    />
                  </span>
                </span>
              </button>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}

