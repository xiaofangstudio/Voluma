/**
 * 1.3.0 按页阅读书签 e2e（CDP，Tauri WebView）。
 * 断言：空状态 / 添加 / 页码排序 / 跳转与滚动偏移复原 / 重命名备注保存 /
 * 删除减少 / 导出 json+csv 字段 / 导入合并与越界行错误 / 关闭重开指纹命中。
 */
import puppeteer from "puppeteer-core";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const tmp = path.join(root, "tmp-e2e");
fs.mkdirSync(tmp, { recursive: true });
const sample = path.join(tmp, "bookmark-sample.pdf");
fs.copyFileSync(path.join(root, "assets", "M0-阅读样本.pdf"), sample);

// 清空书签本地库，保证用例确定性（不在 PDF 旁写 sidecar）
const storeFile = path.join(process.env.APPDATA || process.env.LOCALAPPDATA || "", "com.fangstudio.voluma", "bookmarks.json");
try { fs.rmSync(storeFile, { force: true }); } catch {}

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

try {
  await page.reload({ waitUntil: "networkidle2" });
  await sleep(1000);
  await page.waitForSelector(".welcome", { timeout: 40000 });
  await page.evaluate((pdfPath) => {
    localStorage.setItem(
      "voluma.recents.v1",
      JSON.stringify([{ path: pdfPath, name: "bookmark-sample", size: 4764, pages: 5, lastPage: 1, zoom: 100, updatedAt: Date.now() }])
    );
  }, sample);
  await page.reload({ waitUntil: "networkidle2" });
  await sleep(1200);
  await page.waitForSelector(".recent-row", { timeout: 10000 });
  await page.click(".recent-row");
  await page.waitForFunction(() => document.querySelectorAll(".page-wrap canvas").length > 0, { timeout: 20000 });
  await sleep(800);

  // 清空该样本的书签库，保证用例确定性
  await page.evaluate((pdfPath) =>
    window.__TAURI_INTERNALS__.invoke("bookmarks_save", { path: pdfPath, bookmarks: "[]" }), sample);
  await sleep(300);

  // stub 删除确认
  await page.evaluate(() => { window.confirm = () => true; });

  // 打开书签面板
  await page.click('.rb-tool[title="书签"]');
  await sleep(400);

  const emptyVisible = await page.evaluate(() => !!document.querySelector(".bm-body .panel-empty"));
  check(emptyVisible, "空状态显示添加入口");
  const rows0 = await page.evaluate(() => document.querySelectorAll(".bm-row").length);
  check(rows0 === 0, `初始书签列表为空（${rows0}）`);

  // 1) 添加第 1 页书签
  await page.click(".bm-add");
  await sleep(400);
  let rows = await page.evaluate(() => document.querySelectorAll(".bm-row").length);
  check(rows === 1, `添加后列表项数为 1（${rows}）`);

  // 2) 翻到第 3 页，先滚动一段再记录偏移，再添书签
  await page.evaluate(() => {
    const input = document.querySelector('input[aria-label="页码"]');
    input.focus();
    input.select();
  });
  await page.type('input[aria-label="页码"]', "3");
  await page.keyboard.press("Enter");
  await sleep(900);
  await page.evaluate(() => {
    const sc = document.querySelector(".scroller");
    if (sc) sc.scrollTop = 60;
  });
  await sleep(200);
  await page.click(".bm-add");
  await sleep(400);

  // 3) 翻到第 2 页再添一条，验证排序
  await page.evaluate(() => {
    const input = document.querySelector('input[aria-label="页码"]');
    input.focus();
    input.select();
  });
  await page.type('input[aria-label="页码"]', "2");
  await page.keyboard.press("Enter");
  await sleep(900);
  await page.click(".bm-add");
  await sleep(400);

  const badges = await page.evaluate(() =>
    [...document.querySelectorAll(".bm-row .bm-page")].map((el) => el.textContent.trim())
  );
  check(JSON.stringify(badges) === JSON.stringify(["1", "2", "3"]), `页码升序排列（${badges.join(",")}）`);

  // 4) 选中第一条，重命名 + 写备注，落盘后回读 Rust 存储
  const firstRow = await page.$(".bm-row");
  await firstRow.click();
  await sleep(250);
  const nameInput = await page.$(".bm-row.current .bm-edit input");
  await nameInput.click();
  await nameInput.evaluate((el) => el.select());
  await page.type(".bm-row.current .bm-edit input", "章节开头");
  const noteTa = await page.$(".bm-row.current .bm-edit textarea");
  await noteTa.click();
  await page.type(".bm-row.current .bm-edit textarea", "重点段落");
  await sleep(700);
  const persisted = await page.evaluate((pdfPath) =>
    window.__TAURI_INTERNALS__.invoke("bookmarks_load", { path: pdfPath }), sample);
  const first = persisted.find((b) => b.page === 1);
  check(first && first.name === "章节开头" && first.note === "重点段落", "重命名与备注已保存到本地存储");

  // 5) 点第 3 页书签：跳页 + 滚动偏移复原
  const before = await page.evaluate(() => ({
    page: document.querySelector('input[aria-label="页码"]')?.value,
    scroll: document.querySelector(".scroller")?.scrollTop ?? 0,
  }));
  console.log("before jump", before);
  const row3 = await page.evaluateHandle(() =>
    [...document.querySelectorAll(".bm-row")].find((r) => r.querySelector(".bm-page")?.textContent.trim() === "3")
  );
  await row3.asElement().click();
  await sleep(1200);
  const afterJump = await page.evaluate(() => ({
    page: document.querySelector('input[aria-label="页码"]')?.value,
    scroll: document.querySelector(".scroller")?.scrollTop ?? 0,
  }));
  check(afterJump.page === "3", `点击书签跳转到第 3 页（当前 ${afterJump.page}）`);
  check(Math.abs(afterJump.scroll - 60) <= 12, `滚动偏移复原（期望 ~60，实际 ${afterJump.scroll}）`);

  // 6) 当前页对应书签高亮
  const currentHighlight = await page.evaluate(() => {
    const row = [...document.querySelectorAll(".bm-row")].find((r) =>
      r.querySelector(".bm-page")?.textContent.trim() === document.querySelector('input[aria-label="页码"]')?.value
    );
    return !!row?.classList.contains("current");
  });
  check(currentHighlight, "当前页对应书签高亮");

  // 7) 导出 JSON / CSV（原生保存对话框由 ps1 填充）
  const outJson = path.join(tmp, "e2e-1.3-bookmarks.json");
  const outCsv = path.join(tmp, "e2e-1.3-bookmarks.csv");
  for (const f of [outJson, outCsv]) { try { fs.rmSync(f, { force: true }); } catch {} }

  const ioBtns = await page.$$(".bm-io-btn");
  check(ioBtns.length >= 3, "面板内有导出 JSON / CSV / 导入入口");

  await ioBtns[0].click();
  await sleep(400);
  execFileSync("pwsh", ["-NoProfile", "-File", path.join(root, "scripts", "fill-file-dialog.ps1"), "-Title", "导出书签", "-Path", outJson]);
  for (let i = 0; i < 32 && !fs.existsSync(outJson); i++) await sleep(250);
  check(fs.existsSync(outJson), "JSON 导出文件已生成");
  if (fs.existsSync(outJson)) {
    const rows = JSON.parse(fs.readFileSync(outJson, "utf8"));
    check(Array.isArray(rows) && rows.length === 3, `JSON 导出 3 条（${rows.length}）`);
    const fieldsOk = rows.every((r) => ["page", "name", "note", "createdAt", "scrollOffset"].every((f) => f in r));
    check(fieldsOk, "JSON 导出字段齐全（page/name/note/createdAt/scrollOffset）");
  }

  const csvBtn = (await page.$$(".bm-io-btn"))[1];
  await csvBtn.click();
  await sleep(400);
  execFileSync("pwsh", ["-NoProfile", "-File", path.join(root, "scripts", "fill-file-dialog.ps1"), "-Title", "导出书签", "-Path", outCsv]);
  for (let i = 0; i < 32 && !fs.existsSync(outCsv); i++) await sleep(250);
  check(fs.existsSync(outCsv), "CSV 导出文件已生成");
  if (fs.existsSync(outCsv)) {
    const csv = fs.readFileSync(outCsv, "utf8");
    check(csv.startsWith("page,name,note,createdAt,scrollOffset"), "CSV 表头正确");
    check(csv.trim().split("\n").length === 4, `CSV 数据 3 行（${csv.trim().split("\n").length - 1}）`);
  }

  // 8) 导入：2 条有效 + 1 条越界页；行级错误，不整包失败
  const importPayload = JSON.stringify([
    { page: 2, name: "导入书签甲", note: "备注甲", createdAt: 1732800000000, scrollOffset: 10 },
    { page: 4, name: "导入书签乙", note: "", createdAt: 1732800001000, scrollOffset: 20 },
    { page: 99, name: "越界页", note: "", createdAt: 1732800002000, scrollOffset: 0 },
  ]);
  await page.evaluate((text) => {
    const dt = new DataTransfer();
    const file = new File([text], "import-bookmarks.json", { type: "application/json" });
    dt.items.add(file);
    const input = document.querySelector('.bm-body input[type="file"]');
    input.files = dt.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
  }, importPayload);
  await sleep(800);
  const afterImport = await page.evaluate(() => ({
    rows: document.querySelectorAll(".bm-row").length,
    errors: [...document.querySelectorAll(".bm-errors div")].map((e) => e.textContent),
  }));
  check(afterImport.rows === 5, `导入合并后共 5 条（${afterImport.rows}）`);
  check(afterImport.errors.some((e) => e.includes("99")), "越界页给出行级错误提示");

  // 9) 删除一条：列表减少；删除按钮未选中时禁用
  const delDisabledBefore = await page.evaluate(() => {
    const del = document.querySelector(".bm-row .bm-del");
    return del ? del.disabled : null;
  });
  check(delDisabledBefore === true, "未选中条目时删除按钮禁用");
  const rowsBeforeDelete = afterImport.rows;
  await page.click(".bm-row");
  await sleep(250);
  const delBtn = await page.$(".bm-row.current .bm-del");
  const delEnabled = await delBtn.evaluate((el) => !el.disabled);
  check(delEnabled, "选中条目后删除按钮可用");
  await delBtn.click();
  await sleep(700);
  const rowsAfterDelete = await page.evaluate(() => document.querySelectorAll(".bm-row").length);
  check(rowsAfterDelete === rowsBeforeDelete - 1, `删除后列表减少（${rowsBeforeDelete} → ${rowsAfterDelete}）`);

  // 10) 关闭重开同一文件：指纹命中，书签仍在
  await page.click('.iconbtn[aria-label="关闭文档"]');
  await sleep(900);
  await page.waitForSelector(".recent-row", { timeout: 10000 });
  await page.click(".recent-row");
  await page.waitForFunction(() => document.querySelectorAll(".page-wrap canvas").length > 0, { timeout: 20000 });
  await sleep(900);
  await page.click('.rb-tool[title="书签"]');
  await sleep(400);
  const reopened = await page.evaluate(() => document.querySelectorAll(".bm-row").length);
  check(reopened === rowsAfterDelete, `关闭重开后书签仍在（${reopened} 条，指纹命中）`);

  if (errors.length) {
    console.log("page errors", errors);
    check(false, "无页面运行时错误");
  } else {
    check(true, "无页面运行时错误");
  }
} finally {
  await browser.disconnect();
}

console.log(`\nE2E-1.3  PASS=${pass} FAIL=${fail}`);
if (fail > 0) {
  console.log("FAILED:", fails.join(" | "));
  process.exit(1);
}
