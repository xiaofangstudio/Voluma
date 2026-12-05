import { invoke } from "@tauri-apps/api/core";
import type { Annot } from "./annots";

export const IS_TAURI: boolean = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export async function pickPdf(): Promise<string | null> {
  const { open } = await import("@tauri-apps/plugin-dialog");
  const picked = await open({
    multiple: false,
    directory: false,
    title: "打开 PDF",
    filters: [{ name: "PDF 文档", extensions: ["pdf"] }],
  });
  return typeof picked === "string" ? picked : null;
}

export async function readDocument(path: string): Promise<ArrayBuffer> {
  return invoke<ArrayBuffer>("read_document", { path });
}

export async function documentExists(path: string): Promise<boolean> {
  try {
    return invoke<boolean>("file_exists", { path });
  } catch {
    return false;
  }
}

/** 把提取出的纯文本写到用户选择的 .txt，返回字节数。 */
export async function writeTextFile(path: string, contents: string): Promise<number> {
  return invoke<number>("write_text", { path, contents });
}

/** 把 PNG 等二进制写到用户选择的路径，返回字节数。 */
export async function writeBinaryFile(path: string, bytes: Uint8Array): Promise<number> {
  return invoke<number>("write_binary", { path, bytes: Array.from(bytes) });
}

export async function readAnnotations(path: string): Promise<Annot[]> {  return invoke<Annot[]>("read_annotations", { path });
}

export type SaveResult = { annotations: number; bytes: number };

export async function saveAnnotations(
  path: string,
  payload: string,
  backup = true
): Promise<SaveResult> {
  return invoke<SaveResult>("save_annotations", { path, payload, backup });
}

export function baseName(path: string): string {
  const seg = path.split(/[\\/]/).pop() ?? path;
  return seg.replace(/\.pdf$/i, "") || "未命名文档";
}

export type PageResult = { pages: number; bytes: number };
export type FormResult = { fields: number; bytes: number };
export type ExportResult = { bytes: number; removed: number };

export async function documentPageCount(path: string): Promise<number> {
  return invoke<number>("document_page_count", { path });
}

export async function applyPagePlan(
  path: string,
  plan: string,
  backup = true
): Promise<PageResult> {
  return invoke<PageResult>("apply_page_plan", { path, plan, backup });
}

export async function extractPages(
  path: string,
  pages: number[],
  dest: string
): Promise<PageResult> {
  return invoke<PageResult>("extract_pages", { path, pages, dest });
}

export type SplitFile = { path: string; pages: number; bytes: number };
export type SplitResult = { files: SplitFile[]; pages: number };

export type CropRequest = {
  dest: string;
  pages: number[];
  margins: [number, number, number, number];
  resetCrop: boolean;
};

export type SplitRequest = {
  mode: "chunk" | "ranges";
  chunk: number;
  ranges: string[];
  destDir?: string;
  prefix?: string;
};

export async function mergePdfs(inputs: string[], dest: string): Promise<PageResult> {
  return invoke<PageResult>("merge_documents", { inputs, dest });
}

export async function splitPdf(path: string, request: SplitRequest): Promise<SplitResult> {
  return invoke<SplitResult>("split_document", { path, request: JSON.stringify(request) });
}

export async function cropPdf(path: string, request: CropRequest): Promise<PageResult> {
  return invoke<PageResult>("crop_pages", { path, request: JSON.stringify(request) });
}

/** 把会话内的页面旋转增量写回原 PDF（只改 /Rotate，保留 MediaBox/CropBox）。 */
export async function rotatePages(
  path: string,
  rotations: Record<number, number>,
  backup = true
): Promise<PageResult> {
  return invoke<PageResult>("rotate_pages", { path, rotations: JSON.stringify(rotations), backup });
}

export type FormValue = {
  name: string;
  kind: "text" | "checkbox" | "radio" | "choice";
  value: string | boolean | string[];
  multiline?: boolean;
};

export async function saveFormValues(
  path: string,
  payload: string,
  backup = true
): Promise<FormResult> {
  return invoke<FormResult>("save_form_values", { path, payload, backup });
}

export async function flattenForm(
  path: string,
  dest: string,
  payload: string
): Promise<FormResult> {
  return invoke<FormResult>("flatten_form", { path, dest, payload });
}

export async function exportWithoutAnnotations(
  path: string,
  dest: string
): Promise<ExportResult> {
  return invoke<ExportResult>("export_without_annotations", { path, dest });
}

export type BookmarkRow = {
  id: string;
  page: number;
  name: string;
  note: string;
  createdAt: number;
  scrollOffset: number;
};

export async function bookmarksLoad(path: string): Promise<BookmarkRow[]> {
  return invoke<BookmarkRow[]>("bookmarks_load", { path });
}

export async function bookmarksSave(path: string, list: BookmarkRow[]): Promise<void> {
  await invoke("bookmarks_save", { path, bookmarks: JSON.stringify(list) });
}

export function humanSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
