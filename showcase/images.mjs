// Makes the README and store pictures from the real sidebar on the fake host.
import { chromium } from "playwright";
import { fileURLToPath } from "node:url";

const app = new URL("dist/index.html", import.meta.url).href;
const assets = fileURLToPath(new URL("../assets/", import.meta.url));
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
const uri = (buffer) => `data:image/png;base64,${buffer.toString("base64")}`;
const id = (page, value) => page.locator(`[data-testid="${value}"]`);

async function shoot(query, { width = 340, sidebar = width, height, run, clip } = {}) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 3 });
  await page.goto(`${app}?width=${sidebar}&${query}`);
  await page.waitForSelector('[data-testid^="t3-sidebar-row-"]');
  await page.mouse.move(width - 1, 1);
  await page.waitForTimeout(400);
  const extra = await run?.(page);
  const image = uri(await page.screenshot(clip ? { clip: await clip(page) } : {}));
  await page.close();
  return { image, extra };
}
const closeGroups = async (page) => {
  for (const group of ["opened-models", "g-speed", "g-db"]) await id(page, `t3-sidebar-group-active-${group}`).click();
  await page.mouse.move(339, 1);
  await page.waitForTimeout(150);
};
const lift = async (page, from, y) => {
  const box = await from.boundingBox();
  await page.mouse.move(box.x + 60, box.y + 14);
  await page.mouse.down();
  await page.mouse.move(box.x + 60, box.y + 26, { steps: 4 });
  await page.waitForTimeout(80);
  await page.mouse.move(box.x + 60, await y(), { steps: 12 });
  await page.waitForTimeout(260);
};

const HEIGHT = 850;
const SHORT = 800;
const [dark, light, row, drag, select, details] = await Promise.all([
  shoot("theme=dark", {
    height: HEIGHT,
    run: async (page) => {
      await page.evaluate(() => t3.host.update("work-1", { activeTurn: { turnId: "next", startedAt: new Date().toISOString() } }));
      await page.waitForTimeout(4600);
    },
  }),
  shoot("theme=light&open=done", { height: HEIGHT, run: closeGroups }),
  shoot("theme=dark&row=1&open=none", {
    width: 520,
    height: 500,
    // Where each field sits, so its name can point at it.
    run: (page) =>
      page.evaluate(() => {
        const root = document.querySelector('[data-testid="t3-sidebar-row-all"]');
        const top = root.getBoundingClientRect();
        const lines = [...root.children];
        const mark = (node, name) => {
          const b = node.getBoundingClientRect();
          return { name, x: b.left + b.width / 2 - top.left, y: b.top + b.height / 2 - top.top, h: b.height };
        };
        const at = (value) => root.querySelector(`[data-testid="${value}"]`);
        const leaf = (text) => [...root.querySelectorAll("div,span")].filter((n) => n.textContent === text).pop();
        return {
          width: top.width, height: top.height,
          above: [mark(at("t3-sidebar-monogram") , "Project"), mark(at("t3-sidebar-pin"), "Pinned"), mark(leaf("Working"), "Status and time")],
          below: [
            mark(at("t3-sidebar-machine"), "Machine"), mark(leaf("apple-pay"), "Branch"), mark(leaf("+131 -4"), "Lines changed"),
            mark(leaf("↑2"), "Commits to push"), mark(root.querySelector('[aria-label="Uncommitted changes"]'), "Uncommitted"), mark(leaf("payments"), "Label"),
            mark(at("t3-sidebar-pr"), "Pull request"), mark(at("t3-sidebar-tasks"), "Subagents"), mark(at("t3-sidebar-ultracode"), "Ultracode"),
            mark(lines[2].lastElementChild, "Agent"),
          ],
        };
      }),
    clip: (page) => id(page, "t3-sidebar-row-all").boundingBox(),
  }),
  shoot("theme=dark", {
    height: SHORT,
    run: async (page) => {
      await id(page, "t3-sidebar-group-active-opened-models").click();
      await lift(page, id(page, "t3-sidebar-row-approve"), async () => (await id(page, "t3-sidebar-row-speed-2").boundingBox()).y + 16);
    },
  }),
  shoot("theme=light&open=none", {
    height: SHORT,
    run: async (page) => {
      await closeGroups(page);
      await id(page, "t3-sidebar-row-approve").click({ modifiers: ["Control"] });
      await id(page, "t3-sidebar-row-failed").click({ modifiers: ["Shift"] });
      const box = await id(page, "t3-sidebar-row-approve").boundingBox();
      await page.mouse.click(box.x + 90, box.y + 66, { button: "right" });
      await page.waitForTimeout(500);
    },
  }),
  shoot("theme=dark&open=none", {
    width: 660,
    sidebar: 340,
    height: SHORT,
    run: async (page) => {
      await closeGroups(page);
      await id(page, "t3-sidebar-row-work-1").hover();
      await page.waitForTimeout(800);
    },
  }),
]);

