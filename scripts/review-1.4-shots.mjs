/**
 * 1.4.0 裁边验收截图：1600×1000 与 900×760，各三态——面板（四边输入 + 作用域切换）、
 * 裁后画布态、非法输入错误态。
 */
import puppeteer from "puppeteer-core";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const tmp = path.join(root, "tmp-e2e");
fs.mkdirSync(tmp, { recursive: true });
const sample = path.join(tmp, "crop-shot.pdf");
fs.copyFileSync(path.join(root, "assets", "M0-阅读样本.pdf"), sample);
const outDir = path.join(root, "review-1.4");
fs.mkdirSync(outDir, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const b = await puppeteer.connect({ browserURL: "http://127.0.0.1:9444", defaultViewport: null });
const p = (await b.pages()).find((x) => x.url().includes("tauri") || x.url().includes("1420"));

async function setMargin(key, value) {
  const aria = { top: "上边距", right: "右边距", bottom: "下边距", left: "左边距" }[key];
  const input = await p.$(`input[aria-label="${aria} pt"]`);
  await input.click();
  await input.evaluate((el) => el.select());
  await p.type(`input[aria-label="${aria} pt"]`, String(value));
  await sleep(120);
}

async function openPanel() {
  await p.evaluate(() => {
    const tab = [...document.querySelectorAll(".vol-tabs button")].find((x) => x.textContent.trim() === "页面");
    tab?.click();
  });
  await sleep(220);
  await p.click('.rb-tool[aria-label="裁边"]');
  await sleep(400);
}

async function closePanel() {
  await p.click('button[aria-label="关闭裁边面板"]');
  await sleep(250);
}

try {
  await p.evaluate((pdfPath) => {
    localStorage.setItem("voluma.recents.v1", JSON.stringify([{ path: pdfPath, name: "crop-shot", size: 4764, pages: 5, lastPage: 1, zoom: 100, updatedAt: Date.now() }]));
  }, sample);
  await p.reload({ waitUntil: "networkidle2" });
  await sleep(1000);
  await p.waitForSelector(".recent-row", { timeout: 10000 });
  await p.click(".recent-row");
  await p.waitForFunction(() => document.querySelectorAll(".page-wrap canvas").length > 0, { timeout: 20000 });
  await sleep(800);

  for (const [w, h, tag] of [[1600, 1000, "1600"], [900, 760, "900"]]) {
    await p.setViewport({ width: w, height: h, deviceScaleFactor: 1 });
    await sleep(400);
    await openPanel();

    // 态一：面板初始（四边输入空 + 单页/全部页切换）
    await p.screenshot({ path: path.join(outDir, `${tag}-panel.png`) });
    console.log(`saved ${tag}-panel.png`);

    // 态二：裁后画布态
    await setMargin("top", "30");
    await setMargin("right", "24");
    await setMargin("bottom", "30");
    await setMargin("left", "24");
    await sleep(500);
    await p.screenshot({ path: path.join(outDir, `${tag}-cropped.png`) });
    console.log(`saved ${tag}-cropped.png`);

    // 态三：非法输入错误态（超 200pt）
    await setMargin("left", "300");
    await sleep(300);
    await p.screenshot({ path: path.join(outDir, `${tag}-error.png`) });
    console.log(`saved ${tag}-error.png`);

    await closePanel();
  }
} finally {
  await b.disconnect();
}
