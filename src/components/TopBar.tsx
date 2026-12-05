import React from "react";import {
  BrandMark,
  IconAnnotList,
  IconBookmark,
  IconClose,
  IconContinuous,
  IconCover,
  IconDouble,
  IconEllipse,
  IconExport,
  IconFitWidth,
  IconForm,
  IconHighlight,
  IconMoon,
  IconNote,
  IconOpen,
  IconOutline,
  IconPages,
  IconPen,
  IconPin,
  IconPrint,
  IconRotateCCW,
  IconRotateCW,
  IconRect,
  IconSearch,
  IconSingle,
  IconSpeaker,
  IconStrike,
  IconText,
  IconThumbs,
  IconToolkit,
  IconUnderline,
  IconZoomIn,
  IconZoomOut,
} from "./Icons";
import type { AnnotKind } from "../lib/annots";
import ThemeMenu from "./ThemeMenu";

export type ViewMode = "continuous" | "single" | "double";
export type PanelKind = "outline" | "thumbs" | "search" | "annots" | "bookmarks" | null;
export type AnnotTool = AnnotKind | "none";
export type SaveState = "idle" | "dirty" | "saving" | "saved" | "error" | "preview";

type Props = {
  name: string;
  zoomPct: number;
  mode: ViewMode;
  coverSingle: boolean;
  night: boolean;
  panel: PanelKind;
  tool: AnnotTool;
  saveState: SaveState;
  pagesOpen: boolean;
  toolsOpen: boolean;
  cropOpen: boolean;
  infoOpen: boolean;
  ttsOpen: boolean;
  formsOpen: boolean;
  printOpen: boolean;
  formCount: number;
  exportBusy: boolean;
  textBusy: boolean;
  rotScope: "page" | "all";
  rotCanUndo: boolean;
  onRotateCW: () => void;
  onRotateCCW: () => void;
  onRotateUndo: () => void;
  onRotateScope: (s: "page" | "all") => void;
  onOpen: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onFit: () => void;
  onMode: (m: ViewMode) => void;
  onToggleCover: () => void;
  onNight: () => void;
  onPanel: (p: PanelKind) => void;
  onTool: (t: AnnotTool) => void;
  onPages: () => void;
  onTools: () => void;
  onCrop: () => void;
  onInfo: () => void;
  onTts: () => void;
  onForms: () => void;
  onPrint: () => void;
  onExport: () => void;
  onExportText: () => void;
  onExportImage: (all: boolean) => void;
  imageBusy: boolean;
  onClose: () => void;
};

const TOOLS: { kind: AnnotKind; label: string; keyHint: string; icon: React.ReactNode }[] = [
  { kind: "highlight", label: "高亮", keyHint: "H", icon: <IconHighlight /> },
  { kind: "underline", label: "下划线", keyHint: "U", icon: <IconUnderline /> },
  { kind: "strike", label: "删除线", keyHint: "S", icon: <IconStrike /> },
  { kind: "square", label: "矩形", keyHint: "R", icon: <IconRect /> },
  { kind: "circle", label: "椭圆", keyHint: "O", icon: <IconEllipse /> },
  { kind: "ink", label: "画笔", keyHint: "P", icon: <IconPen /> },
  { kind: "note", label: "便签", keyHint: "N", icon: <IconNote /> },
  { kind: "pin", label: "图钉", keyHint: "I", icon: <IconPin /> },
];

const SAVE_TEXT: Record<SaveState, string> = {
  idle: "",
  dirty: "未保存",
  saving: "保存中…",
  saved: "已保存",
  error: "保存失败",
  preview: "预览模式",
};

function Tip({ text, keyHint }: { text: string; keyHint?: string }) {
  return (
    <span className="tip">
      {text}
      {keyHint ? <kbd>{keyHint}</kbd> : null}
    </span>
  );
}

const TABS = ["开始", "注释", "视图", "页面", "表单", "导出"] as const;
type RibbonTab = (typeof TABS)[number];

function RibbonGroup({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="rb-group">
      <div className="rb-group-body">{children}</div>
      <span className="rb-group-label">{label}</span>
    </div>
  );
}

