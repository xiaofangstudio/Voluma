import React from "react";
import { IconClose, IconRect } from "./Icons";
import type { CropMargins, CropScope } from "../lib/crop";

type MarginKey = keyof CropMargins;

type Props = {
  numPages: number;
  currentPage: number;
  busy: boolean;
  scope: CropScope;
  onScope: (s: CropScope) => void;
  inputs: Record<MarginKey, string>;
  onInput: (key: MarginKey, value: string) => void;
  error: string | null;
  preview: { width: number; height: number } | null;
  canUndo: boolean;
  onUndo: () => void;
  canExport: boolean;
  onExport: () => void;
  onReset: () => void;
  onClose: () => void;
};

const FIELDS: { key: MarginKey; label: string; aria: string }[] = [
  { key: "top", label: "上", aria: "上边距" },
  { key: "right", label: "右", aria: "右边距" },
  { key: "bottom", label: "下", aria: "下边距" },
  { key: "left", label: "左", aria: "左边距" },
];

export default function CropPanel({
  numPages,
  currentPage,
  busy,
  scope,
  onScope,
  inputs,
  onInput,
  error,
  preview,
  canUndo,
  onUndo,
  canExport,
  onExport,
  onReset,
  onClose,
}: Props) {
  return (
    <div
      className="pm-backdrop"
      role="presentation"
      onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}
    >
      <section className="pm glass tk" role="dialog" aria-modal="true" aria-label="裁边">
        <header className="pm-head">
          <div>
            <h2>
              <IconRect /> 裁边
            </h2>
            <div className="pm-sub">去掉页面四周白边 · 只生成新 PDF，不动原件</div>
          </div>
          <button
            className="iconbtn"
            onClick={onClose}
            disabled={busy}
            aria-label="关闭裁边面板"
          >
            <IconClose />
          </button>
        </header>

        <div className="tk-body">
          <div className="tk-segment" role="radiogroup" aria-label="裁边作用域">
            <button
              className={`tk-seg${scope === "page" ? " active" : ""}`}
              onClick={() => onScope("page")}
              role="radio"
              aria-checked={scope === "page"}
              aria-label="裁边当前页"
            >
              当前页（第 {Math.min(Math.max(1, currentPage), numPages)} 页）
            </button>
            <button
              className={`tk-seg${scope === "all" ? " active" : ""}`}
              onClick={() => onScope("all")}
              role="radio"
              aria-checked={scope === "all"}
              aria-label="裁边全部页"
            >
              全部页（{numPages} 页）
            </button>
          </div>

          <div className="tk-margins">
            {FIELDS.map((f) => (
              <div className="tk-margin" key={f.key}>
                <label>{f.label}</label>
                <input
                  type="number"
                  min={0}
                  max={200}
                  step={1}
                  placeholder="0"
                  value={inputs[f.key]}
                  aria-label={`${f.aria} pt`}
                  onChange={(e) => onInput(f.key, e.target.value)}
                />
                <span>pt</span>
              </div>
            ))}
          </div>

          <div className={`tk-hint${error ? " bad" : ""}`} role="status">
            {error
              ? error
              : preview
                ? `裁后可视区域约 ${preview.width.toFixed(1)} × ${preview.height.toFixed(1)} pt`
                : "边距为 0 时不裁切；画布会即时显示可视区域"}
          </div>

          <div className="tk-hint">
            撤销规则：一次打开裁边面板后的所有连续调整合并为一条操作，Ctrl+Z 可整体回退到裁边前；
            导出的新 PDF 写入 CropBox，MediaBox 保持原页面尺寸。
          </div>
        </div>

        <footer className="pm-foot tk-foot">
          <span className="pm-hint">边距单位 pt（PDF 点），范围 0–200。</span>
          <button className="btn btn-ghost" onClick={onUndo} disabled={busy || !canUndo} aria-label="撤销裁边">
            撤销
          </button>
          <button className="btn btn-ghost" onClick={onReset} disabled={busy} aria-label="恢复整页">
            恢复整页
          </button>
          <button className="btn btn-ghost" onClick={onClose} disabled={busy}>
            关闭
          </button>
          <button
            className="btn btn-primary"
            onClick={onExport}
            disabled={busy || !canExport}
            aria-label="导出裁边 PDF"
          >
            {busy ? "正在处理…" : "导出裁边 PDF"}
          </button>
        </footer>
      </section>
    </div>
  );
}