const css = `*{box-sizing:border-box}body{margin:0;width:1600px;height:1000px;background:#0b0c0f;color:#f4f4f5;font-family:Inter,"Helvetica Neue",Arial,sans-serif;overflow:hidden;position:relative}
.p{position:absolute;border-radius:12px;overflow:hidden;box-shadow:0 0 0 1px #ffffff1f}.p img{display:block;width:100%}
h1{margin:0;font-size:44px;line-height:50px;letter-spacing:-1.2px}h2{margin:0;font-size:24px;line-height:30px;letter-spacing:-.4px}p{margin:8px 0 0;font-size:18px;line-height:27px;color:#a1a1aa}
.t{position:absolute;font-size:17px;line-height:20px;color:#e4e4e7;white-space:nowrap}.l{position:absolute;width:1px;background:#71717a}`;
const marks = row.extra;
const zoom = 830 / marks.width;
const left = 385;
const top = 360;
/** Names read towards the free side, so no line crosses a name. */
const label = ({ name, x, y, h }, index, side) => {
  const px = left + x * zoom;
  const right = side === "above" && index < 2;
  const at = right ? `left:${px + 7}px` : `right:${1600 - px + 6}px`;
  const [from, to] =
    side === "above"
      ? [top - (index === 0 ? 62 : 34), top + (y - h / 2) * zoom - 3]
      : [top + (y + h / 2) * zoom + 3, top + marks.height * zoom + 34 + index * 33];
  return `<div class="l" style="left:${px}px;top:${from}px;height:${to - from}px"></div><div class="t" style="${at};top:${side === "above" ? from - 3 : to - 17}px">${name}</div>`;
};
async function compose(file, html) {
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 2 });
  await page.setContent(`<style>${css}</style>${html}`);
  await page.waitForTimeout(200);
  await page.screenshot({ path: `${assets}${file}` });
  await page.close();
}
const PANEL = 336;
const tall = (PANEL * HEIGHT) / 340;
await Promise.all([
  compose(
    "sidebar.png",
    `<div class="p" style="left:24px;top:${(1000 - tall) / 2}px;width:${PANEL}px"><img src="${dark.image}"></div>
     <div class="p" style="right:24px;top:${(1000 - tall) / 2}px;width:${PANEL}px"><img src="${light.image}"></div>
     <div style="position:absolute;left:${left}px;top:76px;width:830px"><h1>Every chat, on every machine</h1><p>T3 Code’s sidebar for Paseo. One row tells you where a chat runs, what it changed and whether it needs you.</p></div>
     <div class="p" style="left:${left}px;top:${top}px;width:830px;border-radius:10px"><img src="${row.image}"></div>
     ${marks.above.map((m, i) => label(m, i, "above")).join("")}
     ${marks.below.map((m, i) => label(m, i, "below")).join("")}`,
  ),
  compose(
    "actions.png",
    [
      [drag, 340, "Drag to sort or group", "Drop on Pinned or Settled too."],
      [select, 340, "Select several", "Ctrl or Shift click, one menu."],
      [details, 660, "Point at a chat for the details", "Nothing cut short: folder, branch, model, running subagents."],
    ]
      .reduce(
        ({ html, x }, [shot, width, title, text]) => {
          const w = width * 1.08;
          return {
            x: x + w + 36,
            html: `${html}<div style="position:absolute;left:${x}px;top:0;width:${w}px"><div style="height:104px;padding-top:24px"><h2>${title}</h2><p style="margin-top:4px">${text}</p></div></div><div class="p" style="left:${x}px;top:112px;width:${w}px;height:864px"><img src="${shot.image}"></div>`,
          };
        },
        { html: "", x: 40 },
      ).html,
  ),
]);

// The phone picture: the list, a chat lifted by a finger, and the way back to pinned chats.
const phone = (query, run) => shoot(`compact=1&${query}`, { width: 390, height: 800, run });
const phones = await Promise.all([
  phone("theme=dark"),
  phone("theme=dark", async (page) => {
    await id(page, "t3-sidebar-group-active-opened-models").click();
    await id(page, "t3-sidebar-scroll").evaluate((node) => (node.scrollTop = 250));
    await page.waitForTimeout(200);
    const box = await id(page, "t3-sidebar-row-approve").boundingBox();
    const cdp = await page.context().newCDPSession(page);
    const touch = (type, y) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: [{ x: box.x + 90, y }] });
    await touch("touchStart", box.y + 16);
    await page.waitForTimeout(650);
    const goal = (await id(page, "t3-sidebar-row-speed-2").boundingBox()).y + 30;
    for (let step = 1; step <= 14; step += 1) {
      await touch("touchMove", box.y + 16 + ((goal - box.y - 16) * step) / 14);
      await page.waitForTimeout(16);
    }
    await page.waitForTimeout(300);
  }),
  phone("theme=light", async (page) => {
    await id(page, "t3-sidebar-scroll").evaluate((node) => (node.scrollTop = 330));
    await page.waitForTimeout(400);
  }),
]);
const PHONE = 424;
await compose(
  "phone.png",
  [["The same rows on a phone", "Large targets, a menu on every row."], ["Hold a chat, then drag it", "Sort, group, pin or settle."], ["Pinned chats stay in reach", "Press the bar to go back up."]]
    .map(([title, text], at) => {
      const x = 84 + at * (PHONE + 80);
      return `<div style="position:absolute;left:${x}px;top:20px;width:${PHONE}px"><h2>${title}</h2><p style="margin-top:4px">${text}</p></div><div class="p" style="left:${x}px;top:108px;width:${PHONE}px;height:868px;border-radius:28px"><img src="${phones[at].image}"></div>`;
    })
    .join(""),
);
await browser.close();