function RibbonTool({
  icon,
  label,
  onClick,
  active = false,
  disabled = false,
  hint,
  ariaLabel,
}: {
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
  active?: boolean;
  disabled?: boolean;
  hint?: string;
  ariaLabel?: string;
}) {
  return (
    <button
      className={`rb-tool${active ? " active" : ""}`}
      onClick={onClick}
      disabled={disabled}
      aria-pressed={active}
      aria-label={ariaLabel ?? label}
      title={hint ?? label}
    >
      {icon}
      <span>{label}</span>
    </button>
  );
}

export default function TopBar({
  name,
  zoomPct,
  mode,
  coverSingle,
  night,
  panel,
  tool,
  saveState,
  pagesOpen,
  toolsOpen,
  cropOpen,
  infoOpen,
  ttsOpen,
  formsOpen,
  printOpen,
  formCount,
  exportBusy,
  textBusy,
  rotScope,
  rotCanUndo,
  onRotateCW,
  onRotateCCW,
  onRotateUndo,
  onRotateScope,
  onOpen,
  onZoomIn,
  onZoomOut,
  onFit,
  onMode,
  onToggleCover,
  onNight,
  onPanel,
  onTool,
  onPages,
  onTools,
  onCrop,
  onInfo,
  onTts,
  onForms,
  onPrint,
  onExport,
  onExportText,
  onExportImage,
  imageBusy,
  onClose,
}: Props) {
  const [tab, setTab] = React.useState<RibbonTab>("开始");

  return (
    <header className="ribbon-header">
      <div className="vol-titlebar">
        <div className="vol-doc">
          <BrandMark size={20} className="brand" />
          <span className="vol-name" title={name}>
            {name}
          </span>
          {saveState !== "idle" && (
            <span className={`save-chip ${saveState}`} title="注释会直接写入 PDF">
              {SAVE_TEXT[saveState]}
            </span>
          )}
        </div>
        <div className="vol-actions">
          <button className="iconbtn" onClick={onOpen} aria-label="打开">
            <IconOpen />
            <Tip text="打开" keyHint="Ctrl+O" />
          </button>
          <ThemeMenu />
          <button className="iconbtn" onClick={onClose} aria-label="关闭文档">
            <IconClose />
            <Tip text="关闭文档" keyHint="Esc" />
          </button>
        </div>
      </div>

      <nav className="vol-tabs" role="tablist" aria-label="功能区页签">
        {TABS.map((item) => (
          <button
            key={item}
            role="tab"
            aria-selected={tab === item}
            className={tab === item ? "active" : ""}
            onClick={() => setTab(item)}
          >
            {item}
          </button>
        ))}
      </nav>

      <div className="vol-ribbon">
        {tab === "开始" ? (
          <>
            <RibbonGroup label="文件">
              <RibbonTool icon={<IconOpen />} label="打开" onClick={onOpen} />
              <RibbonTool icon={<IconText />} label="文档属性" onClick={onInfo} active={infoOpen} />
              <RibbonTool icon={<IconClose />} label="关闭" onClick={onClose} />
            </RibbonGroup>
            <RibbonGroup label="阅读布局">
              <RibbonTool icon={<IconFitWidth />} label="适应宽度" onClick={onFit} />
              <RibbonTool icon={<IconContinuous />} label="连续" onClick={() => onMode("continuous")} active={mode === "continuous"} />
              <RibbonTool icon={<IconSingle />} label="单页" onClick={() => onMode("single")} active={mode === "single"} />
              <RibbonTool icon={<IconDouble />} label="双页" onClick={() => onMode("double")} active={mode === "double"} ariaLabel="双页对开" />
            </RibbonGroup>
            <RibbonGroup label="显示">
              <RibbonTool icon={<IconCover />} label="封面单页" onClick={onToggleCover} active={mode === "double" && coverSingle} disabled={mode !== "double"} />
              <RibbonTool icon={<IconMoon />} label="夜间" onClick={onNight} active={night} ariaLabel="夜间反转" />
              <RibbonTool icon={<IconOutline />} label="目录" onClick={() => onPanel(panel === "outline" ? null : "outline")} active={panel === "outline"} />
              <RibbonTool icon={<IconThumbs />} label="缩略图" onClick={() => onPanel(panel === "thumbs" ? null : "thumbs")} active={panel === "thumbs"} />
              <RibbonTool icon={<IconSearch />} label="搜索" onClick={() => onPanel(panel === "search" ? null : "search")} active={panel === "search"} />
              <RibbonTool icon={<IconAnnotList />} label="注释列表" onClick={() => onPanel(panel === "annots" ? null : "annots")} active={panel === "annots"} />
              <RibbonTool icon={<IconBookmark />} label="书签" onClick={() => onPanel(panel === "bookmarks" ? null : "bookmarks")} active={panel === "bookmarks"} />
            </RibbonGroup>
            <RibbonGroup label="页面">
              <RibbonTool icon={<IconPages />} label="页面管理" onClick={onPages} active={pagesOpen} />
              <RibbonTool icon={<IconForm />} label="表单字段" onClick={onForms} active={formsOpen} disabled={formCount === 0} ariaLabel="表单" />
            </RibbonGroup>
            <RibbonGroup label="输出">
              <RibbonTool icon={<IconPrint />} label="打印" onClick={onPrint} active={printOpen} />
              <RibbonTool icon={<IconExport />} label="去注释导出" onClick={onExport} disabled={exportBusy} ariaLabel="导出无注释版" />
              <RibbonTool icon={<IconText />} label="导出文本" onClick={onExportText} disabled={textBusy} ariaLabel="导出纯文本" />
              <RibbonTool icon={<IconExport />} label="导出图片" onClick={() => onExportImage(false)} disabled={imageBusy} ariaLabel="当前页导出 PNG" />
              <RibbonTool icon={<IconExport />} label="全部页图片" onClick={() => onExportImage(true)} disabled={imageBusy} ariaLabel="全部页导出 PNG" />
            </RibbonGroup>
          </>
        ) : null}

        {tab === "注释" ? (
          <>
            <RibbonGroup label="标注工具">
              {TOOLS.map((item) => (
                <RibbonTool
                  key={item.kind}
                  icon={item.icon}
                  label={item.label}
                  onClick={() => onTool(tool === item.kind ? "none" : item.kind)}
                  active={tool === item.kind}
                  hint={`${item.label} · ${item.keyHint}`}
                />
              ))}
            </RibbonGroup>
            <RibbonGroup label="注释管理">
              <RibbonTool icon={<IconAnnotList />} label="注释列表" onClick={() => onPanel(panel === "annots" ? null : "annots")} active={panel === "annots"} />
              <RibbonTool icon={<IconSpeaker />} label="朗读" onClick={onTts} active={ttsOpen} />
            </RibbonGroup>
          </>
        ) : null}

        {tab === "视图" ? (
          <>
            <RibbonGroup label="缩放">
              <RibbonTool icon={<IconZoomOut />} label="缩小" onClick={onZoomOut} hint={`缩小 · ${zoomPct}%`} />
              <RibbonTool icon={<IconZoomIn />} label="放大" onClick={onZoomIn} hint={`放大 · ${zoomPct}%`} />
              <RibbonTool icon={<IconFitWidth />} label="适应宽度" onClick={onFit} />
            </RibbonGroup>
            <RibbonGroup label="页面布局">
              <RibbonTool icon={<IconContinuous />} label="连续" onClick={() => onMode("continuous")} active={mode === "continuous"} />
              <RibbonTool icon={<IconSingle />} label="单页" onClick={() => onMode("single")} active={mode === "single"} />
              <RibbonTool icon={<IconDouble />} label="双页" onClick={() => onMode("double")} active={mode === "double"} ariaLabel="双页对开" />
              <RibbonTool icon={<IconCover />} label="封面单页" onClick={onToggleCover} active={mode === "double" && coverSingle} disabled={mode !== "double"} />
            </RibbonGroup>
            <RibbonGroup label="导航窗格">
              <RibbonTool icon={<IconOutline />} label="目录" onClick={() => onPanel(panel === "outline" ? null : "outline")} active={panel === "outline"} />
              <RibbonTool icon={<IconThumbs />} label="缩略图" onClick={() => onPanel(panel === "thumbs" ? null : "thumbs")} active={panel === "thumbs"} />
              <RibbonTool icon={<IconSearch />} label="搜索" onClick={() => onPanel(panel === "search" ? null : "search")} active={panel === "search"} />
              <RibbonTool icon={<IconAnnotList />} label="注释列表" onClick={() => onPanel(panel === "annots" ? null : "annots")} active={panel === "annots"} />
              <RibbonTool icon={<IconBookmark />} label="书签" onClick={() => onPanel(panel === "bookmarks" ? null : "bookmarks")} active={panel === "bookmarks"} />
            </RibbonGroup>
            <RibbonGroup label="显示">
              <RibbonTool icon={<IconMoon />} label="夜间" onClick={onNight} active={night} ariaLabel="夜间反转" />
            </RibbonGroup>
          </>
        ) : null}

        {tab === "页面" ? (
          <>
            <RibbonGroup label="页面">
              <RibbonTool icon={<IconPages />} label="页面管理" onClick={onPages} active={pagesOpen} />
              <RibbonTool icon={<IconThumbs />} label="缩略图" onClick={() => onPanel(panel === "thumbs" ? null : "thumbs")} active={panel === "thumbs"} />
              <RibbonTool icon={<IconOutline />} label="目录" onClick={() => onPanel(panel === "outline" ? null : "outline")} active={panel === "outline"} />
            </RibbonGroup>
            <RibbonGroup label="PDF 工具">
              <RibbonTool icon={<IconToolkit />} label="合并 / 拆分" onClick={onTools} active={toolsOpen} ariaLabel="PDF 工具" />
              <RibbonTool icon={<IconRect />} label="裁边" onClick={onCrop} active={cropOpen} ariaLabel="裁边" />
              <RibbonTool icon={<IconForm />} label="表单字段" onClick={onForms} active={formsOpen} disabled={!formCount} ariaLabel="表单" />
            </RibbonGroup>
            <RibbonGroup label="旋转">
              <RibbonTool icon={<IconRotateCW />} label="顺时针 90°" onClick={onRotateCW} ariaLabel="顺时针旋转 90 度" />
              <RibbonTool icon={<IconRotateCCW />} label="逆时针 90°" onClick={onRotateCCW} ariaLabel="逆时针旋转 90 度" />
              <div className="rb-seg" role="group" aria-label="旋转作用范围">
                <button
                  className={rotScope === "page" ? "on" : ""}
                  onClick={() => onRotateScope("page")}
                  aria-pressed={rotScope === "page"}
                >
                  当前页
                </button>
                <button
                  className={rotScope === "all" ? "on" : ""}
                  onClick={() => onRotateScope("all")}
                  aria-pressed={rotScope === "all"}
                >
                  全部页
                </button>
              </div>
              <RibbonTool icon={<IconRotateCCW />} label="撤销旋转" onClick={onRotateUndo} disabled={!rotCanUndo} ariaLabel="撤销旋转" />
            </RibbonGroup>
            <RibbonGroup label="封面">
              <RibbonTool icon={<IconCover />} label="封面单页" onClick={onToggleCover} active={mode === "double" && coverSingle} disabled={mode !== "double"} />
            </RibbonGroup>
          </>
        ) : null}

        {tab === "表单" ? (
          <>
            <RibbonGroup label="表单">
              <RibbonTool icon={<IconForm />} label="字段面板" onClick={onForms} active={formsOpen} disabled={!formCount} />
              <div className="rb-stats">
                <span>表单字段 <b>{formCount}</b></span>
                <span>{formCount ? "可填写并保存" : "当前 PDF 无表单"}</span>
              </div>
            </RibbonGroup>
            <RibbonGroup label="输出">
              <RibbonTool icon={<IconPrint />} label="打印" onClick={onPrint} active={printOpen} />
              <RibbonTool icon={<IconExport />} label="导出" onClick={onExport} disabled={exportBusy} />
            </RibbonGroup>
          </>
        ) : null}

        {tab === "导出" ? (
          <>
            <RibbonGroup label="输出">
              <RibbonTool icon={<IconExport />} label="无注释版 PDF" onClick={onExport} disabled={exportBusy} />
              <RibbonTool icon={<IconText />} label="纯文本" onClick={onExportText} disabled={textBusy} />
            </RibbonGroup>
            <RibbonGroup label="打印">
              <RibbonTool icon={<IconPrint />} label="打印" onClick={onPrint} active={printOpen} />
            </RibbonGroup>
            <RibbonGroup label="文件">
              <RibbonTool icon={<IconOpen />} label="打开" onClick={onOpen} />
              <RibbonTool icon={<IconClose />} label="关闭" onClick={onClose} />
            </RibbonGroup>
          </>
        ) : null}
      </div>
    </header>
  );
}
