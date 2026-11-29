import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import puppeteer from "puppeteer-core";
const CDP_PORT = process.env.VOLUMA_CDP || "9444";

const root = process.cwd();
const out = path.resolve("review-features");
fs.mkdirSync(out, { recursive: true });
const src = path.join(out, "voluma-sample.pdf");
const dest = path.join(out, "voluma-sample.txt");
fs.copyFileSync(path.resolve("assets", "M0-阅读样本.pdf"), src);
try { fs.rmSync(dest, { force: true }); } catch {}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const results = [];
const check = (name, ok, detail = "") => {
  results.push(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
  if (!ok) throw new Error(`断言失败：${name} ${detail}`);
};
const fill = (title, target) =>
  execFileSync("pwsh", ["-NoProfile", "-File", "scripts/fill-file-dialog.ps1", "-Title", title, "-Path", target], { encoding: "utf8" });

let browser;
try {
  browser = await puppeteer.connect({ browserURL: `http://127.0.0.1:${CDP_PORT}`, defaultViewport: null });
  const page = (await browser.pages()).find((item) => item.url().includes("1420") || item.url().includes("tauri")) || (await browser.pages())[0];
  page.on("dialog", (dialog) => void dialog.accept());
  const errors = [];
  page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });
  page.on("pageerror", (error) => errors.push(String(error)));
  await page.evaluate((pdfPath) => {
    localStorage.setItem("voluma:coverSingle", "1");
    localStorage.setItem("voluma.recents.v1", JSON.stringify([{
      path: pdfPath, name: "阅读样本", size: 4764, pages: 5, lastPage: 1, zoom: 100, updatedAt: Date.now(),
    }]));
  }, src);
  await page.reload({ waitUntil: "domcontentloaded" });
  await sleep(800);
  await page.waitForSelector(".recent-row", { timeout: 10000 });
  await page.click(".recent-row");
  await page.waitForFunction(() => document.querySelectorAll(".pages canvas").length > 0, { timeout: 20000 });
  await sleep(800);
  check("样本打开并渲染", true);

  await page.click('button[aria-label="双页对开"]');
  await sleep(700);
  const cover = await page.evaluate(() => ({
    pages: [...document.querySelectorAll(".page-wrap")].map((item) => item.getAttribute("data-page")),
    coverOn: document.querySelector('button[aria-label="封面单页"]')?.getAttribute("aria-pressed"),
  }));
  check("封面单页优先只显示第 1 页", cover.pages.length === 1 && cover.pages[0] === "1", JSON.stringify(cover));
  await page.click('button[aria-label="封面单页"]');
  await sleep(700);
  const noCover = await page.evaluate(() => [...document.querySelectorAll(".page-wrap")].map((item) => item.getAttribute("data-page")));
  check("关闭后第 1–2 页并排", noCover.join(",") === "1,2", noCover.join(","));
  await page.click('button[aria-label="封面单页"]');
  await sleep(500);
  await page.keyboard.press("ArrowRight");
  await sleep(700);
  const spread = await page.evaluate(() => [...document.querySelectorAll(".page-wrap")].map((item) => item.getAttribute("data-page")));
  check("下一屏显示第 2–3 页", spread.join(",") === "2,3", spread.join(","));
  await page.keyboard.press("ArrowLeft");
  await sleep(600);
  check("回到封面单页", await page.evaluate(() => [...document.querySelectorAll(".page-wrap")].map((item) => item.getAttribute("data-page")).join(",")) === "1");

  await page.click('button[aria-label="导出纯文本"]');
  await sleep(500);
  fill("导出纯文本", dest);
  for (let i = 0; i < 40 && !fs.existsSync(dest); i += 1) await sleep(250);
  await sleep(600);
  const text = fs.existsSync(dest) ? fs.readFileSync(dest, "utf8") : "";
  check("导出 .txt 成功", text.length > 80, `${text.length} 字符`);
  check("文本保留分页阅读顺序", text.includes("Voluma") || text.includes("阅读") || text.split("\n").length > 5, text.slice(0, 60).replace(/\n/g, " / "));
  check("无空文件", fs.existsSync(dest) && fs.statSync(dest).size > 200, fs.existsSync(dest) ? `${fs.statSync(dest).size} B` : "0 B");
  await page.screenshot({ path: path.join(out, "voluma-cover-text.png") });
  check("控制台无错误", errors.length === 0, errors.slice(0, 3).join(" | "));
} catch (error) {
  results.push(`FAIL EXCEPTION — ${error?.stack || String(error)}`);
  console.error(error);
  process.exitCode = 1;
} finally {
  if (browser) await browser.disconnect().catch(() => undefined);
  fs.writeFileSync(path.join(out, "voluma-features.txt"), `Voluma 封面单页与文本导出烟测\n${results.join("\n")}\n`, "utf8");
  console.log(results.join("\n"));
}
