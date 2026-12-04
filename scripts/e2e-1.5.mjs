/**
 * 1.5.0 缩略图栏 / 全文搜索 / 页面旋转 e2e（CDP，Tauri WebView）。
 * 断言链：
 *  缩略图——卡片数、当前页高亮、点击跳页、连续滚动高亮同步、折叠/展开；
 *  搜索——命中数、片段 mark 高亮、点击跳转画布标记、上一处/下一处循环、n/m 计数、空状态；
 *  旋转——单页顺时针、画布宽高互换、撤销回退、全部页顺时针、导出回读 /Rotate=90、
 *         MediaBox/CropBox 不破坏、重开方向正确；控制台 0 错误。
 */
import puppeteer from "puppeteer-core";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { PDFDocument } from "pdf-lib";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const tmp = path.join(root, "tmp-e2e");
fs.mkdirSync(tmp, { recursive: true });
const sample = path.join(tmp, "rot-sample.pdf");
fs.copyFileSync(path.join(root, "assets", "M0-阅读样本.pdf"), sample);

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

const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));

async function clickTab(name) {
  await page.evaluate((n) => {
    const tab = [...document.querySelectorAll(".vol-tabs button")].find((b) => b.textContent.trim() === n);
    tab?.click();
  }, name);
  await sleep(220);
}

async function openTool(aria) {
  await page.click(`.rb-tool[aria-label="${aria}"]`);
  await sleep(350);
}

async function wrapSize(n) {
  return page.evaluate((n) => {
    const el = document.querySelector(`.page-wrap[data-page="${n}"]`);
    return el ? { w: Math.round(el.clientWidth), h: Math.round(el.clientHeight) } : null;
  }, n);
}

