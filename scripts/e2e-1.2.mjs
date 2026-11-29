import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { launchBrowser } from "./lib-browser.mjs";

const checks = [];
const check = (ok, message) => { assert.ok(ok, message); checks.push(message); };
const browser = await launchBrowser();
const page = await browser.newPage();
await page.setViewport({ width: 1600, height: 1000, deviceScaleFactor: 1 });
await page.goto("http://localhost:1424/", { waitUntil: "networkidle2" });
await page.waitForSelector("input[type=file]", { timeout: 10000 });
await new Promise((r) => setTimeout(r, 800));
await page.evaluate(async () => {
  const res = await fetch("/ribbon-sample.pdf");
  const blob = await res.blob();
  const file = new File([blob], "sample.pdf", { type: "application/pdf" });
  const dt = new DataTransfer();
  dt.items.add(file);
  const input = document.querySelector("input[type=file]");
  if (input) {
    input.files = dt.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
  }
});
await page.waitForSelector(".ribbon-header", { timeout: 15000 });
await page.waitForFunction(() => document.querySelectorAll(".page-wrap canvas").length > 0, { timeout: 25000 });
await new Promise((r) => setTimeout(r, 700));

const tabs = await page.evaluate(() => [...document.querySelectorAll(".vol-tabs button")].map((node) => node.textContent?.trim()));
check(tabs.join("/") === "开始/注释/视图/页面/表单/导出", "六个页签顺序正确");
const header = await page.evaluate(() => Math.round(document.querySelector(".ribbon-header")?.getBoundingClientRect().height || 0));
check(header === 145, "头部总高 145px（42 + 28 + 74 + 边框）");

const clickTab = async (name) => {
  await page.evaluate((tab) => {
    const button = [...document.querySelectorAll(".vol-tabs button")].find((node) => node.textContent?.trim() === tab);
    button?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  }, name);
  await new Promise((r) => setTimeout(r, 220));
};

const start = await page.evaluate(() => ({
  groups: document.querySelectorAll(".vol-ribbon .rb-group").length,
  tools: document.querySelectorAll(".vol-ribbon .rb-tool").length,
}));
check(start.groups === 5, "开始页签五个分组");
check(start.tools === 18, "开始页签 18 个真实命令");

await clickTab("注释");
const annot = await page.evaluate(() => ({
  groups: document.querySelectorAll(".vol-ribbon .rb-group").length,
  tools: [...document.querySelectorAll(".vol-ribbon .rb-tool")].map((node) => node.textContent?.trim()),
}));
check(annot.groups === 2, "注释页签两个分组");
check(["高亮", "下划线", "删除线", "矩形", "椭圆", "画笔", "便签", "图钉"].every((name) => annot.tools.includes(name)), "八种注释工具全部在注释页签");
await page.evaluate(() => {
  const button = [...document.querySelectorAll(".vol-ribbon .rb-tool")].find((node) => node.textContent?.trim() === "高亮");
  button?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
});
await new Promise((r) => setTimeout(r, 220));
check(await page.evaluate(() => [...document.querySelectorAll(".vol-ribbon .rb-tool")].find((node) => node.textContent?.trim() === "高亮")?.classList.contains("active")), "高亮工具真实激活并回显");

await clickTab("视图");
const view = await page.evaluate(() => document.querySelectorAll(".vol-ribbon .rb-group").length);
check(view === 4, "视图页签四个分组");
await page.evaluate(() => {
  const button = [...document.querySelectorAll(".vol-ribbon .rb-tool")].find((node) => node.textContent?.trim() === "目录");
  button?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
});
await new Promise((r) => setTimeout(r, 300));
check(await page.evaluate(() => Boolean(document.querySelector(".sidepanel"))), "目录命令打开真实侧栏");

await clickTab("页面");
const pages = await page.evaluate(() => [...document.querySelectorAll(".vol-ribbon .rb-tool")].map((node) => node.textContent?.trim()));
check(pages.includes("页面管理") && pages.includes("合并 / 拆分"), "页面管理 / PDF 工具命令在页面页签");

await clickTab("表单");
check(await page.evaluate(() => [...document.querySelectorAll(".vol-ribbon .rb-tool")].find((node) => node.textContent?.trim() === "字段面板")?.hasAttribute("disabled")), "无表单 PDF 时字段面板禁用");

await clickTab("导出");
const exportTools = await page.evaluate(() => [...document.querySelectorAll(".vol-ribbon .rb-tool")].map((node) => node.textContent?.trim()));
check(exportTools.includes("无注释版 PDF") && exportTools.includes("纯文本") && exportTools.includes("打印"), "导出页签含三种真实输出");

await clickTab("开始");
await page.setViewport({ width: 900, height: 760, deviceScaleFactor: 1 });
await new Promise((r) => setTimeout(r, 400));
check(await page.evaluate(() => document.querySelector(".ribbon-header")?.getBoundingClientRect().right <= window.innerWidth), "900 宽功能区不溢出窗口");
check(await page.evaluate(() => [...document.querySelectorAll(".vol-tabs button")].length === 6), "900 宽六个页签仍可见");

await page.setViewport({ width: 1600, height: 1000, deviceScaleFactor: 1 });
await new Promise((r) => setTimeout(r, 250));
for (const tab of ["开始", "注释", "视图", "页面", "表单", "导出"]) {
  await clickTab(tab);
  await page.screenshot({ path: path.resolve(`review-features/voluma-1.2-${tab}.png`) });
}
await clickTab("开始");
await new Promise((r) => setTimeout(r, 200));
await page.screenshot({ path: path.resolve("review-features/voluma-1.2-features.png") });

await browser.close();
fs.writeFileSync("review-features/voluma-1.2-features.txt", `${checks.map((line, i) => `${String(i + 1).padStart(2, "0")} PASS · ${line}`).join("\n")}\n\n合计 ${checks.length} PASS / 0 FAIL\n`, "utf8");
console.log(checks.map((line, i) => `${String(i + 1).padStart(2, "0")} PASS · ${line}`).join("\n"));
console.log(`\n${checks.length} PASS / 0 FAIL`);
