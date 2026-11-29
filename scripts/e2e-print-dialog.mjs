/**
 * 1.4.0 打印对话框替身验证（不再驱动 WebView2 原生打印预览）。
 * 拦截 window.print，直接驱动打印 DOM 构建与分页路径，断言页数与版式：
 *   fit  → 5 个 .print-page；two → 3 张 .print-sheet（5 单元格）；four → 2 张 .print-sheet（5 单元格）。
 * 真机手测步骤与预期见 BUILD.md「打印真机手测」。
 */
import puppeteer from "puppeteer-core";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sample = path.join(root, "assets", "M0-阅读样本.pdf");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0;
let fail = 0;
const fails = [];
function check(cond, label) {
  if (cond) {
    pass++;
    console.log(`PASS  ${label}`);
  } else {
    fail++;
    fails.push(label);
    console.log(`FAIL  ${label}`);
  }
}

const ports = ["9444", "9333"];
let browser;
let page;
for (const port of ports) {
  try {
    browser = await puppeteer.connect({ browserURL: `http://127.0.0.1:${port}`, defaultViewport: null });
    const pages = await browser.pages();
    page = pages.find((x) => x.url().includes("1420") || x.url().includes("tauri")) ?? pages[0];
    break;
  } catch {
    browser = null;
  }
}
if (!browser) throw new Error("无法连接 CDP（9444/9333）");

async function openPanel() {
  await page.keyboard.down("Control");
  await page.keyboard.press("P");
  await page.keyboard.up("Control");
  await page.waitForSelector(".print-panel", { timeout: 5000 });
  await sleep(250);
}

async function pickLayout(label) {
  await page.evaluate((text) => {
    const btn = [...document.querySelectorAll(".print-layout")].find((b) => b.textContent.includes(text));
    btn?.click();
  }, label);
  await sleep(150);
}

async function runPrint() {
  await page.evaluate(() => {
    const btn = [...document.querySelectorAll(".print-panel .btn-primary")].find((x) => x.textContent?.includes("打印"));
    btn?.click();
  });
  await page.waitForSelector("#voluma-print", { timeout: 20000 });
  await sleep(400);
}

try {
  await page.reload({ waitUntil: "networkidle2" });
  await sleep(1000);
  await page.waitForSelector(".welcome", { timeout: 40000 });
  await page.evaluate((pdfPath) => {
    localStorage.setItem("voluma.recents.v1", JSON.stringify([{ path: pdfPath, name: "M0-阅读样本", size: 4764, pages: 5, lastPage: 1, zoom: 100, updatedAt: Date.now() }]));
  }, sample);
  await page.reload({ waitUntil: "networkidle2" });
  await sleep(1200);
  await page.waitForSelector(".recent-row", { timeout: 10000 });
  await page.click(".recent-row");
  await page.waitForFunction(() => document.querySelectorAll(".page-wrap canvas").length > 0, { timeout: 20000 });
  await sleep(800);

  // 拦截原生打印：记录调用，但不打开 WebView2 预览模态
  await page.evaluate(() => {
    window.__printCalled = 0;
    window.print = () => { window.__printCalled += 1; };
  });

  // fit 版式：5 页各一张
  await openPanel();
  await pickLayout("适应纸张");
  await runPrint();
  const fit = await page.evaluate(() => ({
    called: window.__printCalled,
    root: !!document.querySelector("#voluma-print"),
    cls: document.querySelector("#voluma-print")?.className ?? "",
    pages: document.querySelectorAll("#voluma-print .print-page").length,
    sheets: document.querySelectorAll("#voluma-print .print-sheet").length,
    cells: document.querySelectorAll("#voluma-print .print-cell").length,
  }));
  check(fit.called >= 1, "window.print 替身被调用（未弹原生预览）");
  check(fit.root && fit.cls.includes("layout-fit"), `打印 DOM 已构建（${fit.cls}）`);
  check(fit.pages === 5, `fit 版式 5 个打印页（${fit.pages}）`);

  // two 版式：5 页 → 3 张纸，5 单元格
  await openPanel();
  await pickLayout("每张 2 页");
  await runPrint();
  const two = await page.evaluate(() => ({
    sheets: document.querySelectorAll("#voluma-print .print-sheet").length,
    cells: document.querySelectorAll("#voluma-print .print-cell").length,
  }));
  check(two.sheets === 3, `two 版式 3 张纸（${two.sheets}）`);
  check(two.cells === 5, `two 版式 5 个页面单元格（${two.cells}）`);

  // four 版式：5 页 → 2 张纸，5 单元格
  await openPanel();
  await pickLayout("每张 4 页");
  await runPrint();
  const four = await page.evaluate(() => ({
    sheets: document.querySelectorAll("#voluma-print .print-sheet").length,
    cells: document.querySelectorAll("#voluma-print .print-cell").length,
  }));
  check(four.sheets === 2, `four 版式 2 张纸（${four.sheets}）`);
  check(four.cells === 5, `four 版式 5 个页面单元格（${four.cells}）`);

  // 清场：打印 DOM 被移除
  await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
  await sleep(300);
  const cleared = await page.evaluate(() => !document.querySelector("#voluma-print"));
  check(cleared, "打印 DOM 已清场");
} finally {
  await browser.disconnect();
}

console.log(`\nE2E-PRINT-DIALOG  PASS=${pass} FAIL=${fail}`);
if (fail > 0) {
  console.log("FAILED:", fails.join(" | "));
  process.exit(1);
}