try {
  await page.reload({ waitUntil: "networkidle2" });
  await sleep(1000);
  await page.waitForSelector(".welcome", { timeout: 40000 });
  await page.evaluate((pdfPath) => {
    localStorage.setItem(
      "voluma.recents.v1",
      JSON.stringify([{ path: pdfPath, name: "rot-sample", size: 4764, pages: 5, lastPage: 1, zoom: 100, updatedAt: Date.now() }])
    );
  }, sample);
  await page.reload({ waitUntil: "networkidle2" });
  await sleep(1200);
  await page.waitForSelector(".recent-row", { timeout: 10000 });
  await page.click(".recent-row");
  await page.waitForFunction(() => document.querySelectorAll(".page-wrap canvas").length > 0, { timeout: 20000 });
  await sleep(900);

  /* ---------------- 一、缩略图栏 ---------------- */
  await clickTab("视图");
  await openTool("缩略图");
  await sleep(300);

  const thumbCards = await page.$$eval(".thumb", (els) => els.map((e) => Number(e.dataset.page)));
  check(thumbCards.length === 5, `缩略图卡片数 = 5（实际 ${thumbCards.length}）`);

  const currentThumb = await page.$eval(".thumb.current", (e) => Number(e.dataset.page)).catch(() => null);
  check(currentThumb === 1, `当前页缩略图高亮在第 1 页（实际 ${currentThumb}）`);

  // 点击第 3 页缩略图 → 跳页
  await page.click('.thumb[data-page="3"]');
  await sleep(500);
  const pageNo = await page.$eval('input[aria-label="页码"]', (e) => e.value);
  check(pageNo === "3", `点击缩略图跳转到第 3 页（页码框 ${pageNo}）`);
  const thumbAfterJump = await page.$eval(".thumb.current", (e) => Number(e.dataset.page));
  check(thumbAfterJump === 3, `跳转后高亮跟随到第 3 页（实际 ${thumbAfterJump}）`);

  // 连续模式下滚动阅读，高亮随视口同步
  await clickTab("视图");
  await openTool("连续");
  await sleep(400);
  await page.evaluate(() => {
    const sc = document.querySelector(".scroller.continuous") ?? document.scrollingElement;
    sc.scrollTo(0, sc.scrollHeight);
  });
  await sleep(600);
  const thumbSync = await page.$eval(".thumb.current", (e) => Number(e.dataset.page)).catch(() => null);
  check(thumbSync === 5, `滚动到底后缩略图高亮同步到第 5 页（实际 ${thumbSync}）`);

  // 折叠 / 展开
  await page.click('button[aria-label="折叠缩略图栏"]');
  await sleep(250);
  const collapsed = await page.evaluate(() => document.querySelector(".sidepanel")?.classList.contains("collapsed"));
  check(collapsed === true, "缩略图栏已折叠为窄轨");
  const railVisible = await page.$(".thumb-rail").then((e) => !!e);
  check(railVisible, "折叠后显示窄轨与当前页号");
  await page.click('button[aria-label="展开缩略图栏"]');
  await sleep(250);
  const expanded = await page.evaluate(() => !document.querySelector(".sidepanel")?.classList.contains("collapsed"));
  check(expanded === true, "缩略图栏已展开");

  /* ---------------- 二、全文搜索 ---------------- */
  await clickTab("视图");
  await openTool("搜索");
  await sleep(300);
  const input = await page.$('input[aria-label="全文搜索"]');
  await input.click();
  await input.type("Papyra", { delay: 60 });
  await page.waitForFunction(() => document.querySelectorAll(".search-row").length > 0, { timeout: 15000 });
  await sleep(400);

  const hitCount = await page.$$eval(".search-row", (els) => els.length);
  check(hitCount >= 5, `跨页命中 ≥5 处（实际 ${hitCount}）`);

  const snippetMark = await page.$$eval(".search-snippet mark", (els) => els.length);
  check(snippetMark >= 1, `片段内关键词有 mark 高亮（${snippetMark} 处）`);

  const countText = await page.$eval(".search-count", (e) => e.textContent.trim());
  check(/第\s*1\s*\/\s*共\s*\d+\s*处/.test(countText), `计数格式「第 n / 共 m 处」（${countText}）`);

  // 点击第一处命中 → 跳转 + 画布标记
  await page.click(".search-row");
  await sleep(600);
  const canvasHl = await page.$$eval(".textLayer span.hl, .textLayer span.hl-current", (els) => els.length);
  check(canvasHl >= 1, `画布上命中处可见高亮标记（${canvasHl} 个）`);

  // 下一处 / 上一处循环
  const idxBefore = await page.$eval(".search-row.current", (e) => Number(e.dataset.index ?? 0)).catch(() => 0);
  await page.click('button[aria-label="下一处"]');
  await sleep(500);
  const idxNext = await page.$eval(".search-row.current", (e) => Number(e.dataset.index ?? 0)).catch(() => -1);
  check(idxNext !== idxBefore, `下一处前进到下一条（${idxBefore} → ${idxNext}）`);
  await page.click('button[aria-label="上一处"]');
  await sleep(500);
  const idxPrev = await page.$eval(".search-row.current", (e) => Number(e.dataset.index ?? 0)).catch(() => -1);
  check(idxPrev === idxBefore, `上一处回退到原条目（→ ${idxPrev}）`);

  // 空状态
  await input.click();
  await input.evaluate((el) => el.select());
  await input.type("zzzznoresult", { delay: 40 });
  await sleep(800);
  const emptyVisible = await page.$(".search-empty").then((e) => !!e);
  check(emptyVisible, "无结果时显示空状态提示");

  /* ---------------- 三、页面旋转 ---------------- */
  await clickTab("页面");
  await sleep(200);

  const beforeSize = await wrapSize(1);
  check(!!beforeSize && beforeSize.h > beforeSize.w, `旋转前为纵向（${beforeSize?.w}×${beforeSize?.h}）`);

  // 单页顺时针 90°，画布即时变横向
  await page.click('button[aria-label="顺时针旋转 90 度"]');
  await sleep(500);
  const afterCw = await wrapSize(1);
  check(
    afterCw && afterCw.w > afterCw.h,
    `单页顺时针后画布变横向（${beforeSize?.w}×${beforeSize?.h} → ${afterCw?.w}×${afterCw?.h}）`
  );

  // 撤销旋转，回到纵向
  await page.click('button[aria-label="撤销旋转"]');
  await sleep(500);
  const afterUndo = await wrapSize(1);
  check(
    afterUndo && afterUndo.h > afterUndo.w,
    `撤销后回到纵向（${afterUndo?.w}×${afterUndo?.h}）`
  );

  // 切全部页，顺时针 90°，等待写回
  await page.click('.rb-seg button[aria-pressed="false"]');
  await sleep(150);
  await page.click('button[aria-label="顺时针旋转 90 度"]');
  await sleep(1400); // 等待防抖写回 /Rotate

  // 回读导出 PDF：每页 /Rotate=90，MediaBox/CropBox 不破坏
  const outDoc = await PDFDocument.load(fs.readFileSync(sample));
  const count = outDoc.getPageCount();
  let rotOk = true;
  let mediaOk = true;
  for (let i = 0; i < count; i++) {
    const pg = outDoc.getPage(i);
    if (pg.getRotation().angle !== 90) rotOk = false;
    const mb = pg.getMediaBox();
    if (Math.abs(mb.width - 612) > 0.6 || Math.abs(mb.height - 792) > 0.6) mediaOk = false;
  }
  check(rotOk, `回读：全部 ${count} 页 /Rotate=90`);
  check(mediaOk, "回读：MediaBox 保持 612×792 未被破坏");

  // 重开文件：方向正确（横向）
  await page.click('.iconbtn[aria-label="关闭文档"]');
  await sleep(900);
  await page.waitForSelector(".recent-row", { timeout: 10000 });
  await page.reload({ waitUntil: "networkidle2" });
  await sleep(1200);
  await page.waitForSelector(".recent-row", { timeout: 10000 });
  await page.click(".recent-row");
  await page.waitForFunction(() => document.querySelectorAll(".page-wrap canvas").length > 0, { timeout: 20000 });
  await sleep(900);
  const reopenSize = await wrapSize(1);
  check(reopenSize && reopenSize.w > reopenSize.h, `重开后页面保持横向（${reopenSize?.w}×${reopenSize?.h}）`);

  if (errors.length) {
    console.log("page errors", errors);
    check(false, "无页面运行时错误");
  } else {
    check(true, "无页面运行时错误");
  }
} finally {
  await browser.disconnect();
}

console.log(`\nE2E-1.5  PASS=${pass} FAIL=${fail}`);
if (fail > 0) {
  console.log("FAILED:", fails.join(" | "));
  process.exit(1);
}
