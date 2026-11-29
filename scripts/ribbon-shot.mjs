import puppeteer from "puppeteer-core";
import path from "node:path";

const out = path.resolve("review-features");
const sample = path.resolve("assets/M0-阅读样本.pdf");
const browser = await puppeteer.launch({
  executablePath: "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  headless: "new",
  args: ["--no-sandbox", "--disable-gpu", "--hide-scrollbars"],
});
const page = await browser.newPage();
page.on("console", (message) => { if (message.type() === "error") console.log("console:", message.text()); });
page.on("pageerror", (error) => console.log("pageerror:", error.message));
await page.setViewport({ width: 1600, height: 1000, deviceScaleFactor: 1 });
page.on("pageerror", (error) => console.log("pageerror", error.message));
await page.goto("http://localhost:1424/", { waitUntil: "networkidle2" });
await page.waitForSelector("input[type=file]", { timeout: 10000 });
await new Promise((r) => setTimeout(r, 900));
const inject = await page.evaluate(async () => {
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
  return { status: res.status, size: blob.size, hadInput: Boolean(input) };
});
console.log("inject", inject);
await page.waitForSelector(".ribbon-header", { timeout: 15000 });
await new Promise((r) => setTimeout(r, 4000));
console.log("canvas count", await page.evaluate(() => document.querySelectorAll(".page-wrap canvas").length));
await page.screenshot({ path: path.join(out, "voluma-1.2-debug.png") });
const tabs = await page.evaluate(() => [...document.querySelectorAll(".vol-tabs button")].map((node) => node.textContent?.trim()));
console.log("tabs", tabs.join(" / "), "header", await page.evaluate(() => Math.round(document.querySelector(".ribbon-header")?.getBoundingClientRect().height || 0)));
for (const tab of tabs) {
  await page.evaluate((name) => {
    const button = [...document.querySelectorAll(".vol-tabs button")].find((node) => node.textContent?.trim() === name);
    button?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  }, tab);
  await new Promise((r) => setTimeout(r, 250));
  console.log(tab, "groups", await page.evaluate(() => document.querySelectorAll(".vol-ribbon .rb-group").length), "scroll", await page.evaluate(() => (document.querySelector(".vol-ribbon")?.scrollWidth || 0) + "/" + (document.querySelector(".vol-ribbon")?.clientWidth || 0)));
  await page.screenshot({ path: path.join(out, `voluma-1.2-${tab}.png`) });
}
await page.setViewport({ width: 900, height: 760, deviceScaleFactor: 1 });
await page.evaluate(() => {
  const button = [...document.querySelectorAll(".vol-tabs button")].find((node) => node.textContent?.trim() === "开始");
  button?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
});
await new Promise((r) => setTimeout(r, 500));
console.log("900 width", await page.evaluate(() => [document.body.scrollWidth, window.innerWidth]));
await page.screenshot({ path: path.join(out, "voluma-1.2-900.png") });
await browser.close();
