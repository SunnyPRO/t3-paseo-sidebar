// How much work the browser does with many chats. `node speed.mjs [chats]` prints milliseconds as JSON.
import { chromium } from "playwright";
const chats = Number(process.argv[2] ?? 300);
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
const page = await browser.newPage({ viewport: { width: 900, height: 1000 } });
await page.goto(`${new URL("dist/index.html", import.meta.url).href}?many=${chats}`);
await page.waitForSelector('[data-testid^="t3-sidebar-row-"]');
await page.waitForTimeout(1500);
const cdp = await page.context().newCDPSession(page);
await cdp.send("Performance.enable");
const busy = async () => {
  const { metrics } = await cdp.send("Performance.getMetrics");
  return metrics.find((m) => m.name === "TaskDuration").value * 1000;
};
const cost = async (run, wait) => {
  const times = [];
  for (let round = 0; round < 6; round += 1) {
    const start = await busy();
    await run(round);
    await page.waitForTimeout(wait);
    times.push((await busy()) - start);
  }
  return Math.round(times.sort((a, b) => a - b)[2]);
};
const rows = page.locator('[data-testid^="t3-sidebar-row-many-"]');
const result = {
  "nothing changed": await cost(() => page.evaluate(() => t3.host.update("many-9", {})), 1000),
  "one chat finishes": await cost((n) => page.evaluate((i) => t3.host.update(`many-${i}`, { requiresAttention: true, attentionReason: "finished", attentionTimestamp: new Date().toISOString() }), n * 5 + 1), 1000),
  "open another chat": await cost((n) => rows.nth(n).click(), 400),
  "select a chat": await cost((n) => rows.nth(n).click({ modifiers: ["Control"] }), 400),
};
console.log(JSON.stringify(result));
await browser.close();
