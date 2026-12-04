/**
 * 1.5.0 验收截图：1600×1000 与 900×760，三态——缩略图栏（当前页高亮）、
 * 搜索结果列表（片段 mark 高亮 + n/m 计数）、旋转后画布。
 */
import puppeteer from "puppeteer-core";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const tmp = path.join(root, "tmp-e2e");
fs.mkdirSync(tmp, { recursive: true });
const sample = path.join(tmp, "shot-1.5.pdf");
fs.copyFileSync(path.join(root, "assets", "M0-阅读样本.pdf"), sample);
const outDir = path.join(root, "review-1.5");
fs.mkdirSync(outDir, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const b = await puppeteer.connect({ browserURL: "http://127.0.0.1:9444", defaultViewport: null });
const p = (await b.pages()).find((x) => x.url().includes("tauri") || x.url().includes("1420"));

async function clickTab(name) {
  await p.evaluate((n) => {
    const tab = [...document.querySelectorAll(".vol-tabs button")].find((x) => x.textContent.trim() === n);
    tab?.click();
  }, name);
  await sleep(220);
}

async function openTool(aria) {
  await p.click(`.rb-tool[aria-label="${aria}"]`);
  await sleep(350);
}

async function ensureDoc() {
  const opened = await p.evaluate(() => document.querySelectorAll(".page-wrap canvas").length > 0);
  if (opened) return;
  await p.waitForSelector(".recent-row", { timeout: 10000 });
  await p.click(".recent-row");
  await p.waitForFunction(() => document.querySelectorAll(".page-wrap canvas").length > 0, { timeout: 20000 });
  await sleep(800);
}

try {
  await p.evaluate((pdfPath) => {
    localStorage.setItem("voluma.recents.v1", JSON.stringify([{ path: pdfPath, name: "shot-1.5", size: 4764, pages: 5, lastPage: 1, zoom: 100, updatedAt: Date.now() }]));
  }, sample);
  await p.reload({ waitUntil: "networkidle2" });
  await sleep(1000);
  await ensureDoc();

  for (const [w, h, tag] of [[1600, 1000, "1600"], [900, 760, "900"]]) {
    await p.setViewport({ width: w, height: h, deviceScaleFactor: 1 });
    await sleep(400);
    await ensureDoc();

    // 态一：缩略图栏（当前页高亮）
    await clickTab("视图");
    await openTool("缩略图");
    await sleep(300);
    await p.screenshot({ path: path.join(outDir, `${tag}-thumbs.png`) });
    console.log(`saved ${tag}-thumbs.png`);

    // 态二：搜索结果列表（片段 mark + n/m 计数）
    await openTool("搜索");
    await sleep(300);
    const input = await p.$('input[aria-label="全文搜索"]');
    await input.click();
    await input.type("Papyra", { delay: 60 });
    await p.waitForFunction(() => document.querySelectorAll(".search-row").length > 0, { timeout: 15000 });
    await sleep(500);
    await p.screenshot({ path: path.join(outDir, `${tag}-search.png`) });
    console.log(`saved ${tag}-search.png`);

    // 态三：旋转后画布（全部页顺时针 90°）
    await clickTab("页面");
    await sleep(200);
    await p.click('.rb-seg button[aria-pressed="false"]');
    await sleep(150);
    await p.click('button[aria-label="顺时针旋转 90 度"]');
    await sleep(700);
    await p.screenshot({ path: path.join(outDir, `${tag}-rotated.png`) });
    console.log(`saved ${tag}-rotated.png`);

    // 复位：关闭文档，恢复未旋转样本，下一轮重新打开
    await p.click('.iconbtn[aria-label="关闭文档"]');
    await sleep(800);
    fs.copyFileSync(path.join(root, "assets", "M0-阅读样本.pdf"), sample);
  }
} finally {
  await b.disconnect();
}
