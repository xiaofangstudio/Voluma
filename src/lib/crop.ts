/**
 * 1.4 页面裁边（CropBox）共享逻辑。
 *
 * GUI 边距单位是 pt（PDF 点）；后端 crop_pages 的 margins 沿用毫米口径，
 * 导出前用 ptToMm 换算。MediaBox 由后端原样保留，这里只计算可视区域。
 */

export type CropMargins = { top: number; right: number; bottom: number; left: number };

export type CropScope = "page" | "all";

export const MARGIN_MIN = 0;
export const MARGIN_MAX = 200;
/** 裁边后任何一边小于 18pt 都不允许（与后端一致）。 */
export const MIN_CROP_PT = 18;

export const ZERO_MARGINS: CropMargins = { top: 0, right: 0, bottom: 0, left: 0 };

/** pt → mm（后端 CropRequest 口径）。 */
export function ptToMm(pt: number): number {
  return (pt * 25.4) / 72;
}

export type MarginParse = { value: number; error: string | null };

/** 解析单个边距输入：空串按 0；非数字、负数、超上限一律拦截。 */
export function parseMargin(raw: string, label: string): MarginParse {
  const trimmed = raw.trim();
  if (trimmed === "") return { value: 0, error: null };
  const n = Number(trimmed);
  if (!Number.isFinite(n)) return { value: NaN, error: `${label}边距必须是数字` };
  if (n < MARGIN_MIN) return { value: n, error: `${label}边距不能为负` };
  if (n > MARGIN_MAX) return { value: n, error: `${label}边距不能超过 ${MARGIN_MAX} pt` };
  return { value: n, error: null };
}

export type CropRect = {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  width: number;
  height: number;
};

/** 根据 MediaBox 尺寸与四边 pt 边距计算可视 CropBox；越界或过小返回 null。 */
export function cropRectOf(
  base: { w: number; h: number },
  m: CropMargins
): CropRect | null {
  const left = Math.max(0, Math.min(m.left, base.w));
  const right = Math.max(0, Math.min(m.right, base.w));
  const top = Math.max(0, Math.min(m.top, base.h));
  const bottom = Math.max(0, Math.min(m.bottom, base.h));
  const x0 = left;
  const y0 = bottom;
  const x1 = base.w - right;
  const y1 = base.h - top;
  const width = x1 - x0;
  const height = y1 - y0;
  if (width < MIN_CROP_PT || height < MIN_CROP_PT) return null;
  return { x0, y0, x1, y1, width, height };
}

/** 校验四边输入，返回第一条错误；全部通过返回 null。 */
export function validateMargins(
  inputs: Record<keyof CropMargins, string>,
  base: { w: number; h: number }
): string | null {
  const labels: Record<keyof CropMargins, string> = {
    top: "上",
    right: "右",
    bottom: "下",
    left: "左",
  };
  const nums = {} as CropMargins;
  for (const key of ["top", "right", "bottom", "left"] as const) {
    const parsed = parseMargin(inputs[key], labels[key]);
    if (parsed.error) return parsed.error;
    nums[key] = parsed.value;
  }
  if (!cropRectOf(base, nums)) return "边距太大，裁完页面不足 18pt";
  return null;
}

/* ---------- 画布即时可视区域（CSS 裁剪） ---------- */

type SizeMap = Map<number, { w: number; h: number }>;

const INNER_CLASS = "crop-inner";

function ensureInner(wrap: HTMLElement): HTMLDivElement {
  let inner = wrap.querySelector<HTMLDivElement>(`:scope > .${INNER_CLASS}`);
  if (!inner) {
    inner = document.createElement("div");
    inner.className = INNER_CLASS;
    while (wrap.firstChild) inner.appendChild(wrap.firstChild);
    wrap.appendChild(inner);
  }
  inner.style.position = "absolute";
  inner.style.top = "0";
  inner.style.left = "0";
  return inner;
}

function resetWrap(wrap: HTMLElement): void {
  const inner = wrap.querySelector<HTMLDivElement>(`:scope > .${INNER_CLASS}`);
  if (inner) {
    while (inner.firstChild) wrap.appendChild(inner.firstChild);
    inner.remove();
  }
  wrap.style.overflow = "";
  wrap.style.width = "";
  wrap.style.height = "";
}

/**
 * 把当前裁切边距反映到阅读画布：命中作用域的页包一层裁剪视口并按可视区域收窄；
 * 未命中或已撤销的页恢复原样。返回被裁剪的页号列表，便于断言。
 */
export function applyCropVisual(opts: {
  root: HTMLElement | null;
  margins: CropMargins;
  scope: CropScope;
  currentPage: number;
  sizes: SizeMap;
  active: boolean;
}): number[] {
  const { root, margins, scope, currentPage, sizes, active } = opts;
  if (!root) return [];
  const wraps = root.querySelectorAll<HTMLElement>(".page-wrap[data-page]");
  const applied: number[] = [];
  const allZero = Object.values(margins).every((v) => v <= 0.0001);

  wraps.forEach((wrap) => {
    const n = Number(wrap.dataset.page);
    if (!active || allZero) {
      resetWrap(wrap);
      return;
    }
    const inScope = scope === "all" || n === currentPage;
    if (!inScope) {
      resetWrap(wrap);
      return;
    }
    const base = sizes.get(n) ?? { w: 612, h: 792 };
    const rect = cropRectOf(base, margins);
    if (!rect) {
      resetWrap(wrap);
      return;
    }
    const inner = ensureInner(wrap);
    // 以完整内层宽度算比例，避免二次应用时读到已收窄的外层宽度
    const cssW = inner.clientWidth || wrap.clientWidth || base.w;
    const scale = cssW / base.w;
    const innerW = base.w * scale;
    const innerH = base.h * scale;
    inner.style.width = `${innerW}px`;
    inner.style.height = `${innerH}px`;
    inner.style.transform = `translate(${-margins.left * scale}px, ${-margins.top * scale}px)`;
    wrap.style.overflow = "hidden";
    wrap.style.width = `${rect.width * scale}px`;
    wrap.style.height = `${rect.height * scale}px`;
    applied.push(n);
  });
  return applied;
}
