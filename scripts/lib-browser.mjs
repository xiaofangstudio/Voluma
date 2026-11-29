import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** 解析可用的本地浏览器：优先 PUPPETEER_CHROME，其次仓库内 puppeteer 安装的 Chrome，最后回落 Edge。 */
export function resolveChrome() {
  if (process.env.PUPPETEER_CHROME) return process.env.PUPPETEER_CHROME;
  const base = path.join(root, "chrome");
  if (fs.existsSync(base)) {
    for (const ver of fs.readdirSync(base)) {
      const cand = path.join(base, ver, "chrome-win64", "chrome.exe");
      if (fs.existsSync(cand)) return cand;
    }
  }
  return "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
}

/** 切到功能区「注释」页签（标注工具位于该页签，旧脚本直接点工具前需先打开）。 */
export async function openAnnotTab(page) {
  await page.evaluate(() => {
    const tab = [...document.querySelectorAll(".vol-tabs button")].find((b) => b.textContent.trim() === "注释");
    tab?.click();
  });
  await new Promise((r) => setTimeout(r, 200));
}

/** 点功能区页签（开始/注释/视图/页面/表单/导出）。 */
export async function clickRibbonTab(page, name) {
  await page.evaluate((tab) => {
    const btn = [...document.querySelectorAll(".vol-tabs button")].find((b) => b.textContent?.trim() === tab);
    btn?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  }, name);
  await new Promise((r) => setTimeout(r, 220));
}

/** 切回功能区「开始」页签。 */
export async function openHomeTab(page) {
  await page.evaluate(() => {
    const tab = [...document.querySelectorAll(".vol-tabs button")].find((b) => b.textContent.trim() === "开始");
    tab?.click();
  });
  await new Promise((r) => setTimeout(r, 200));
}

/** 启动 headless 浏览器实例（供 verify / e2e-1.2 等无 CDP 环境脚本使用）。 */
export async function launchBrowser(options = {}) {
  return puppeteer.launch({
    executablePath: resolveChrome(),
    headless: "new",
    args: ["--no-sandbox", "--disable-gpu", "--hide-scrollbars"],
    ...options,
  });
}
