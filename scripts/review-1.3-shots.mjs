import puppeteer from "puppeteer-core";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sample = path.join(root, "tmp-e2e", "bookmark-sample.pdf");
const outDir = path.join(root, "review-1.3");
fs.mkdirSync(outDir, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const b = await puppeteer.connect({ browserURL: "http://127.0.0.1:9444", defaultViewport: null });
const p = (await b.pages()).find((x) => x.url().includes("tauri") || x.url().includes("1420"));

await p.evaluate((pdfPath) => {
  localStorage.setItem("voluma.recents.v1", JSON.stringify([{ path: pdfPath, name: "bookmark-sample", size: 4764, pages: 5, lastPage: 1, zoom: 100, updatedAt: Date.now() }]));
}, sample);
await p.reload({ waitUntil: "networkidle2" });
await sleep(1000);
await p.waitForSelector(".recent-row", { timeout: 10000 });
await p.click(".recent-row");
await p.waitForFunction(() => document.querySelectorAll(".page-wrap canvas").length > 0, { timeout: 20000 });
await sleep(800);

// 列表态：确保有 3 条书签
await p.click('.rb-tool[title="书签"]');
await sleep(400);
const existing = await p.evaluate(() => document.querySelectorAll(".bm-row").length);
for (let i = existing; i < 3; i++) {
  await p.click(".bm-add");
  await sleep(300);
}

await p.setViewport({ width: 1600, height: 1000, deviceScaleFactor: 1 });
await sleep(500);
await p.screenshot({ path: path.join(outDir, "1600-list.png") });
console.log("saved 1600-list.png");

await p.setViewport({ width: 900, height: 760, deviceScaleFactor: 1 });
await sleep(500);
await p.screenshot({ path: path.join(outDir, "900-list.png") });
console.log("saved 900-list.png");

// 空状态：清空书签库后重开
await p.evaluate((pdfPath) => window.__TAURI_INTERNALS__.invoke("bookmarks_save", { path: pdfPath, bookmarks: "[]" }), sample);
await p.reload({ waitUntil: "networkidle2" });
await sleep(1000);
await p.waitForSelector(".recent-row", { timeout: 10000 });
await p.click(".recent-row");
await p.waitForFunction(() => document.querySelectorAll(".page-wrap canvas").length > 0, { timeout: 20000 });
await sleep(800);
await p.click('.rb-tool[title="书签"]');
await sleep(400);

await p.setViewport({ width: 1600, height: 1000, deviceScaleFactor: 1 });
await sleep(500);
await p.screenshot({ path: path.join(outDir, "1600-empty.png") });
console.log("saved 1600-empty.png");

await p.setViewport({ width: 900, height: 760, deviceScaleFactor: 1 });
await sleep(500);
await p.screenshot({ path: path.join(outDir, "900-empty.png") });
console.log("saved 900-empty.png");

await b.disconnect();
