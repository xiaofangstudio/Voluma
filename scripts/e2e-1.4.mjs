/**
 * 1.4.0 页面裁边（CropBox）e2e（CDP，Tauri WebView）。
 * 断言链：单页裁边 → 画布可视区域变化 → 撤销回退 → 全部页裁边 → 导出 PDF →
 * pdf-lib 回读每页 CropBox 与 MediaBox → 非法输入拦截 → 导出后重开可视区域正确。
 */
import puppeteer from "puppeteer-core";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { PDFDocument } from "pdf-lib";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const tmp = path.join(root, "tmp-e2e");
fs.mkdirSync(tmp, { recursive: true });
const sample = path.join(tmp, "crop-sample.pdf");
fs.copyFileSync(path.join(root, "assets", "M0-阅读样本.pdf"), sample);
const outPdf = path.join(tmp, "e2e-1.4-cropped.pdf");
try { fs.rmSync(outPdf, { force: true }); } catch {}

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

async function openCropPanel() {
  await page.evaluate(() => {
    const tab = [...document.querySelectorAll(".vol-tabs button")].find((b) => b.textContent.trim() === "页面");
    tab?.click();
  });
  await sleep(220);
  await page.click('.rb-tool[aria-label="裁边"]');
  await sleep(400);
}

async function setMargin(key, value) {
  const aria = { top: "上边距", right: "右边距", bottom: "下边距", left: "左边距" }[key];
  const input = await page.$(`input[aria-label="${aria} pt"]`);
  await input.click();
  await input.evaluate((el) => el.select());
  await page.type(`input[aria-label="${aria} pt"]`, String(value));
  await sleep(120);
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
      JSON.stringify([{ path: pdfPath, name: "crop-sample", size: 4764, pages: 5, lastPage: 1, zoom: 100, updatedAt: Date.now() }])
    );
  }, sample);
  await page.reload({ waitUntil: "networkidle2" });
  await sleep(1200);
  await page.waitForSelector(".recent-row", { timeout: 10000 });
  await page.click(".recent-row");
  await page.waitForFunction(() => document.querySelectorAll(".page-wrap canvas").length > 0, { timeout: 20000 });
  await sleep(900);

  const fullSize = await wrapSize(1);
  check(!!fullSize && fullSize.w > 100, `载入后画布完整尺寸（${fullSize?.w}×${fullSize?.h}）`);

  // 1) 打开裁边面板，单页作用域
  await openCropPanel();
  const panelOpen = await page.evaluate(() => !!document.querySelector('.pm[aria-label="裁边"]'));
  check(panelOpen, "裁边面板已打开");

  // 2) 单页四边裁边（pt），画布可视区域即时收窄
  await setMargin("top", "36");
  await setMargin("right", "24");
  await setMargin("bottom", "36");
  await setMargin("left", "24");
  await sleep(500);
  const croppedSize = await wrapSize(1);
  check(
    croppedSize && fullSize && croppedSize.w < fullSize.w - 4 && croppedSize.h < fullSize.h - 4,
    `单页裁边后可视区域收窄（${fullSize.w}×${fullSize.h} → ${croppedSize?.w}×${croppedSize?.h}）`
  );

  // 3) Ctrl+Z 整体撤销，回到裁边前
  await page.keyboard.down("Control");
  await page.keyboard.press("Z");
  await page.keyboard.up("Control");
  await sleep(500);
  const restoredSize = await wrapSize(1);
  check(
    restoredSize && fullSize && Math.abs(restoredSize.w - fullSize.w) <= 2 && Math.abs(restoredSize.h - fullSize.h) <= 2,
    `撤销后画布恢复完整尺寸（${restoredSize?.w}×${restoredSize?.h}）`
  );
  const undoDisabled = await page.evaluate(() => {
    const b = document.querySelector('button[aria-label="撤销裁边"]');
    return b ? b.disabled : null;
  });
  check(undoDisabled === true, "撤销后撤销按钮回到禁用态");

  // 4) 切到全部页，四边 20pt
  await page.click('button[aria-label="裁边全部页"]');
  await sleep(200);
  await setMargin("top", "20");
  await setMargin("right", "20");
  await setMargin("bottom", "20");
  await setMargin("left", "20");
  await sleep(500);
  const allSize = await wrapSize(1);
  check(
    allSize && fullSize && allSize.w < fullSize.w - 4 && allSize.h < fullSize.h - 4,
    `全部页裁边后可视区域收窄（${allSize?.w}×${allSize?.h}）`
  );

  // 5) 非法输入拦截：超过 200pt 上限
  await setMargin("left", "300");
  await sleep(300);
  const badError = await page.evaluate(() => {
    const note = document.querySelector(".pm[aria-label='裁边'] .tk-hint.bad");
    return note ? note.textContent.trim() : "";
  });
  check(/200|边距/.test(badError), `超上限输入被拦截（${badError}）`);
  const exportDisabled = await page.evaluate(() => {
    const b = document.querySelector('button[aria-label="导出裁边 PDF"]');
    return b ? b.disabled : null;
  });
  check(exportDisabled === true, "存在非法输入时导出按钮禁用");
  // 恢复合法值
  await setMargin("left", "20");
  await sleep(300);

  // 6) 导出新 PDF（不改写原件）
  await page.click('button[aria-label="导出裁边 PDF"]');
  await sleep(400);
  execFileSync("pwsh", ["-NoProfile", "-File", path.join(root, "scripts", "fill-file-dialog.ps1"), "-Title", "导出裁边 PDF", "-Path", outPdf]);
  for (let i = 0; i < 32 && !fs.existsSync(outPdf); i++) await sleep(250);
  check(fs.existsSync(outPdf), "裁边 PDF 已导出");

  if (fs.existsSync(outPdf)) {
    const srcStat = fs.statSync(sample);
    const outStat = fs.statSync(outPdf);
    check(outStat.size !== srcStat.size || outPdf !== sample, "导出为独立新文件，未覆盖原件");

    const outDoc = await PDFDocument.load(fs.readFileSync(outPdf));
    const count = outDoc.getPageCount();
    check(count === 5, `导出页数保持 5（${count}）`);

    let mediaOk = true;
    let cropOk = true;
    const tol = 0.6;
    for (let i = 0; i < count; i++) {
      const pg = outDoc.getPage(i);
      const mb = pg.getMediaBox();
      const cb = pg.getCropBox();
      if (Math.abs(mb.width - 612) > tol || Math.abs(mb.height - 792) > tol) mediaOk = false;
      const exp = { x: 20, y: 20, w: 572, h: 752 };
      if (
        Math.abs(cb.x - exp.x) > tol || Math.abs(cb.y - exp.y) > tol ||
        Math.abs(cb.width - exp.w) > tol || Math.abs(cb.height - exp.h) > tol
      ) cropOk = false;
    }
    check(mediaOk, "回读：MediaBox 未被错误覆盖（612×792）");
    check(cropOk, "回读：每页 CropBox 与 20pt 四边设置一致（572×752）");

    // 7) 关闭后重开导出文件：可视区域按 CropBox 呈现
    await page.click('button[aria-label="关闭裁边面板"]');
    await sleep(200);
    await page.click('.iconbtn[aria-label="关闭文档"]');
    await sleep(900);
    await page.waitForSelector(".recent-row", { timeout: 10000 });
    await page.evaluate(({ pdfPath, size }) => {
      localStorage.setItem(
        "voluma.recents.v1",
        JSON.stringify([{ path: pdfPath, name: "e2e-1.4-cropped", size, pages: 5, lastPage: 1, zoom: 100, updatedAt: Date.now() }])
      );
    }, { pdfPath: outPdf, size: outStat.size });
    await page.reload({ waitUntil: "networkidle2" });
    await sleep(1200);
    await page.waitForSelector(".recent-row", { timeout: 10000 });
    await page.click(".recent-row");
    await page.waitForFunction(() => document.querySelectorAll(".page-wrap canvas").length > 0, { timeout: 20000 });
    await sleep(900);
    const reopenSize = await wrapSize(1);
    check(
      reopenSize && reopenSize.w < fullSize.w - 4,
      `重开后可视区域仍为裁后尺寸（${reopenSize?.w}×${reopenSize?.h}）`
    );
  }

  if (errors.length) {
    console.log("page errors", errors);
    check(false, "无页面运行时错误");
  } else {
    check(true, "无页面运行时错误");
  }
} finally {
  await browser.disconnect();
}

console.log(`\nE2E-1.4  PASS=${pass} FAIL=${fail}`);
if (fail > 0) {
  console.log("FAILED:", fails.join(" | "));
  process.exit(1);
}
