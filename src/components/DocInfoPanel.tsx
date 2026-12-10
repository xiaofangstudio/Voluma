import { useEffect, useState } from "react";
import { openPdf } from "../lib/pdf";
import { humanSize } from "../lib/tauri";

type Props = {
  data: ArrayBuffer;
  path: string;
  name: string;
  pages: number;
  password?: string;
  onClose: () => void;
  onNotice: (message: string) => void;
};

type InfoRow = { label: string; value: string };

function toDate(value: unknown): string {
  if (typeof value !== "string" || !value.trim()) return "—";
  const raw = value.trim();
  const parsed = raw.startsWith("D:") ? raw.slice(2, 16).replace(/(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})/, "$1-$2-$3 $4:$5:$6") : raw;
  const date = new Date(parsed);
  return Number.isNaN(date.getTime()) ? raw : date.toLocaleString("zh-CN", { hour12: false });
}

export function DocInfoPanel({ data, path, name, pages, password, onClose, onNotice }: Props) {
  const [rows, setRows] = useState<InfoRow[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    void (async () => {
      const base: InfoRow[] = [
        { label: "文件名", value: `${name}.pdf` },
        { label: "路径", value: path },
        { label: "页数", value: String(pages) },
        { label: "大小", value: humanSize(data.byteLength) },
      ];
      try {
        const task = openPdf(data.slice(0), password);
        const doc = await task;
        const meta = await doc.getMetadata().catch(() => null);
        const info = (meta?.info ?? {}) as Record<string, unknown>;
        const pick = (...keys: string[]) => {
          for (const key of keys) {
            const value = info[key];
            if (typeof value === "string" && value.trim()) return value.trim();
          }
          return "—";
        };
        if (!alive) return;
        setRows([
          ...base,
          { label: "标题", value: pick("Title") },
          { label: "作者", value: pick("Author") },
          { label: "主题", value: pick("Subject") },
          { label: "关键词", value: pick("Keywords") },
          { label: "创建程序", value: pick("Creator", "Producer") },
          { label: "PDF 生成器", value: pick("Producer") },
          { label: "创建时间", value: toDate(info.CreationDate) },
          { label: "修改时间", value: toDate(info.ModDate) },
        ]);
      } catch {
        if (alive) setRows([...base, { label: "元数据", value: "读取失败" }]);
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [data, path, name, pages]);

  const copy = async () => {
    const text = rows.map((row) => `${row.label}：${row.value}`).join("\n");
    try {
      await navigator.clipboard.writeText(text);
      onNotice("文档属性已复制");
    } catch {
      onNotice("复制失败，请手动选择文本");
    }
  };

  return (
    <aside className="info-panel" aria-label="文档属性">
      <header>
        <div>
          <strong>文档属性</strong>
          <span>{name}</span>
        </div>
        <button onClick={onClose} title="关闭">关闭</button>
      </header>
      {loading ? (
        <p className="info-loading">正在读取元数据…</p>
      ) : (
        <dl>
          {rows.map((row) => (
            <div key={row.label} className={row.label === "路径" ? "wide" : ""}>
              <dt>{row.label}</dt>
              <dd title={row.value}>{row.value}</dd>
            </div>
          ))}
        </dl>
      )}
      <footer>
        <button onClick={() => void copy()} disabled={loading}>复制全部</button>
      </footer>
    </aside>
  );
}
