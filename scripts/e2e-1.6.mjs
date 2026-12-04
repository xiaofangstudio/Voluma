import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import { PDFDocument } from "pdf-lib";
import puppeteer from "puppeteer-core";

const root = process.cwd();
const out = path.join(root, "review-1.6");
fs.mkdirSync(out, { recursive: true });
const sample = path.join(out, "info-sample.pdf");
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const results = [];
const check = (label, ok, detail = "") => {
  results.push(`${ok ? "PASS" : "FAIL"} ${label}${detail ? ` — ${detail}` : ""}`);
  console.log(results[results.length - 1]);
};
const cdp = process.env.VOLUMA_CDP || "9464";

// 造一份带完整元数据的样本：标题/作者/主题/关键词
{
  const pdf = await PDFDocument.create();
  for (let i = 0; i < 3; i += 1) {
    const page = pdf.addPage([420, 595]);
    page.drawText(`Voluma 1.6 sample page ${i + 1}`, { x: 48, y: 540, size: 16 });
  }
  pdf.setTitle("季度报告");
  pdf.setAuthor("小方工作室");
  pdf.setSubject("文档属性验收");
  pdf.setKeywords(["Voluma", "属性", "验收"]);
  pdf.setCreator("Voluma E2E");
  fs.writeFileSync(sample, await pdf.save());
}

const browser = await puppeteer.connect({ browserURL: `http://127.0.0.1:${cdp}`, defaultViewport: null });
const pages = await browser.pages();
const page = pages.find((x) => x.url().includes("tauri") || x.url().includes("1420")) || pages[0];
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => { if (m.type() === "error" && !m.text().startsWith("Failed to load resource")) errors.push(m.text()); });

await page.reload({ waitUntil: "networkidle2" });
await sleep(1000);
await page.waitForSelector(".welcome", { timeout: 40000 });
const welcome = await page.evaluate(() => document.body.textContent ?? "");
check("欢迎页版本 v1.6.0", welcome.includes("v1.6.0"), welcome.match(/v1\.[0-9.]+/g)?.join(",") ?? "none");

await page.evaluate((pdfPath) => {
  localStorage.setItem("voluma.recents.v1", JSON.stringify([
    { path: pdfPath, name: "info-sample", size: 4096, pages: 3, lastPage: 1, zoom: 100, updatedAt: Date.now() },
  ]));
}, sample);
await page.reload({ waitUntil: "networkidle2" });
await sleep(1200);
await page.waitForSelector(".recent-row", { timeout: 10000 });
await page.click(".recent-row");
await page.waitForFunction(() => document.querySelectorAll(".page-wrap canvas").length > 0, { timeout: 20000 });
await sleep(900);

await page.evaluate(() => {
  const tab = [...document.querySelectorAll(".vol-tabs button")].find((b) => b.textContent?.trim() === "开始");
  tab?.click();
});
await sleep(300);
const infoBtn = await page.$('.rb-tool[aria-label="文档属性"]');
check("开始页签存在文档属性入口", Boolean(infoBtn));
await infoBtn.click();
await page.waitForSelector(".info-panel", { timeout: 8000 });
await sleep(900);

const info = await page.evaluate(() => {
  const panel = document.querySelector(".info-panel");
  return {
    rows: [...panel.querySelectorAll("dl > div")].map((row) => [row.querySelector("dt")?.textContent?.trim(), row.querySelector("dd")?.textContent?.trim()]),
    text: panel.textContent ?? "",
  };
});
const map = Object.fromEntries(info.rows);
check("显示标题=季度报告", map["标题"] === "季度报告", String(map["标题"]));
check("显示作者=小方工作室", map["作者"] === "小方工作室", String(map["作者"]));
check("显示主题", map["主题"] === "文档属性验收", String(map["主题"]));
check("显示关键词", (map["关键词"] ?? "").includes("Voluma"), String(map["关键词"]));
check("显示页数=3", map["页数"] === "3", String(map["页数"]));
check("显示文件大小与路径", Boolean(map["大小"]) && (map["路径"] ?? "").endsWith("info-sample.pdf"), `${map["大小"]} / ${map["路径"]}`);
check("显示创建时间", map["创建时间"] !== "—", String(map["创建时间"]));
await page.screenshot({ path: path.join(out, "1.6-doc-info.png") });

// 再点一次入口应收起
await page.evaluate(() => {
  const tab = [...document.querySelectorAll(".vol-tabs button")].find((b) => b.textContent?.trim() === "开始");
  tab?.click();
});
await sleep(250);
await page.click('.rb-tool[aria-label="文档属性"]');
await sleep(400);
check("再点一次收起属性面板", (await page.$(".info-panel")) === null);

const files = [
  path.join(root, "src-tauri", "target", "release", "voluma.exe"),
  path.join(root, "Voluma.exe"),
  path.join(root, "..", "Voluma.exe"),
];
const info2 = files.map((file) => {
  const r = spawnSync("powershell.exe", ["-NoProfile", "-Command", `(Get-Item '${file.replace(/'/g, "''")}').VersionInfo | ConvertTo-Json`], { encoding: "utf8" });
  return JSON.parse(r.stdout);
});
check("三处 exe 版本 1.6.0", info2.every((item) => item.FileVersion === "1.6.0" && item.ProductVersion === "1.6.0"), JSON.stringify(info2.map((item) => item.FileVersion)));
const hashes = files.map((file) => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex").toUpperCase());
check("三处 exe 哈希一致", new Set(hashes).size === 1, JSON.stringify(hashes));
check("安装包存在", fs.existsSync(path.join(root, "src-tauri", "target", "release", "bundle", "nsis", "Voluma_1.6.0_x64-setup.exe")));
check("控制台 0 错误", errors.length === 0, errors.slice(0, 3).join("; "));

fs.writeFileSync(path.join(out, "1.6-e2e.txt"), results.join("\n"), "utf8");
const fails = results.filter((line) => line.startsWith("FAIL")).length;
console.log(`\n1.6 E2E: ${results.length - fails} PASS / ${fails} FAIL`);
console.log(`EXE_HASH=${hashes[0]}`);
await browser.disconnect();
if (fails) process.exit(1);
