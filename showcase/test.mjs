// Drives the real sidebar on the fake host through every action.
// `node test.mjs [filter]`, or `node test.mjs 1/2` for one half. CHROMIUM sets the browser to use.
import { chromium } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const page_ = new URL("dist/index.html", import.meta.url).href;
const shots = fileURLToPath(new URL("shots/", import.meta.url));
mkdirSync(shots, { recursive: true });
const executablePath = process.env.CHROMIUM || undefined;
const browser = await chromium.launch({ executablePath });
const tests = [];
const test = (name, run, query = "") => tests.push({ name, run, query });
const ok = (value, message) => {
  if (!value) throw new Error(message);
};
const same = (actual, expected, message) =>
  ok(JSON.stringify(actual) === JSON.stringify(expected), `${message}: got ${JSON.stringify(actual)}, want ${JSON.stringify(expected)}`);

function kit(page) {
  const id = (value) => page.locator(`[data-testid="${value}"]`);
  const row = (chat) => id(`t3-sidebar-row-${chat}`);
  const k = {
    page, id, row,
    agent: (chat) => page.evaluate((c) => t3.host.agent(c), chat),
    state: async (chat) => (await k.agent(chat)).metadata["t3-sidebar.state"] ?? {},
    group: async (chat) => (await k.agent(chat)).metadata["t3-sidebar.group"]?.name ?? null,
    wait: (ms = 250) => page.waitForTimeout(ms),
    /** Rows by section, as listed on screen. */
    list: () =>
      page.evaluate(() => {
        const keys = (root) =>
          [...(root?.querySelectorAll('[data-testid^="t3-sidebar-row-"], [data-testid^="t3-sidebar-group-"]:not([data-testid$="-menu"])') ?? [])].map((n) =>
            n.dataset.testid.replace(/^t3-sidebar-(row-|group-)/, (_, kind) => (kind === "group-" ? "#" : "")));
        const q = (name) => document.querySelector(`[data-testid="${name}"]`);
        return { inbox: keys(q("t3-sidebar-scroll")), working: keys(q("t3-sidebar-shelf-working")), snoozed: keys(q("t3-sidebar-shelf-snoozed")), settled: keys(q("t3-sidebar-shelf-settled")) };
      }),
    menu: async (chat, item) => {
      await row(chat).scrollIntoViewIfNeeded();
      await row(chat).click({ button: "right" });
      if (item) await k.pick(item);
    },
    pick: async (item) => {
      await page.getByRole("button", { name: item, exact: true }).last().click();
      await k.wait();
    },
    groupMenu: async (testId, item) => {
      await id(testId).click({ button: "right" });
      if (item) await k.pick(item);
    },
    undo: async () => {
      await page.getByRole("button", { name: "Undo", exact: true }).click();
      await k.wait();
    },
    open: async (section) => {
      await id(`t3-sidebar-section-${section}`).click();
      await k.wait(100);
    },
    lift: async (locator, dx = 60) => {
      await locator.scrollIntoViewIfNeeded();
      const box = await locator.boundingBox();
      k.at = { x: box.x + dx, y: box.y + Math.min(16, box.height / 2) };
      await page.mouse.move(k.at.x, k.at.y);
      await page.mouse.down();
      await page.mouse.move(k.at.x, k.at.y + 9, { steps: 3 });
      await k.wait(60);
    },
    to: async (y, x = k.at.x) => {
      await page.mouse.move(x, y, { steps: 12 });
      await k.wait(220);
    },
    drop: async () => {
      await page.mouse.up();
      await k.wait(450);
    },
    /** One finger, as the browser itself reports it. */
    touch: {
      send: async (type, y) => {
        k.cdp ??= await page.context().newCDPSession(page);
        await k.cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x: k.at.x, y }] });
        k.at.y = y;
      },
      hold: async (locator) => {
        await locator.scrollIntoViewIfNeeded();
        await k.wait(80);
        // The bar for pinned chats can cover a row at the top of the list.
        const bar = k.id("t3-sidebar-pinned-bar");
        const under = (await bar.count()) ? (await k.box(bar)).y + (await k.box(bar)).height - (await k.box(locator)).y : 0;
        if (under > 0 && under < 80) {
          await k.id("t3-sidebar-scroll").evaluate((n, by) => (n.scrollTop -= by), under + 8);
          await k.wait(80);
        }
        const box = await locator.boundingBox();
        k.at = { x: box.x + 90, y: box.y + Math.min(16, box.height / 2) };
        await k.touch.send("touchStart", k.at.y);
        await k.wait(650);
      },
      to: async (y, steps = 14) => {
        const from = k.at.y;
        for (let step = 1; step <= steps; step += 1) {
          await k.touch.send("touchMove", from + ((y - from) * step) / steps);
          await k.wait(16);
        }
        await k.wait(260);
      },
      drop: async () => {
        await k.touch.send("touchEnd", k.at.y);
        await k.wait(500);
        same(await page.evaluate(() => [...document.querySelectorAll("[data-t3-row], [data-testid='t3-sidebar-scroll'] div")].filter((n) => /translateY\((?!0px)/.test(n.style.transform) || n.style.opacity === "0").length), 0, "rows left displaced or hidden");
      },
      swipe: async (locator, dy) => {
        const box = await locator.boundingBox();
        k.at = { x: box.x + 90, y: box.y + 16 };
        await k.touch.send("touchStart", k.at.y);
        await k.touch.to(k.at.y + dy, 10);
        await k.touch.drop();
      },
    },
    box: (locator) => locator.boundingBox(),
    order: async (chat) => (await k.agent(chat)).metadata["t3-sidebar.order"] ?? null,
    undoText: () => page.evaluate(() => [...document.querySelectorAll('[aria-label="Undo"]')][0]?.previousSibling?.textContent ?? null),
  };
  return k;
}

test("every status and field is on screen", async (k) => {
  const text = await k.page.locator('[data-testid="t3-sidebar-layout"]').innerText();
  for (const part of ["macbook-pro", "studio-desktop", "build-server", "acme/storefront", "Approval", "Input", "Failed", "Done", "Working", "Waiting", "+1.2k", "-318", "↑6", "482", "release/4.2", "2h"]) {
    ok(text.includes(part), `missing ${part}`);
  }
  same(await k.page.locator('[data-testid="t3-sidebar-pr"]').evaluateAll((n) => [...new Set(n.map((e) => e.getAttribute("aria-label").split(" ").pop()))].sort()), ["closed", "draft", "merged", "open"], "pull request states");
  same(await k.id("t3-sidebar-tasks").allInnerTexts(), ["7"], "running subagents");
  same(await k.id("t3-sidebar-background").allInnerTexts(), ["2"], "background tasks alone");
  same(await k.id("t3-sidebar-ultracode").count(), 2, "ultracode marks");
  same(await k.page.evaluate(() => [...t3.missingIcons]), [], "icons that do not exist");
});
test("chats sort into their sections, groups first", async (k) => {
  const { inbox, working } = await k.list();
  same(inbox.slice(0, 6), ["release", "#active-opened-models", "models", "model-a", "model-b", "model-c"], "inbox start");
  same(working, ["work-1", "work-2"], "working");
});
test("shelves stay docked, open, close and remember it", async (k) => {
  const before = await k.box(k.id("t3-sidebar-section-settled"));
  await k.id("t3-sidebar-scroll").evaluate((n) => (n.scrollTop = 400));
  same((await k.box(k.id("t3-sidebar-section-settled"))).y, before.y, "settled header moved");
  await k.open("settled");
  await k.open("working");
  same((await k.list()).settled.length, 10, "first settled page");
  await k.id("t3-sidebar-settled-more").click();
  same((await k.list()).settled.length, 14, "all settled");
  await k.page.reload();
  await k.wait(700);
  const after = await k.list();
  same([after.settled.length, after.working.length], [10, 0], "shelves after reload");
});
test("opening a chat selects it", async (k) => {
  await k.row("done").click();
  same(await k.page.evaluate(() => t3.opened), ["done"], "opened");
  same(await k.row("done").getAttribute("aria-selected"), "true", "selected");
});
test("settle on hover, undo, settle again, restore", async (k) => {
  await k.row("done").hover();
  await k.id("t3-sidebar-primary-done").click();
  await k.wait();
  ok((await k.state("done")).settled, "not settled");
  await k.undo();
  ok(!(await k.state("done")).settled, "undo kept it settled");
  await k.menu("done", "Settle chat");
  await k.open("settled");
  same((await k.list()).settled[0], "done", "first in Settled");
  await k.row("done").hover();
  await k.id("t3-sidebar-primary-done").click();
  await k.wait();
  ok((await k.list()).inbox.includes("done"), "not restored");
});
test("busy and waiting-for-you chats refuse to settle", async (k) => {
  await k.row("approve").hover();
  await k.id("t3-sidebar-primary-approve").click();
  await k.wait();
  ok(!(await k.state("approve")).settled, "settled a pending approval");
  same((await k.page.evaluate(() => t3.toasts)).length, 1, "reason shown");
});
test("snooze presets, custom time and no end, then wake", async (k) => {
  await k.row("docs").scrollIntoViewIfNeeded();
  await k.row("docs").hover();
  await k.id("t3-sidebar-snooze-docs").click();
  await k.page.getByRole("button", { name: /hour/i }).first().click();
  await k.wait();
  const until = Date.parse((await k.state("docs")).snoozed.until) - Date.now();
  ok(Math.abs(until - 3600e3) < 60e3, `one hour was ${until}`);
  await k.open("snoozed");
  same((await k.list()).snoozed[0], "docs", "soonest first");
  await k.menu("docs", "Change snooze…");
  await k.pick("Indefinitely");
  same((await k.state("docs")).snoozed.until, null, "indefinite");
  await k.menu("docs", "Change snooze…");
  await k.pick("Custom…");
  await k.page.getByRole("button", { name: "Set snooze" }).click();
  await k.wait();
  ok(Math.abs(Date.parse((await k.state("docs")).snoozed.until) - Date.now() - 7200e3) < 60e3, "custom two hours");
  await k.menu("docs", "Wake now");
  ok(!(await k.state("docs")).snoozed && (await k.list()).inbox.includes("docs"), "still snoozed");
});
test("a snoozed chat comes back when it needs you", async (k) => {
  await k.page.evaluate(() => t3.host.update("snooze-1", { pendingPermissions: [{ id: "new", kind: "tool" }] }));
  await k.wait(1100);
  ok((await k.list()).inbox.includes("snooze-1"), "stayed snoozed");
});
for (const [where, query] of [["phone browser", "compact=1"], ["phone app", "os=ios"]]) {
  test(`${where}: a tap on a pin opens the chat, holding the row unpins, and a pinned group has a pin`, async (k) => {
    const middle = async (locator) => {
      const box = await k.box(locator);
      return [box.x + box.width / 2, box.y + box.height / 2];
    };
    same(await k.id("t3-sidebar-pin").count(), 0, "pins that unpin");
    await k.page.touchscreen.tap(...(await middle(k.row("release").locator('[data-testid="t3-sidebar-pinned"]'))));
    await k.wait(500);
    ok((await k.state("release")).pinned, "a tap unpinned");
    same(await k.page.evaluate(() => t3.opened), ["release"], "the tap did not open the chat");
    await k.touch.hold(k.row("release"));
    await k.touch.send("touchEnd", k.at.y);
    await k.wait(400);
    await k.pick("Unpin chat");
    ok(!(await k.state("release")).pinned, "still pinned");
    await k.touch.hold(k.id(SPEED));
    await k.touch.send("touchEnd", k.at.y);
    await k.wait(400);
    await k.pick("Pin group");
    const heading = k.id("t3-sidebar-group-pinned-g-speed");
    const mark = heading.locator('[data-testid="t3-sidebar-pinned"]');
    same(await mark.count(), 1, "pin on the group");
    await k.id("t3-sidebar-scroll").evaluate((n) => (n.scrollTop = 0));
    await k.page.touchscreen.tap(...(await middle(mark)));
    await k.wait(300);
    same([await heading.getAttribute("aria-expanded"), await mark.count()], ["false", 1], "a tap on the group's pin");
    await k.page.screenshot({ path: `${shots}${where.replace(" ", "-")}-pin.png` });
  }, query);
}
test("pin from the menu, unpin from the pin", async (k) => {
  await k.menu("dark", "Pin chat");
  same((await k.list()).inbox[0], "dark", "newest pin on top");
  await k.row("dark").locator('[data-testid="t3-sidebar-pin"]').click();
  await k.wait();
  ok(!(await k.state("dark")).pinned, "still pinned");
  same(await k.page.evaluate(() => t3.opened), [], "the pin opened the chat");
});
test("search finds by title, machine, branch and closed shelves", async (k) => {
  const find = async (text) => {
    await k.id("t3-sidebar-search").fill(text);
    await k.wait(100);
    return k.list();
  };
  ok((await find("cart rounding")).inbox.includes("done"), "title");
  ok((await find("payments-sdk")).inbox.includes("failed"), "branch");
  ok((await find("studio-desktop cookie")).snoozed.includes("snooze-2"), "machine in a closed shelf");
  same((await find("zzz")).inbox, [], "no match");
  await k.pick("Clear filters");
  ok((await k.list()).inbox.length > 10, "filters cleared");
});
test("project filter", async (k) => {
  await k.id("t3-sidebar-project-filter").click();
  await k.pick("docs-site");
  same((await k.list()).inbox, ["docs"], "one project");
  await k.page.getByRole("button", { name: /Clear filter/ }).click();
  ok((await k.list()).inbox.length > 10, "filter cleared");
});
test("rename, labels, copy path", async (k) => {
  await k.menu("dark", "Rename workspace…");
  await k.page.locator("input:focus, input").last().fill("Email theme");
  await k.page.keyboard.press("Enter");
  await k.wait();
  same(await k.page.evaluate(() => t3.host.workspace("dark").title), "Email theme", "title");
  await k.menu("dark", "Labels…");
  await k.page.locator("input").last().fill("email");
  await k.page.keyboard.press("Enter");
  await k.wait();
  same(await k.page.evaluate(() => t3.host.workspace("dark").labels), ["email"], "label");
  await k.page.keyboard.press("Escape");
  await k.menu("dark", "Copy workspace path");
  same(await k.page.evaluate(() => t3.copied), ["/work/dark"], "path");
});
test("archive a chat and a workspace after confirming", async (k) => {
  await k.menu("closed", "Archive chat…");
  ok(!(await k.agent("closed")).archivedAt, "archived without confirming");
  await k.page.getByRole("button", { name: /^Archive/ }).last().click();
  await k.wait(1100);
  ok((await k.agent("closed")).archivedAt && !(await k.list()).inbox.includes("closed"), "chat still listed");
  await k.menu("dark", "Archive workspace…");
  await k.page.getByRole("button", { name: /^Archive/ }).last().click();
  await k.wait(1100);
  ok(!(await k.list()).inbox.includes("dark"), "workspace still listed");
});
test("a refused write puts the chat back and says so", async (k) => {
  await k.page.evaluate(() => t3.host.failNext());
  await k.menu("done", "Settle chat");
  await k.wait();
  ok((await k.list()).inbox.includes("done"), "row lost");
  ok((await k.page.evaluate(() => t3.toasts))[0]?.includes("refused"), "no message");
});
test("make a group, join it by name, leave it", async (k) => {
  await k.menu("dark", "Add to group…");
  await k.id("t3-sidebar-group-name").fill("Emails");
  await k.page.keyboard.press("Enter");
  await k.wait();
  await k.menu("docs", "Add to group…");
  await k.pick("Emails");
  same([await k.group("dark"), await k.group("docs")], ["Emails", "Emails"], "both in");
  await k.menu("docs", "Change group…");
  await k.pick("Remove from group");
  same(await k.group("docs"), null, "still in");
});
const SPEED = "t3-sidebar-group-active-g-speed";
test("a closed group shows count, pull requests and its status", async (k) => {
  await k.id(SPEED).click();
  await k.wait(80);
  ok(!(await k.list()).inbox.includes("speed-1"), "rows still shown");
  ok((await k.id(SPEED).getAttribute("aria-label")).includes("Done"), "status");
  await k.id("t3-sidebar-group-active-opened-models").click();
  await k.wait(80);
  ok(!(await k.list()).inbox.includes("models"), "the open chat hides with the others");
});
test("work stays in its group; a collapsed one hides all and shows chats, subagents and status", async (k) => {
  const read = async (heading) => ({
    label: (await heading.getAttribute("aria-label")).replace(/^[^,]*, /, ""),
    count: (await heading.locator('[data-testid="t3-sidebar-heading-count"]').innerText()).trim(),
    subagents: await heading.locator('[data-testid="t3-sidebar-heading-subagents"]').allInnerTexts(),
    status: await heading.locator('[data-testid="t3-sidebar-heading-status"]').count(),
  });
  const run = (chat, patch) => k.page.evaluate(([c, p]) => t3.host.update(c, p), [chat, patch]).then(() => k.wait(1150));
  const away = () => k.page.mouse.move(330, 5).then(() => k.wait(100));
  await run("speed-2", { status: "running", waitingOn: 3 });
  let list = await k.list();
  ok(list.inbox.includes("speed-2") && !list.working.includes("speed-2"), "work left the group");
  same(await read(k.id(SPEED)), { label: "2", count: "2", subagents: [], status: 0 }, "open: the rows tell it");
  await k.groupMenu(SPEED, "Pin group");
  await run("speed-1", { waitingOn: 6, attentionReason: null, requiresAttention: false });
  const pinned = k.id("t3-sidebar-group-pinned-g-speed");
  await k.row("speed-2").click();
  await pinned.click();
  await away();
  list = await k.list();
  ok(!["speed-1", "speed-2"].some((id) => [...list.inbox, ...list.working].includes(id)), "a chat shows outside the collapsed group");
  same(await read(pinned), { label: "pinned, 2, Working, 9 subagents and workflows running", count: "2", subagents: ["9"], status: 1 }, "collapsed");
  await k.page.screenshot({ path: `${shots}group-work.png`, clip: { x: 0, y: 40, width: 340, height: 330 } });
  // One chat unpinned: it stays, as long as another one pins the group.
  await pinned.click();
  await k.menu("speed-2", "Unpin chat");
  ok((await k.list()).inbox.includes("speed-2"), "unpinned work left the group");
  await k.menu("speed-1", "Unpin chat");
  list = await k.list();
  ok(list.inbox.includes("#active-g-speed") && list.inbox.includes("speed-2") && !list.working.includes("speed-2"), "an unpinned group lost its work");
  // Out of the group it is a Working chat like any other.
  await k.menu("speed-2", "Change group…");
  await k.pick("Remove from group");
  ok((await k.list()).working.includes("speed-2"), "ungrouped work is not under Working");
});
test("group menu: pin, unpin, snooze, wake, settle, reopen", async (k) => {
  await k.groupMenu(SPEED, "Pin group");
  same((await k.list()).inbox[0], "#pinned-g-speed", "pinned");
  await k.groupMenu("t3-sidebar-group-pinned-g-speed", "Unpin group");
  ok((await k.list()).inbox.includes("#active-g-speed"), "unpinned");
  await k.groupMenu(SPEED, "Snooze group…");
  await k.pick("Indefinitely");
  await k.open("snoozed");
  same((await k.list()).snoozed.at(-1), "#snoozed-g-speed", "starts closed in Snoozed");
  await k.groupMenu("t3-sidebar-group-snoozed-g-speed", "Wake group");
  await k.groupMenu(SPEED, "Settle group");
  await k.open("settled");
  same((await k.list()).settled[0], "#settled-g-speed", "settled");
  await k.groupMenu("t3-sidebar-group-settled-g-speed", "Reopen group");
  ok((await k.list()).inbox.includes("#active-g-speed"), "reopened");
});
test("group menu: rename, ungroup, undo", async (k) => {
  await k.groupMenu(SPEED, "Rename group…");
  await k.id("t3-sidebar-group-rename").fill("Faster pages");
  await k.pick("Save");
  same([await k.group("speed-1"), await k.group("speed-2")], ["Faster pages", "Faster pages"], "renamed");
  await k.groupMenu(SPEED, "Ungroup chats");
  same(await k.group("speed-1"), null, "ungrouped");
  await k.undo();
  same(await k.group("speed-1"), "Faster pages", "undo");
});
test("chats opened by a chat stay ungrouped once ungrouped", async (k) => {
  await k.groupMenu("t3-sidebar-group-active-opened-models", "Ungroup chats");
  await k.wait(1100);
  ok(!(await k.list()).inbox.some((key) => key.includes("opened-models")), "grouped again");
  await k.undo();
  await k.wait(200);
  same((await k.agent("model-a")).metadata["t3-sidebar.group"], undefined, "undo left a mark");
  ok((await k.list()).inbox.includes("#active-opened-models"), "undo did not regroup");
});
test("one pinned chat brings its group along", async (k) => {
  await k.menu("speed-1", "Pin chat");
  same((await k.list()).inbox.slice(0, 3), ["#pinned-g-speed", "speed-1", "speed-2"], "group in Pinned");
});

test("drag: reorder in Active and keep it after a reload of the list", async (k) => {
  await k.lift(k.row("ask"));
  await k.to(k.at.y - 90);
  await k.page.screenshot({ path: `${shots}drag-reorder.png` });
  await k.drop();
  const loose = (await k.list()).inbox.filter((key) => ["approve", "ask", "failed"].includes(key));
  same(loose, ["ask", "approve", "failed"], "order");
  await k.wait(1100);
  same((await k.list()).inbox.filter((key) => ["approve", "ask", "failed"].includes(key)), loose, "order after refresh");
  same(await k.page.evaluate(() => t3.host.calls.length), 1, "writes");
  same(await k.page.evaluate(() => t3.opened), [], "the drop opened a chat");
  same(await k.undoText(), null, "undo offered for a reorder");
  await k.page.evaluate(() => t3.host.update("done", { lastUserMessageAt: new Date().toISOString() }));
  await k.wait(1100);
  const top = (await k.list()).inbox.filter((key) => !key.startsWith("#"));
  ok(top.indexOf("done") < top.indexOf("ask"), "a new message did not bring its chat to the top");
});
test("drag: onto Pinned pins, back down unpins, undo", async (k) => {
  await k.lift(k.row("approve"));
  const pinned = await k.box(k.row("release"));
  await k.id("t3-sidebar-scroll").evaluate((n) => (n.scrollTop = 0));
  await k.to((await k.box(k.row("release"))).y - 10);
  await k.page.screenshot({ path: `${shots}drag-pin.png` });
  same(await k.id("t3-sidebar-drag-verb").innerText(), "Pin", "verb");
  await k.drop();
  same((await k.list()).inbox.slice(0, 2), ["approve", "release"], "pinned on top");
  ok(pinned, "release row");
  await k.lift(k.row("release"));
  const target = await k.box(k.row("ask"));
  await k.to(Math.min(target.y + 30, 640));
  await k.wait(900);
  await k.drop();
  ok(!(await k.state("release")).pinned, "still pinned");
  await k.undo();
  ok((await k.state("release")).pinned, "undo");
});
test("drag: onto Settled settles", async (k) => {
  await k.lift(k.row("ask").or(k.row("ask")));
  await k.page.keyboard.press("Escape");
  await k.wait(400);
  await k.lift(k.row("done"));
  await k.to((await k.box(k.id("t3-sidebar-section-settled"))).y + 12);
  same(await k.id("t3-sidebar-drag-verb").innerText(), "Settle", "verb");
  await k.page.screenshot({ path: `${shots}drag-settle.png` });
  await k.drop();
  ok((await k.state("done")).settled, "not settled");
});
test("drag: holding the mouse still, also after Escape, opens no menu", async (k) => {
  await k.lift(k.row("ask"));
  await k.page.keyboard.press("Escape");
  await k.wait(700);
  same(await k.id("t3-sidebar-thread-menu").count(), 0, "menu after Escape");
  await k.page.mouse.up();
  await k.row("ask").hover();
  await k.page.mouse.down();
  await k.wait(700);
  same(await k.id("t3-sidebar-thread-menu").count(), 0, "menu while holding");
  await k.page.mouse.up();
});
test("drag: a pending approval cannot be settled", async (k) => {
  await k.lift(k.row("approve"));
  await k.to((await k.box(k.id("t3-sidebar-section-settled"))).y + 12);
  await k.drop();
  ok(!(await k.state("approve")).settled, "settled");
});
test("drag: from Settled and Snoozed back into the inbox", async (k) => {
  await k.open("working");
  await k.open("settled");
  await k.lift(k.row("settled-1"));
  await k.to(400);
  same(await k.id("t3-sidebar-drag-verb").innerText(), "Restore", "verb");
  await k.drop();
  ok((await k.list()).inbox.includes("settled-1"), "not restored");
  await k.open("settled");
  await k.open("snoozed");
  await k.lift(k.row("snooze-1"));
  await k.id("t3-sidebar-scroll").evaluate((n) => (n.scrollTop = 0));
  await k.to((await k.box(k.row("release"))).y);
  await k.drop();
  ok((await k.state("snooze-1")).pinned && !(await k.state("snooze-1")).snoozed, "not pinned");
});
test("drag: into an open group, out of it, onto a closed one", async (k) => {
  await k.lift(k.row("approve"));
  await k.to((await k.box(k.row("db-2"))).y);
  await k.page.screenshot({ path: `${shots}drag-join.png` });
  ok((await k.id("t3-sidebar-drag-verb").innerText()).startsWith("Add to Database"), "verb");
  await k.drop();
  same(await k.group("approve"), "Database migration timeouts", "joined");
  const inbox = (await k.list()).inbox;
  same(inbox.slice(inbox.indexOf("#active-g-db"), inbox.indexOf("#active-g-db") + 4), ["#active-g-db", "db-1", "approve", "db-2"], "place in group");
  await k.lift(k.row("db-1"));
  await k.to((await k.box(k.row("ask"))).y + 20);
  await k.drop();
  same(await k.group("db-1"), null, "left the group");
  ok((await k.list()).inbox.includes("#active-g-db"), "group gone");
  await k.id(SPEED).click();
  await k.wait(80);
  await k.lift(k.row("ask"));
  const closed = await k.box(k.id(SPEED));
  await k.to(closed.y + closed.height / 2);
  await k.page.screenshot({ path: `${shots}drag-closed.png` });
  await k.drop();
  same(await k.group("ask"), "Cut page load in half", "joined closed group");
});
test("drag: out of the group a chat was opened into, and it stays out", async (k) => {
  await k.lift(k.row("model-b"));
  await k.to((await k.box(k.row("approve"))).y + 30);
  await k.drop();
  await k.wait(1100);
  same((await k.agent("model-b")).metadata["t3-sidebar.group"], { id: "none" }, "opt-out");
  const { inbox } = await k.list();
  ok(inbox.indexOf("model-b") > inbox.indexOf("db-2"), "still listed in the group");
});
for (const [where, query, touch] of [["mouse", "", false], ["phone browser", "compact=1", true], ["phone app", "os=ios", true]]) {
  test(`${where}: dragging the last chat out of a group leaves nothing of it`, async (k) => {
    const heading = k.id("t3-sidebar-group-active-g-db");
    const out = async (chat, to) => {
      if (touch) await k.touch.hold(k.row(chat));
      else await k.lift(k.row(chat));
      await (touch ? k.touch : k).to(await to());
      await (touch ? k.touch : k).drop();
      await k.wait(300);
    };
    // Rows and headings from top to bottom, with the free space above each.
    const gaps = () =>
      k.page.evaluate(() => {
        const boxes = [...document.querySelectorAll('[data-testid="t3-sidebar-scroll"] [data-t3-row]')]
          .filter((n) => !n.dataset.t3Row.startsWith("label:"))
          .map((n) => n.getBoundingClientRect()).sort((a, b) => a.top - b.top);
        return Math.max(...boxes.slice(1).map((box, at) => Math.round(box.top - boxes[at].bottom)));
      });
    const usual = await gaps();
    const below = async () => (await k.box(k.row("approve"))).y + 20;
    await out("db-1", below);
    same(await k.group("db-1"), null, "db-1 is still in the group");
    ok(await heading.isVisible(), "the group went with one chat left");
    await out("db-2", below);
    same(await k.group("db-2"), null, "db-2 is still in the group");
    for (const chat of ["db-1", "db-2"]) ok(!("t3-sidebar.group" in (await k.agent(chat)).metadata), `${chat} keeps a group entry`);
    const { inbox } = await k.list();
    ok(!inbox.includes("#active-g-db"), `heading left: ${inbox}`);
    same(inbox.filter((key) => key.startsWith("db-")).length, 2, "chats listed");
    ok((await gaps()) <= usual, `a gap is left: ${await gaps()}, usually ${usual}`);
    same(await k.page.locator('[data-testid*="g-db"]').count(), 0, "parts of the group left");
    same(await k.page.locator('[data-testid="t3-sidebar-drag-ghost"], [data-testid^="t3-sidebar-lifted"]').count(), 0, "the lifted chat left");
    same(await k.page.evaluate(() => [...document.querySelectorAll("[data-t3-row]")].filter((n) => /translateY\((?!0px)/.test(n.style.transform) || n.style.visibility || n.style.opacity === "0").length), 0, "styles left");
    await k.page.screenshot({ path: `${shots}${where.replace(" ", "-")}-emptied.png` });
    await k.undo();
    await k.wait(300);
    same(await k.group("db-2"), "Database migration timeouts", "Undo");
    ok(await heading.isVisible(), "Undo did not bring the heading back");
  }, query);
}
for (const [where, query] of [["mouse", ""], ["phone app", "os=ios"]]) {
  test(`${where}: Group by workspace lists chats, terminals and other tabs, and opens them`, async (k) => {
    const heading = k.id("t3-sidebar-group-active-workspace-ws-done");
    const tabs = () => k.id("t3-sidebar-tab").evaluateAll((all) => all.map((n) => n.getAttribute("aria-label")));
    same([await heading.count(), (await tabs()).length], [0, 0], "on without being asked");
    await k.page.evaluate(() => t3.host.setPreferences({ workspaceGroups: true }));
    await k.wait(400);
    const all = await tabs();
    same([...all].sort(), ["Browser: localhost:3000", "File: cart.ts", "Terminal: npm run dev", "Terminal: tail -f api.log"], "tabs");
    ok((await k.list()).inbox.includes("done"), "the chat left its group");
    same(await heading.getAttribute("aria-label"), "Fix cart total rounding, 1 chat · 3 other tabs", "heading");
    await heading.scrollIntoViewIfNeeded();
    await k.page.screenshot({ path: `${shots}${where.replace(" ", "-")}-workspace.png` });
    const tap = async (label) => {
      await k.page.locator(`[aria-label="${label}"]`).click();
      await k.wait(400);
    };
    await tap("Terminal: npm run dev");
    await tap("File: cart.ts");
    same(await k.page.evaluate(() => [t3.opened, t3.host.focused]), [["terminal:dev", "workspace:ws-done"], ["t2"]], "opened");
    await heading.click();
    await k.wait(200);
    same((await tabs()).length, 1, "tabs of a closed group");
    await heading.click();
    // A second terminal shows by itself, and a closed one goes.
    await k.page.evaluate(() => t3.host.setTerminals([{ id: "x", hostId: "h2", workspace: "ws-dark", title: "zsh", isScript: true }]));
    await k.wait(300);
    same((await tabs()).sort(), ["Browser: localhost:3000", "File: cart.ts", "Script: zsh"], "after closing and opening");
    ok((await k.list()).inbox.includes("#active-workspace-ws-dark"), "no group for the new terminal");
    same(await k.page.evaluate(() => [...t3.missingIcons]), [], "icons that do not exist");
    await k.page.evaluate(() => t3.host.setPreferences({ workspaceGroups: false }));
    await k.wait(300);
    same([await heading.count(), (await tabs()).length], [0, 0], "left after switching off");
  }, `tabs=1&${query}`);
}
for (const [where, query] of [["mouse", ""], ["phone app", "os=ios"]]) {
  const phone = query !== "";
  test(`${where}: a workspace opens under its first chat, and Settle takes all of it`, async (k) => {
    const line = k.id("t3-sidebar-inside-done");
    await k.page.evaluate(() => {
      t3.host.update("done", { createdAt: "2020-01-01T00:00:00.000Z" });
      t3.host.update("ask", { workspaceId: "ws-done", createdAt: "2022-01-01T00:00:00.000Z" });
      t3.host.update("docs", { workspaceId: "ws-done", createdAt: "2021-01-01T00:00:00.000Z" });
    });
    await k.wait(900);
    same(await line.count(), 0, "on without being asked");
    await k.page.evaluate(() => t3.host.setPreferences({ workspaceChats: true }));
    await k.wait(500);
    same([await k.row("ask").count(), await k.row("docs").count(), await line.getAttribute("aria-expanded")], [0, 0, "false"], "closed at first");
    const label = await line.getAttribute("aria-label");
    ok(/^2 chats · /.test(label) && label.includes("1 terminal") && label.includes("1 file") && label.endsWith(", Input"), `line: ${label}`);
    await line.scrollIntoViewIfNeeded();
    await k.page.screenshot({ path: `${shots}${where.replace(" ", "-")}-inside-closed.png` });
    await k.row("done").click();
    await k.wait(400);
    same(await k.page.evaluate(() => t3.opened), ["done"], "the chat opens itself");
    same(await k.row("ask").count(), 0, "opening the chat opened the list");
    await line.click();
    await k.wait(300);
    const { inbox } = await k.list();
    same(inbox.slice(inbox.indexOf("done"), inbox.indexOf("done") + 3), ["done", "docs", "ask"], "inside, oldest first");
    same(await k.id("t3-sidebar-tab").count(), 3, "tabs");
    await k.page.screenshot({ path: `${shots}${where.replace(" ", "-")}-inside-open.png` });
    await k.row("docs").click();
    await k.wait(400);
    same(await k.page.evaluate(() => t3.opened.at(-1)), "docs", "a chat inside opens");
    // "ask" waits for an answer, so nothing may settle.
    const settle = async () => {
      if (phone) {
        await k.id("t3-sidebar-more-done").click();
        await k.pick("Settle all 3 chats");
      } else {
        await k.row("done").hover();
        await k.id("t3-sidebar-primary-done").click();
      }
      await k.wait(500);
    };
    await settle();
    same((await k.state("done")).settled ?? null, null, "settled over an open question");
    same(await k.page.evaluate(() => JSON.stringify(t3.toasts).includes("Another chat in this workspace")), true, "no word on why");
    await k.page.evaluate(() => t3.host.update("ask", { pendingPermissions: [], requiresAttention: false, attentionReason: null }));
    await k.wait(900);
    await settle();
    for (const chat of ["done", "docs", "ask"]) ok((await k.state(chat)).settled, `${chat} did not settle`);
    ok((await k.page.locator("body").innerText()).includes("and 2 more chats"), "the undo bar does not name all");
    await k.undo();
    await k.wait(300);
    for (const chat of ["done", "docs", "ask"]) ok(!(await k.state(chat)).settled, `${chat} stayed settled`);
    await k.page.evaluate(() => t3.host.setPreferences({ workspaceChats: false }));
    await k.wait(300);
    same([await line.count(), await k.row("ask").count(), await k.id("t3-sidebar-tab").count()], [0, 1, 0], "left after switching off");
  }, `tabs=1&${query}`);
  test(`${where}: Needs you leaves only the chats that wait, and the shortcut goes through them`, async (k) => {
    const button = k.id("t3-sidebar-needs-you");
    same(await button.count(), 0, "on without being asked");
    await k.page.evaluate(() => t3.host.setPreferences({ needsYouButton: true }));
    await k.wait(300);
    const label = await button.getAttribute("aria-label");
    await button.click();
    await k.wait(300);
    const rows = async () => Object.values(await k.list()).flat().filter((key) => !key.startsWith("#")).sort();
    const needed = [...new Set(await rows())];
    ok(needed.includes("ask") && needed.includes("approve") && !needed.includes("done"), `listed: ${needed}`);
    ok(label.startsWith(`Needs you: ${needed.length} chat`), `count: ${label}`);
    await k.page.screenshot({ path: `${shots}${where.replace(" ", "-")}-needs-you.png` });
    const seen = [];
    for (let i = 0; i <= needed.length; i += 1) {
      await k.page.evaluate(() => t3.next());
      await k.wait(phone ? 450 : 120);
      seen.push(await k.page.evaluate(() => t3.opened.at(-1)));
    }
    same([...seen.slice(0, -1)].sort(), needed, "each once");
    same(seen.at(-1), seen[0], "around again");
    // The one you are answering stays while it is open.
    const open = seen.at(-1);
    await k.page.evaluate((id) => t3.host.update(id, { pendingPermissions: [], requiresAttention: false, attentionReason: null, status: "idle", lastError: null }), open);
    await k.wait(900);
    ok((await rows()).includes(open), "the open chat vanished");
    await k.page.evaluate(() => t3.next());
    await k.wait(500);
    ok(!(await rows()).includes(open), "an answered chat stayed");
    await button.click();
    await k.wait(200);
    ok((await rows()).includes("done"), "all chats are not back");
  }, query);
}
for (const [where, query] of [["mouse", "height=420"], ["phone app", "os=ios&height=420"]]) {
  test(`${where}: the bar for pinned chats says which of them work`, async (k) => {
    await k.page.evaluate(() => {
      const at = new Date().toISOString();
      const pinned = { "t3-sidebar.state": { v: 1, pinned: { at } } };
      const busy = { status: "running", activeTurn: { turnId: "t", startedAt: at }, pendingPermissions: [], requiresAttention: false, attentionReason: null, metadata: pinned };
      t3.host.update("done", { ...busy, createdAt: "2020-01-01T00:00:00.000Z" });
      t3.host.update("ask", { ...busy, workspaceId: "ws-done", createdAt: "2022-01-01T00:00:00.000Z" });
      t3.host.setPreferences({ workspaceChats: true, statusLook: "gradient-right", statusEdge: true, turningMarks: true });
    });
    await k.wait(1000);
    await k.id("t3-sidebar-scroll").evaluate((n) => (n.scrollTop = 700));
    await k.wait(400);
    const bar = k.id("t3-sidebar-pinned-bar");
    const label = await bar.getAttribute("aria-label");
    ok(/^2 pinned above: (Fix cart total rounding|Pick a date library)/.test(label), `names: ${label}`);
    ok(label.includes(". 2 working"), `status: ${label}`);
    same(await k.id("t3-sidebar-pinned-bar-status").innerText(), "2 working", "words");
    same(await bar.locator("xpath=..").locator('[data-testid="t3-sidebar-status-gradient-right"], [data-testid="t3-sidebar-edge"]').count(), 2, "gradient and edge");
    await k.page.screenshot({ path: `${shots}report/pinned-bar-${query.includes("ios") ? "phone" : "mouse"}.png`, clip: { x: 0, y: 0, width: query.includes("ios") ? 390 : 340, height: 420 } });
    const more = k.id("t3-sidebar-working-pinned");
    same(await more.count(), 0, "shown while Working is open");
    await k.open("working");
    same(await more.innerText(), "2 pinned", "on the closed heading");
    await k.page.screenshot({ path: `${shots}report/working-closed-${query.includes("ios") ? "phone" : "mouse"}.png`, clip: { x: 0, y: 0, width: query.includes("ios") ? 390 : 340, height: 420 } });
    await more.click();
    await k.wait(900);
    same(await k.id("t3-sidebar-scroll").evaluate((n) => n.scrollTop), 0, "did not lead to the pinned chats");
    same(await more.count(), 1, "the press opened Working");
  }, query);
}
test("a workspace moves as one row", async (k) => {
  await k.page.evaluate(() => {
    t3.host.update("done", { createdAt: "2020-01-01T00:00:00.000Z" });
    t3.host.update("ask", { workspaceId: "ws-done", createdAt: "2022-01-01T00:00:00.000Z" });
    t3.host.setPreferences({ workspaceChats: true });
  });
  await k.wait(900);
  await k.id("t3-sidebar-inside-done").click();
  await k.wait(200);
  await k.lift(k.row("done"));
  same([await k.row("ask").count(), await k.id("t3-sidebar-tab").count()], [0, 0], "the inside is in the way of a drag");
  await k.to((await k.box(k.row("approve"))).y + 10);
  const lines = await k.page.evaluate(() => {
    const at = (id) => document.querySelector(`[data-testid="${id}"]`);
    return at("t3-sidebar-inside-done").closest("[data-t3-row]") === at("t3-sidebar-row-done").closest("[data-t3-row]");
  });
  ok(lines, "the line does not move with its chat");
  await k.page.screenshot({ path: `${shots}inside-drag.png` });
  await k.drop();
  let { inbox } = await k.list();
  same(inbox.slice(inbox.indexOf("done"), inbox.indexOf("done") + 3), ["done", "ask", "approve"], "above the other chat, with its inside");
  await k.menu("done", "Pin chat");
  await k.wait(300);
  ({ inbox } = await k.list());
  ok(inbox.indexOf("ask") === inbox.indexOf("done") + 1, `the inside did not follow into Pinned: ${inbox}`);
}, "tabs=1");
test("settings: a style sets several options, and My own mix brings yours back", async (k) => {
  const style = k.page.locator('[aria-label="Style"]');
  const own = style.getByText("My own mix");
  const pick = async (name) => (await style.getByText(name).click(), await k.wait(200));
  const prefs = () => k.page.evaluate(() => t3.host.preferences());
  same(await own.count(), 0, "a mix without one");
  await k.page.evaluate(() => t3.host.setPreferences({ corners: "square", palette: "ocean" }));
  await k.wait(200);
  same(await own.count(), 1, "a changed option is not a mix");
  await pick("Colorful");
  await k.page.screenshot({ path: `${shots}style-colorful.png` });
  let now = await prefs();
  same([now.corners, now.statusLook, now.palette], ["round", "gradient-right", "ocean"], "Colorful");
  await pick("My own mix");
  now = await prefs();
  same([now.corners, now.statusLook, now.cardRows], ["square", "mark", false], "my own");
}, "settings=1");
test("Group by workspace: a chat can leave its group, and dragging leaves nothing behind", async (k) => {
  await k.page.evaluate(() => t3.host.setPreferences({ workspaceGroups: true }));
  await k.wait(300);
  await k.lift(k.row("ask"));
  await k.to((await k.box(k.row("done"))).y + 6);
  same(await k.id("t3-sidebar-tab").count(), 0, "tabs in the way of a drag");
  await k.drop();
  same(await k.group("ask"), "Fix cart total rounding", "joined");
  same(await k.id("t3-sidebar-tab").count(), 4, "tabs back");
  await k.undo();
  same(await k.group("ask"), null, "Undo");
  await k.menu("done", "Change group…");
  await k.pick("Remove from group");
  same((await k.agent("done")).metadata["t3-sidebar.group"], { id: "none" }, "stays out");
  same(await k.id("t3-sidebar-group-active-workspace-ws-done").count(), 0, "heading left");
}, "tabs=1");
test("Group by workspace: a machine that cannot list terminals does not break the others", async (k) => {
  await k.page.evaluate(() => t3.host.setPreferences({ workspaceGroups: true }));
  await k.wait(400);
  same((await k.id("t3-sidebar-tab").evaluateAll((all) => all.map((n) => n.textContent))).sort(), ["cart.ts", "localhost:3000", "npm run dev"], "tabs");
}, "tabs=1&oldhost=h3");
for (const [name, query, kept] of [["is forgotten", "", false], ["is kept while a machine is away", "offline=h1", true]]) {
  test(`the closed state of an emptied group ${name}`, async (k) => {
    const heading = k.id("t3-sidebar-group-active-g-db");
    const stored = () => k.page.evaluate(() => JSON.parse(localStorage.getItem("t3-sidebar:toggled-groups")));
    await heading.click();
    await k.id(SPEED).click();
    await k.wait(100);
    const both = await stored();
    ok(both.includes("g-db") && both.includes("g-speed"), `not remembered: ${both}`);
    await k.groupMenu("t3-sidebar-group-active-g-db", "Ungroup chats");
    same(await heading.count(), 0, "heading left");
    await k.undo();
    ok(!(await k.list()).inbox.includes("db-1"), "Undo opened the closed group");
    await k.groupMenu("t3-sidebar-group-active-g-db", "Ungroup chats");
    await k.wait(10_800);
    const later = await stored();
    same([later.includes("g-db"), later.includes("g-speed")], [kept, true], "remembered afterwards");
  }, query);
}
test("drag: a heading moves the whole group", async (k) => {
  await k.lift(k.id("t3-sidebar-group-active-g-db"));
  await k.to((await k.box(k.id(SPEED))).y - 14);
  await k.page.screenshot({ path: `${shots}drag-group.png` });
  await k.drop();
  const { inbox } = await k.list();
  ok(inbox.indexOf("#active-g-db") < inbox.indexOf("#active-g-speed"), "order");
  same(inbox.slice(inbox.indexOf("#active-g-db"), inbox.indexOf("#active-g-db") + 3), ["#active-g-db", "db-1", "db-2"], "members");
  ok(await k.row("db-1").isVisible(), "the drop closed the group");
});
test("drag: Escape, leaving the sidebar and a small move change nothing", async (k) => {
  const before = (await k.list()).inbox;
  await k.lift(k.row("approve"));
  await k.to(300);
  await k.page.keyboard.press("Escape");
  await k.wait(400);
  await k.page.mouse.up();
  await k.lift(k.row("ask"));
  await k.to(300, 700);
  await k.drop();
  await k.lift(k.row("ask"));
  await k.drop();
  same((await k.list()).inbox, before, "order");
  same(await k.page.evaluate(() => t3.host.calls.length), 0, "writes");
  same(await k.id("t3-sidebar-drag-ghost").count(), 0, "ghost left behind");
  same(await k.page.evaluate(() => [...document.querySelectorAll("[data-t3-row]")].filter((n) => n.style.transform || n.style.visibility).length), 0, "styles left behind");
  await k.row("ask").click();
  same(await k.page.evaluate(() => t3.opened), ["ask"], "clicks work after a drag");
});
test("drag: Working chats sort among themselves, keep it, and pin", async (k) => {
  same((await k.list()).working, ["work-1", "work-2"], "start");
  await k.lift(k.row("work-1"));
  await k.to((await k.box(k.row("work-2"))).y + 40);
  await k.page.screenshot({ path: `${shots}drag-working.png` });
  await k.drop();
  same((await k.list()).working, ["work-2", "work-1"], "order");
  await k.wait(1100);
  same((await k.list()).working, ["work-2", "work-1"], "order after refresh");
  same(await k.id("t3-sidebar-shelf-working").evaluate((n) => n.scrollTop), 0, "shelf scrolled");
  await k.lift(k.row("work-1"));
  await k.to(300);
  same(await k.id("t3-sidebar-drag-verb").innerText(), "Pin", "verb");
  await k.drop();
  ok((await k.state("work-1")).pinned, "not pinned");
  await k.lift(k.row("work-2"));
  await k.to((await k.box(k.id("t3-sidebar-section-settled"))).y + 12);
  await k.drop();
  ok(!(await k.state("work-2")).settled, "settled a working chat");
});
test("drag: the list scrolls at its edge", async (k) => {
  await k.lift(k.row("approve"));
  const box = await k.box(k.id("t3-sidebar-scroll"));
  const top = () => k.id("t3-sidebar-scroll").evaluate((n) => n.scrollTop);
  const before = await top();
  await k.to(box.y + box.height - 6);
  await k.wait(700);
  ok((await top()) > before + 60, "did not scroll");
  await k.page.keyboard.press("Escape");
});

test("settings: folders, groups, branch, auto-settle", async (k) => {
  const flip = (label) => k.page.getByRole("switch", { name: label }).click({ force: true }).then(() => k.wait(150));
  await flip("Group by project");
  ok((await k.list()).inbox.some((key) => key.startsWith("#active-project:")), "folders");
  await k.lift(k.row("approve"));
  same(await k.id("t3-sidebar-drag-ghost").count(), 0, "dragged inside folders");
  await k.page.mouse.up();
  await flip("Group by project");
  await flip("Thread groups");
  ok(!(await k.list()).inbox.some((key) => key.startsWith("#")), "groups off");
  await flip("Thread groups");
  await flip("Show branch");
  ok(!(await k.id("sidebar").innerText()).includes("cart-rounding"), "branch hidden");
  await k.page.evaluate(() => t3.host.update("closed", { createdAt: new Date(Date.now() - 9 * 864e5).toISOString(), lastUserMessageAt: null }));
  await k.wait(1100);
  await k.page.getByText("After 7 days idle").click();
  await k.wait(400);
  ok((await k.state("closed")).settled, "auto-settle");
  ok(!(await k.state("docs")).settled, "settled a recent chat");
}, "settings=1&width=340");
const finish = (k, chat) =>
  k.page.evaluate((id) => t3.host.update(id, { status: "idle", activeTurn: null, waitingOn: 0, backgroundWork: { count: 0 }, requiresAttention: true, attentionReason: "finished", attentionTimestamp: new Date().toISOString() }), chat).then(() => k.wait(1150));
const flashing = (k) => k.page.locator('[data-testid="sidebar"] [data-testid^="t3-sidebar-flash-"]');
for (const motion of ["Blink", "Pulse", "Wave"]) {
  test(`state change: ${motion.toLowerCase()} on the row, then still`, async (k) => {
    same(await flashing(k).count(), 0, "moves on load");
    await k.page.getByText(motion, { exact: true }).click();
    await finish(k, "work-1");
    same(await flashing(k).evaluateAll((n) => n.map((e) => e.dataset.testid)), [`t3-sidebar-flash-${motion.toLowerCase()}-done`], "one row in the color of Done");
    const look = () => flashing(k).first().evaluate((n) => { const s = getComputedStyle(n.firstElementChild); return s.opacity + s.transform; });
    const frames = new Set();
    for (let index = 0; index < 30 && frames.size <= 2; index += 1) {
      frames.add(await look());
      await k.wait(70);
    }
    ok(frames.size > 2, `does not move: ${[...frames]}`);
    await k.row("work-1").scrollIntoViewIfNeeded();
    await k.page.screenshot({ path: `${shots}motion-${motion.toLowerCase()}.png` });
    await k.wait(2800);
    same(await flashing(k).count(), 0, "still moving");
  }, "settings=1");
}
test("state change: nothing when off, and not for your own actions", async (k) => {
  await k.menu("done", "Settle chat");
  await k.menu("docs", "Pin chat");
  same(await flashing(k).count(), 0, "moved for your own action");
  await k.page.getByText("Off", { exact: true }).first().click();
  await finish(k, "work-1");
  same(await flashing(k).count(), 0, "moved while off");
}, "settings=1");
test("state change: a closed group and a closed shelf move for the chat inside", async (k) => {
  await k.id(SPEED).click();
  await k.open("working");
  await k.page.evaluate(() => {
    t3.host.update("speed-2", { status: "error", lastError: "x", requiresAttention: true, attentionReason: "error" });
    t3.host.update("done", { status: "running", requiresAttention: false, attentionReason: null });
  });
  await k.wait(1150);
  same((await flashing(k).evaluateAll((n) => n.map((e) => e.dataset.testid))).sort(), ["t3-sidebar-flash-pulse-failed", "t3-sidebar-flash-pulse-working"], "heading and shelf");
});
const goOn = (k, chat, patch = {}) =>
  k.page.evaluate(([id, more]) => t3.host.update(id, { activeTurn: { turnId: `t-${Date.now()}`, startedAt: new Date().toISOString() }, ...more }), [chat, patch]).then(() => k.wait(1150));
const replied = (k) => k.page.locator('[data-testid="t3-sidebar-replied"]');
test("a chat that replied and kept working moves and stays marked until opened", async (k) => {
  same(await replied(k).count(), 0, "marks on load");
  await goOn(k, "work-1");
  same(await flashing(k).evaluateAll((n) => n.map((e) => e.dataset.testid)), ["t3-sidebar-flash-pulse-done"], "motion");
  ok(/^Replied \d+s ago$/.test((await k.row("work-1").locator('[data-testid="t3-sidebar-replied"]').innerText()).trim()), "mark");
  await k.page.screenshot({ path: `${shots}replied.png` });
  await k.wait(3200);
  same(await flashing(k).count(), 0, "still moving");
  same(await replied(k).count(), 1, "mark gone too early");
  await k.open("working");
  same(await k.id("t3-sidebar-section-working").locator('[data-testid="t3-sidebar-replied"]').count(), 1, "closed shelf");
  await k.open("working");
  await k.row("work-1").click();
  await k.wait(100);
  same(await replied(k).count(), 0, "mark after opening");
  await goOn(k, "work-1");
  same(await replied(k).count(), 0, "marked the open chat");
});
test("done, then working again by itself, keeps the reply mark; your own message does not", async (k) => {
  await finish(k, "work-1");
  same(await replied(k).count(), 0, "Done needs no second mark");
  await goOn(k, "work-1", { status: "running", requiresAttention: false, attentionReason: null, attentionTimestamp: null });
  same(await replied(k).count(), 1, "reply forgotten");
  await goOn(k, "work-1", { lastUserMessageAt: new Date().toISOString() });
  same(await replied(k).count(), 0, "marked after your message");
});
test("select: Ctrl click adds, Shift click takes a range, one menu for all", async (k) => {
  await k.row("approve").click({ modifiers: ["Control"] });
  ok((await k.id("t3-sidebar-selection").innerText()).startsWith("2 chats selected"), "starts from the open chat");
  await k.row("models").click({ modifiers: ["Control"] });
  await k.row("approve").click({ modifiers: ["Control"] });
  same(await k.id("t3-sidebar-selection").count(), 0, "empty selection still shown");
  await k.row("ask").click({ modifiers: ["Control"] });
  await k.row("models").click({ modifiers: ["Control"] });
  await k.row("dark").click({ modifiers: ["Shift"] });
  const { inbox } = await k.list();
  const between = inbox.slice(inbox.indexOf("ask"), inbox.indexOf("dark") + 1);
  same(await k.page.evaluate(() => t3.opened), [], "selecting opened a chat");
  await k.row("ask").scrollIntoViewIfNeeded();
  await k.page.screenshot({ path: `${shots}select.png` });
  await k.menu("done");
  await k.page.screenshot({ path: `${shots}select-menu.png` });
  await k.pick("Pin (" + between.length + ")");
  for (const chat of between) ok((await k.state(chat)).pinned, `${chat} not pinned`);
  same(await k.id("t3-sidebar-selection").count(), 0, "selection ended");
  same(await k.undoText(), `Pinned ${between.length} chats`, "undo text");
  await k.undo();
  for (const chat of between) ok(!(await k.state(chat)).pinned, `${chat} still pinned`);
});
test("select: group, settle what can be settled, archive", async (k) => {
  const pick = async (...chats) => {
    for (const chat of chats) await k.row(chat).click({ modifiers: ["Control"] });
  };
  await pick("models", "dark", "docs");
  await k.row("models").click({ modifiers: ["Control"] });
  await k.menu("docs", "Move to group…");
  await k.id("t3-sidebar-selection-group").fill("Writing");
  await k.page.keyboard.press("Enter");
  await k.wait();
  same([await k.group("dark"), await k.group("docs"), await k.group("models")], ["Writing", "Writing", null], "grouped");
  await pick("models", "approve", "done");
  await k.row("models").click({ modifiers: ["Control"] });
  await k.id("t3-sidebar-selection-actions").click();
  await k.pick("Settle (1)");
  ok((await k.state("done")).settled && !(await k.state("approve")).settled, "settle");
  await pick("models", "closed", "failed");
  await k.row("models").click({ modifiers: ["Control"] });
  await k.menu("closed", "Archive (2)…");
  ok(!(await k.agent("closed")).archivedAt, "archived without confirming");
  await k.pick("Archive 2 chats");
  await k.wait(1100);
  ok((await k.agent("closed")).archivedAt && (await k.agent("failed")).archivedAt, "archive");
});
test("select: Escape and a plain click end it, a right-click elsewhere does not use it", async (k) => {
  await k.row("ask").click({ modifiers: ["Control"] });
  await k.page.keyboard.press("Escape");
  same(await k.id("t3-sidebar-selection").count(), 0, "Escape");
  await k.row("ask").click({ modifiers: ["Control"] });
  await k.menu("approve");
  ok(await k.id("t3-sidebar-thread-menu").isVisible(), "own menu");
  await k.page.keyboard.press("Escape");
  await k.wait(100);
  same(await k.id("t3-sidebar-selection").count(), 1, "Escape closed more than the menu");
  await k.row("ask").click();
  same(await k.id("t3-sidebar-selection").count(), 0, "click");
  same(await k.page.evaluate(() => t3.opened), ["ask"], "opened");
});
test("select on a phone: from the menu, then taps", async (k) => {
  await k.id("t3-sidebar-more-approve").click();
  await k.pick("Select chats…");
  await k.row("ask").click();
  ok((await k.id("t3-sidebar-selection").innerText()).startsWith("2 chats"), "two");
  await k.page.screenshot({ path: `${shots}phone-select.png` });
  same(await k.page.evaluate(() => t3.opened), [], "a tap opened a chat");
}, "compact=1");
test("select on a phone: with the button, straight into a group", async (k) => {
  await k.id("t3-sidebar-select").tap();
  ok((await k.id("t3-sidebar-selection").innerText()).startsWith("Tap chats"), "hint");
  for (const chat of ["ask", "failed", "approve"]) await k.row(chat).tap();
  await k.row("ask").tap();
  await k.row("ask").tap();
  ok((await k.id("t3-sidebar-selection").innerText()).startsWith("3 chats"), "three");
  await k.page.screenshot({ path: `${shots}phone-pick.png` });
  await k.id("t3-sidebar-selection-to-group").tap();
  await k.id("t3-sidebar-selection-group").fill("Payments");
  await k.page.screenshot({ path: `${shots}phone-pick-group.png` });
  await k.page.getByRole("button", { name: "Group 3 chats", exact: true }).click();
  await k.wait(500);
  for (const chat of ["ask", "failed", "approve"]) same(await k.group(chat), "Payments", chat);
  same(await k.id("t3-sidebar-selection").count(), 0, "still selecting");
  await k.id("t3-sidebar-select").tap();
  await k.row("done").tap();
  await k.row("done").tap();
  ok((await k.id("t3-sidebar-selection").innerText()).startsWith("Tap chats"), "taking the last one out ended it");
  await k.id("t3-sidebar-select").tap();
  same(await k.id("t3-sidebar-check-done").count(), 0, "circles left");
  same(await k.page.evaluate(() => [t3.opened, [...t3.missingIcons]]), [[], []], "opened a chat, or icons missing");
}, "os=ios");
test("details card: shows on rest, in full, and goes away", async (k) => {
  const card = k.id("t3-sidebar-hover-card");
  await k.row("release").hover();
  same(await card.count(), 0, "too early");
  await k.wait(700);
  const text = await card.innerText();
  for (const part of ["Prepare the 4.2 release", "acme/storefront", "macbook-pro", "release/4.2", "/work/release", "6 to push", "uncommitted changes", "#482", "demo-model"]) ok(text.includes(part), `missing ${part}`);
  ok((await k.box(card)).x >= 330, "covers the sidebar");
  await k.page.screenshot({ path: `${shots}hover.png` });
  await k.row("work-1").hover();
  await k.wait(700);
  ok((await card.innerText()).includes("7 subagents"), "second card");
  await k.menu("work-1");
  same(await card.count(), 0, "still there under a menu");
  await k.page.keyboard.press("Escape");
  await k.page.mouse.move(800, 900);
  await k.wait(700);
  same(await card.count(), 0, "still there");
  same(await k.page.evaluate(() => [...t3.missingIcons]), [], "icons that do not exist");
});
test("phone layout: menu button, long press, bottom sheet", async (k) => {
  await k.id("t3-sidebar-more-approve").click();
  await k.wait(150);
  ok(await k.id("t3-sidebar-thread-menu").isVisible(), "menu");
  await k.page.screenshot({ path: `${shots}phone-menu.png` });
  await k.pick("Pin chat");
  ok((await k.state("approve")).pinned, "pinned");
  same(await k.page.evaluate(() => [...t3.missingIcons]), [], "icons that do not exist");
  await k.page.screenshot({ path: `${shots}phone.png` });
}, "compact=1");
test("pinned chats scrolled away show a bar that leads back", async (k) => {
  const bar = k.id("t3-sidebar-pinned-bar");
  same(await bar.count(), 0, "at the top");
  await k.id("t3-sidebar-scroll").evaluate((n) => (n.scrollTop = 500));
  await k.wait(150);
  ok((await bar.innerText()).includes("Prepare the 4.2 release"), "name");
  await k.page.screenshot({ path: `${shots}pinned-bar.png` });
  await k.menu("dark", "Pin chat");
  await k.id("t3-sidebar-scroll").evaluate((n) => (n.scrollTop = 500));
  await k.wait(150);
  ok(/Dark mode.*Prepare/s.test(await bar.innerText()) && /\b2\b/.test(await bar.innerText()), "two pinned");
  await bar.click();
  await k.wait(700);
  same([await k.id("t3-sidebar-scroll").evaluate((n) => n.scrollTop), await bar.count()], [0, 0], "back at the top");
});
test("settings: the preview stays in sight beside the settings, above them in a narrow page", async (k) => {
  await k.page.setViewportSize({ width: 1300, height: 700 });
  await k.wait(200);
  const preview = await k.box(k.id("t3-sidebar-preview"));
  const first = k.page.getByRole("switch", { name: "Cards" });
  ok((await k.box(first)).x < preview.x && preview.x + preview.width <= 1300, "not at the right");
  const last = k.page.getByRole("switch", { name: /^Settle when the pull request/ });
  await last.scrollIntoViewIfNeeded();
  await k.wait(200);
  const after = await k.box(k.id("t3-sidebar-preview"));
  ok(after.y >= 0 && after.y + after.height <= 700, `out of sight: ${JSON.stringify(after)}`);
  await k.page.screenshot({ path: `${shots}settings-beside.png` });
}, "settings=only&page=1000");
test("rounded font: the bundled one draws where the system has none", async (k) => {
  const width = () => k.row("release").getByText("Prepare the 4.2 release").evaluate((n) => {
    const range = document.createRange();
    range.selectNodeContents(n);
    return range.getBoundingClientRect().width;
  });
  const fonts = () => k.page.evaluate(() => [...document.fonts].filter((f) => f.family.includes("T3 Sidebar Rounded")).map((f) => f.status));
  const usual = await width();
  same(await fonts(), [], "loaded without being asked");
  await k.page.evaluate(() => t3.host.setPreferences({ roundedFont: true }));
  await k.wait(300);
  same((await fonts()).filter((status) => status === "loaded").length > 0, true, "not loaded");
  ok((await width()) !== usual, "looks the same");
  await k.page.screenshot({ path: `${shots}rounded.png` });
});
test("phone: a setting brings back unpinning with a tap on the pin", async (k) => {
  await k.page.evaluate(() => t3.host.setPreferences({ tapToUnpin: true }));
  await k.wait(150);
  await k.row("release").locator('[data-testid="t3-sidebar-pin"]').click();
  await k.wait();
  ok(!(await k.state("release")).pinned, "still pinned");
  same(await k.page.evaluate(() => t3.opened), [], "opened the chat");
}, "os=ios");
test("preview: follows the settings, plays the motion, and cannot be pressed", async (k) => {
  const preview = k.id("t3-sidebar-preview");
  const flip = (label) => k.page.getByRole("switch", { name: label }).click({ force: true }).then(() => k.wait(120));
  const has = async (part) => (await preview.innerText()).includes(part);
  await k.page.screenshot({ path: `${shots}preview.png` });
  for (const [label, part] of [["Show machine", "macbook-pro"], ["Show branch", "release/4.2"], ["Show lines changed", "+1.2k"], ["Show commits and uncommitted work", "↑6"], ["Show labels", "infra"], ["Show pull request", "482"]]) {
    ok(await has(part), `${part} missing`);
    await flip(label);
    ok(!(await has(part)), `${label} changed nothing`);
    await flip(label);
  }
  const marks = preview.locator('[data-testid="t3-sidebar-tasks"], [data-testid="t3-sidebar-ultracode"]');
  same(await marks.count(), 2, "agent marks");
  await flip("Show running subagents and Ultracode");
  same(await marks.count(), 0, "agent marks still shown");
  await flip("Working section");
  same(await preview.locator('[aria-label="Working, 1"]').count(), 0, "Working section");
  await flip("Show subagents");
  ok(await has("Look up the old bucket names"), "subagent");
  const moving = preview.locator('[data-testid^="t3-sidebar-flash-"]');
  same(await moving.count(), 0, "moves by itself");
  await k.page.getByText("Wave", { exact: true }).click();
  await k.wait(1400);
  same(await moving.evaluateAll((n) => n.map((e) => e.dataset.testid)), ["t3-sidebar-flash-wave-done"], "plays the choice");
  const color = () => preview.evaluate((n) => getComputedStyle(n).backgroundColor);
  const before = await color();
  await k.page.getByText("T3 Ocean", { exact: true }).click();
  await k.wait(120);
  ok((await color()) !== before, "colors");
  same(await k.id("t3-sidebar-layout").evaluate((n) => getComputedStyle(n).backgroundColor), await color(), "the sidebar has the preview's color");
  same(await preview.evaluate((n) => getComputedStyle(n).pointerEvents), "none", "pressable");
}, "settings=1");
test("settings: hours, no details card, settle on merge and stay restored", async (k) => {
  await k.page.getByRole("switch", { name: "Details on hover" }).click({ force: true });
  await k.row("docs").hover();
  await k.wait(700);
  same(await k.id("t3-sidebar-hover-card").count(), 0, "details card");
  await k.page.getByText("07:00", { exact: true }).click();
  await k.menu("docs", "Snooze…");
  await k.page.getByRole("button", { name: "Tomorrow", exact: true }).click();
  await k.wait();
  same(new Date((await k.state("docs")).snoozed.until).getHours(), 7, "morning hour");
  await k.page.getByRole("switch", { name: /^Settle when the pull request/ }).click({ force: true });
  await k.wait(400);
  ok((await k.state("closed")).settled, "closed pull request");
  ok(!(await k.state("speed-1")).settled, "settled an unread answer");
  await k.open("settled");
  await k.menu("closed", "Restore chat");
  await k.wait(1200);
  ok(!(await k.state("closed")).settled && (await k.list()).inbox.includes("closed"), "settled again after a restore");
}, "settings=1");

test("settings: row size", async (k) => {
  const size = async (id) => Math.round((await k.box(k.row(id))).height);
  const pick = async (label) => {
    await k.page.getByText(label, { exact: true }).click();
    await k.wait(200);
  };
  const start = await size("approve");
  await pick("Two lines");
  same([await size("approve"), await size("work-1"), await size("speed-1")], [46, 46, 46], "two lines");
  ok(await k.row("approve").locator('[data-testid="t3-sidebar-machine"]').isVisible(), "machine on two lines");
  await k.lift(k.row("work-1"));
  await k.page.mouse.move((await k.box(k.row("work-2"))).x + 60, (await k.box(k.row("work-2"))).y + 40, { steps: 10 });
  await k.wait(250);
  await k.page.mouse.up();
  await k.wait(500);
  same((await k.list()).working, ["work-2", "work-1"], "sorting short rows");
  await pick("One line");
  same([await size("approve"), await size("work-1"), await size("speed-1")], [36, 36, 36], "one line");
  same(await k.row("approve").locator('[data-testid="t3-sidebar-machine"]').count(), 0, "machine on one line");
  await pick("Three lines");
  same(await size("approve"), start, "back to three lines");
}, "settings=1");

// Phones, with real touches: once as a page in a phone's browser, once down the paths of the phone apps.
for (const [where, query] of [["phone browser", "compact=1"], ["phone app", "os=ios"]]) {
  test(`${where}: hold and drag sorts, a hold opens the menu, a swipe scrolls, a tap opens`, async (k) => {
    const inbox = async () => (await k.list()).inbox.filter((key) => ["approve", "ask", "failed"].includes(key));
    await k.touch.hold(k.row("ask"));
    same(await k.id("t3-sidebar-thread-menu").count(), 0, "menu before letting go");
    ok(/date-library[\s\S]*\/work\/ask/.test(await k.id("t3-sidebar-peek").innerText()), "details while holding");
    same(await k.page.evaluate(() => t3.ticks), [query.includes("ios") ? "medium" : 12], "ticks");
    await k.page.screenshot({ path: `${shots}${where.replace(" ", "-")}-peek.png` });
    await k.touch.to((await k.box(k.row("approve"))).y + 6);
    same(await k.id("t3-sidebar-peek").count(), 0, "details while dragging");
    await k.page.screenshot({ path: `${shots}${where.replace(" ", "-")}-drag.png` });
    ok(await k.id("t3-sidebar-lifted").isVisible(), "no lifted row");
    same(await k.id("t3-sidebar-scroll").locator('[data-testid="t3-sidebar-row-ask"]').evaluate((n) => { let node = n; while (node && node.style?.opacity !== "0") node = node.parentElement; return Boolean(node); }), true, "the row also shows at its old place");
    await k.touch.drop();
    same(await inbox(), ["ask", "approve", "failed"], "order");
    same(await k.id("t3-sidebar-lifted").count(), 0, "lifted row left behind");
    same(await k.id("t3-sidebar-thread-menu").count(), 0, "the drop opened a menu");
    same(await k.page.evaluate(() => t3.opened), [], "the drop opened a chat");
    await k.wait(1100);
    same(await inbox(), ["ask", "approve", "failed"], "order after refresh");
    await k.touch.hold(k.row("ask"));
    await k.touch.drop();
    ok(await k.id("t3-sidebar-thread-menu").isVisible(), "no menu after a hold");
    same(await k.id("t3-sidebar-peek").count(), 0, "card behind the menu");
    ok(/date-library[\s\S]*\/work\/ask/.test(await k.id("t3-sidebar-details").innerText()), "details");
    await k.page.screenshot({ path: `${shots}${where.replace(" ", "-")}-details.png` });
    await k.page.getByRole("button", { name: "Close", exact: true }).click();
    await k.wait(300);
    const top = () => k.id("t3-sidebar-scroll").evaluate((n) => n.scrollTop);
    const before = await top();
    await k.touch.swipe(k.row("ask"), -160);
    ok((await top()) > before + 60, "did not scroll");
    same(await k.id("t3-sidebar-lifted").count(), 0, "a swipe lifted a row");
    await k.row("failed").tap();
    await k.wait(400);
    same(await k.page.evaluate(() => t3.steps), ["close", "open"], "closes before it opens the chat");
    same(await k.page.evaluate(() => t3.opened), ["failed"], "tap");
    same(await k.page.evaluate(() => [...t3.missingIcons]), [], "icons that do not exist");
  }, query);
  test(`${where}: drag onto Settled, onto Pinned, into a group, a whole group, and in Working`, async (k) => {
    await k.touch.hold(k.row("done"));
    await k.touch.to((await k.box(k.id("t3-sidebar-section-settled"))).y + 14);
    same(await k.id("t3-sidebar-lifted-verb").innerText(), "Settle", "verb");
    await k.touch.drop();
    ok((await k.state("done")).settled, "not settled");
    await k.id("t3-sidebar-scroll").evaluate((n) => (n.scrollTop = 0));
    await k.wait(100);
    await k.touch.hold(k.row("model-a"));
    await k.touch.to((await k.box(k.row("release"))).y + 4);
    same(await k.id("t3-sidebar-lifted-verb").innerText(), "Pin", "verb");
    await k.touch.drop();
    ok((await k.state("model-a")).pinned, "not pinned");
    await k.undo();
    await k.touch.hold(k.row("approve"));
    await k.touch.to((await k.box(k.row("db-2"))).y + 12);
    await k.touch.drop();
    same(await k.group("approve"), "Database migration timeouts", "joined");
    await k.id("t3-sidebar-group-active-g-speed").evaluate((n) => {
      const list = document.querySelector('[data-testid="t3-sidebar-scroll"]');
      list.scrollTop += n.getBoundingClientRect().top - list.getBoundingClientRect().top - 70;
    });
    await k.touch.hold(k.id("t3-sidebar-group-active-g-db"));
    await k.touch.to((await k.box(k.id("t3-sidebar-group-active-g-speed"))).y);
    await k.page.screenshot({ path: `${shots}${where.replace(" ", "-")}-group.png` });
    await k.touch.drop();
    const { inbox } = await k.list();
    ok(inbox.indexOf("#active-g-db") < inbox.indexOf("#active-g-speed"), `group order: ${inbox}`);
    await k.touch.hold(k.row("work-1"));
    await k.touch.to((await k.box(k.row("work-2"))).y + 50);
    await k.touch.drop();
    same((await k.list()).working, ["work-2", "work-1"], "working order");
    same(await k.page.evaluate(() => t3.opened), [], "opened something");
  }, query);
}
for (const [where, query] of [["phone browser", "compact=1"], ["phone app", "os=ios"]]) {
  test(`${where}: swiping right settles with a tick and Undo, and restores`, async (k) => {
    // Moves sideways by `dx`, in steps, without letting go.
    const pull = async (chat, dx, dy = 0) => {
      await k.row(chat).scrollIntoViewIfNeeded();
      const box = await k.box(k.row(chat));
      const from = { x: box.x + 60, y: box.y + box.height / 2 };
      k.at = { ...from };
      await k.touch.send("touchStart", from.y);
      for (let step = 1; step <= 12; step += 1) {
        k.at.x = from.x + (dx * step) / 12;
        await k.touch.send("touchMove", from.y + (dy * step) / 12);
        await k.wait(16);
      }
    };
    const strip = k.id("t3-sidebar-swipe");
    const ticks = () => k.page.evaluate(() => t3.ticks.length);
    const still = async (chat, message) => same((await k.box(k.row(chat))).x < 40, true, message);
    await pull("done", 70);
    ok(await strip.isVisible(), "no strip");
    same(await ticks(), 0, "tick too early");
    await k.touch.drop();
    ok(!(await k.state("done")).settled, "a short swipe settled");
    same(await strip.count(), 0, "strip left behind");
    await still("done", "row left aside");
    await pull("done", 170);
    same(await ticks(), 1, "no tick");
    await k.wait(700);
    same(await k.id("t3-sidebar-peek").count(), 0, "a swipe held");
    await k.page.screenshot({ path: `${shots}${where.replace(" ", "-")}-swipe.png` });
    await k.touch.drop();
    ok((await k.state("done")).settled, "not settled");
    same((await k.list()).inbox.includes("done"), false, "still listed");
    await k.page.screenshot({ path: `${shots}${where.replace(" ", "-")}-swiped.png` });
    await k.undo();
    ok(!(await k.state("done")).settled, "not undone");
    ok((await k.list()).inbox.includes("done"), "not back");
    await still("done", "came back aside");
    await pull("ask", 200);
    await k.touch.drop();
    ok(!(await k.state("ask")).settled, "settled a chat that asks something");
    ok((await k.page.evaluate(() => JSON.stringify(t3.toasts))).includes("Answer the pending request"), "no reason");
    await still("ask", "blocked row left aside");
    for (const [dx, dy] of [[-170, 0], [60, -170]]) {
      await pull("done", dx, dy);
      await k.touch.drop();
      ok(!(await k.state("done")).settled, `settled by ${dx},${dy}`);
    }
    await k.open("settled");
    await pull("settled-1", 170);
    same(await strip.innerText(), "Restore", "verb");
    await k.touch.drop();
    ok(!(await k.state("settled-1")).settled, "not restored");
    same(await k.page.evaluate(() => t3.opened), [], "a swipe opened a chat");
    same(await k.id("t3-sidebar-thread-menu").count(), 0, "a swipe opened a menu");
    same(await k.page.evaluate(() => [...t3.missingIcons]), [], "icons that do not exist");
  }, query);
}
test("a chat waits while its workflow or subagents run, and counts them", async (k) => {
  const feed = (chat, id, status) => k.page.evaluate((args) => t3.host.subagent(...args), [chat, id, status]);
  const workspace = (chat, patch) => k.page.evaluate(([c, p]) => t3.host.updateWorkspace(c, p), [chat, patch]).then(() => k.wait(1150));
  const working = async (chat) => (await k.list()).working.includes(chat);
  const tasks = async (chat) => (await k.row(chat).locator('[data-testid="t3-sidebar-tasks"]').innerText()).trim();
  if (!(await k.list()).working.length) await k.open("working");
  ok(!(await working("docs")), "waits without a workflow");
  // As when the app opens halfway: only the workspace says that something runs.
  await workspace("docs", { status: "running" });
  ok(await working("docs"), "a running workspace");
  same(await tasks("docs"), "1+", "at least one");
  await feed("docs", "w1", "running");
  await feed("docs", "s1", "running");
  await k.wait(1150);
  same(await tasks("docs"), "2+", "two named, maybe more");
  await k.menu("docs");
  ok(await k.page.getByRole("button", { name: "Pin chat", exact: true }).count(), "no menu");
  ok(await k.page.getByText("Stop the chat before settling.").count(), "settle offered while a workflow runs");
  await k.page.keyboard.press("Escape");
  await feed("docs", "w1", "completed");
  await feed("docs", "s1", "failed");
  await workspace("docs", { status: "done" });
  ok(!(await working("docs")), "still waits after the end");
  // Quiet once while the app listens: from here the number is exact.
  await feed("docs", "w2", "running");
  await workspace("docs", { status: "running" });
  same(await tasks("docs"), "1", "exact");
  // A command the workflow left running is not a second subagent.
  await k.page.evaluate(() => t3.host.update("docs", { waitingOn: 1, backgroundWork: { count: 1 } }));
  await k.wait(1150);
  same(await tasks("docs"), "1", "a background command counted as a subagent");
  await k.row("docs").screenshot({ path: `${shots}workflow-row.png` });
  // With a terminal open nobody knows why the workspace runs.
  await workspace("dark", { status: "running", terminals: [{ id: "t" }] });
  ok(!(await working("dark")), "waits for a terminal");
});
for (const query of ["", "compact=1&width=390"]) test(`Show subagents: a chat opens to its running workflows and subagents ${query}`, async (k) => {
  const feed = (id, status, about) => k.page.evaluate((args) => t3.host.subagent(...args), ["docs", id, status, about]);
  const ago = (minutes) => new Date(Date.now() - minutes * 60_000).toISOString();
  if (!(await k.list()).working.length) await k.open("working");
  await k.page.evaluate(() => t3.host.updateWorkspace("docs", { status: "running" }));
  await feed("w1", "running", { title: "Workflow", description: "Review the release plan", createdAt: ago(3) });
  await feed("s1", "running", { title: "Explore", description: "Find the old links", createdAt: ago(1) });
  await k.wait(1150);
  const line = k.id("t3-sidebar-work-docs");
  const items = k.id("t3-sidebar-work-item");
  same(await line.count(), 0, "shown while the setting is off");
  await k.page.evaluate(() => t3.host.setPreferences({ showSubagents: true }));
  await k.wait(200);
  same((await line.innerText()).trim(), "2+ subagents and workflows", "line");
  same(await items.count(), 0, "starts open");
  same(await k.row("docs").locator('[data-testid="t3-sidebar-tasks"]').count(), 0, "counted twice");
  await line.click();
  same((await items.allInnerTexts()).map((text) => text.split("\n")[0]), ["Review the release plan", "Find the old links"], "names");
  same(await k.id("t3-sidebar-work-more").count(), 1, "maybe more");
  await k.id("t3-sidebar-layout").screenshot({ path: `${shots}work-list-${query ? "phone" : "desktop"}.png` });
  await feed("w1", "completed");
  await k.wait(1150);
  same(await items.count(), 1, "an ended one stays");
  await line.click();
  same(await items.count(), 0, "does not close");
}, query);
for (const query of ["", "compact=1&width=390"]) test(`Show background tasks: a chat opens to their names ${query}`, async (k) => {
  const at = new Date(Date.now() - 5 * 60_000).toISOString();
  const task = (id, kind, description, command) => ({ id, kind, description, command, startedAt: at });
  await k.page.evaluate((items) => t3.host.background("work-2", items), [task("a", "shell", "Watch the disk", "df -h"), task("b", "shell", null, "npm run dev"), task("c", "heartbeat", "Every hour")]);
  if (!(await k.list()).working.length) await k.open("working");
  const line = k.id("t3-sidebar-work-work-2");
  const mark = k.row("work-2").locator('[data-testid="t3-sidebar-background"]');
  const names = async () => (await k.id("t3-sidebar-work-item").allInnerTexts()).map((text) => text.split("\n")[0]);
  const following = () => k.page.evaluate(() => t3.host.backgroundListeners());
  same([await line.count(), await mark.count()], [0, 1], "setting off");
  await k.page.evaluate(() => t3.host.setPreferences({ showBackgroundTasks: true }));
  await k.wait(200);
  same([(await line.innerText()).trim(), await mark.count(), await following()], ["2 background tasks", 0, 0], "closed asks for nothing");
  await line.click();
  await k.wait(150);
  same(await names(), ["Watch the disk", "npm run dev"], "names without the heartbeat");
  await k.id("t3-sidebar-layout").screenshot({ path: `${shots}tasks-${query ? "phone" : "desktop"}.png` });
  await k.page.evaluate((items) => t3.host.background("work-2", items), [task("b", "shell", null, "npm run dev")]);
  await k.wait(100);
  same(await names(), ["npm run dev"], "an ended one stays");
  // Both settings share one line.
  await k.page.evaluate(() => { t3.host.setPreferences({ showSubagents: true }); t3.host.subagent("work-2", "w", "running", { title: "Workflow", description: "Review" }); });
  await k.page.evaluate(() => t3.host.updateWorkspace("work-2", { status: "running" }));
  await k.wait(1150);
  same((await line.innerText()).trim(), "1+ workflows · 1 background task", "together");
  same(await names(), ["Review", "npm run dev"], "together, open");
  await line.click();
  await k.wait(100);
  same(await following(), 0, "still follows after closing");
}, query);
test("Moving status: still by default, and no script while they turn", async (k) => {
  if (!(await k.list()).working.length) await k.open("working");
  const turning = k.id("t3-sidebar-turning");
  same(await turning.count(), 0, "turns by default");
  await k.page.evaluate(() => t3.host.setPreferences({ turningMarks: true }));
  await k.wait(150);
  ok(await k.row("work-1").locator('[data-testid="t3-sidebar-turning"]').count(), "does not turn");
  const style = () => turning.first().evaluate((n) => [getComputedStyle(n).animationName, getComputedStyle(n).animationTimingFunction, n.offsetWidth === n.offsetHeight]);
  same(await style(), ["t3-sidebar-turning", "steps(12)", true], "browser animation");
  await k.page.emulateMedia({ reducedMotion: "reduce" });
  same((await style())[0], "none", "reduced motion");
});
const LOOKS = [["row", "breathe"], ["gradient-right", "tide"], ["gradient-left", "tide"], ["large-right", "spin"], ["large-left", "spin"]];
for (const [where, query] of [["desktop", ""], ["phone app", "os=ios"]]) {
  test(`status looks on ${where}: each side, cut by the row, small mark gone only under a large one`, async (k) => {
    const set = async (values) => { await k.page.evaluate((v) => t3.host.setPreferences(v), values); await k.wait(250); };
    same(await k.page.locator('[data-testid^="t3-sidebar-status-"]').count(), 0, "changed by default");
    await k.id(SPEED).click();
    for (const [look] of LOOKS) {
      await set({ statusLook: look });
      const picture = (chat) => k.row(chat).locator(`xpath=../..`).locator(`[data-testid="t3-sidebar-status-${look}"]`);
      same([await picture("work-1").count(), await picture("done").count(), await picture("docs").count()], [1, 1, 0], `${look}: rows with a status`);
      same(await k.id("t3-sidebar-group-active-g-speed").locator("xpath=..").locator(`[data-testid="t3-sidebar-status-${look}"]`).count(), 1, `${look}: closed group`);
      const place = await picture("work-1").evaluate((n) => {
        const own = n.getBoundingClientRect(), inner = (n.querySelector("svg") ?? n.querySelector("[style*=gradient]") ?? n.firstElementChild).getBoundingClientRect();
        return { overflow: getComputedStyle(n).overflow, press: getComputedStyle(n).pointerEvents, middle: (inner.x + inner.width / 2 - own.x) / own.width };
      });
      same([place.overflow, place.press], ["hidden", "none"], look);
      if (look !== "row" && !query) ok(look.endsWith("right") ? place.middle > 0.7 : place.middle < 0.3, `${look} is at ${place.middle}`);
      ok((await k.row("work-1").innerText()).includes("Working"), "words");
      await k.page.screenshot({ path: `${shots}status-${query ? "phone-" : ""}${look}.png` });
    }
    await k.row("done").click();
    await k.wait(400);
    same(await k.page.evaluate(() => t3.opened), ["done"], "a picture is in the way");
    await set({ statusLook: "large-right", rowSize: "one" });
    same(await k.row("done").locator('[style*="7.5 12"], path[d="m7.5 12 3 3 6-6"]').count(), 0, "both marks");
    await set({ statusLook: "large-left", rowSize: "two", corners: "round", cardRows: true, statusEdge: true });
    await k.page.screenshot({ path: `${shots}status-${query ? "phone-" : ""}two-lines.png` });
  }, query);
}
test("status looks: each moves in its own way, fast or smooth, and rests with reduced motion", async (k) => {
  const work = k.row("work-1").locator("xpath=../..");
  for (const [look, move] of LOOKS) {
    await k.page.evaluate((statusLook) => t3.host.setPreferences({ statusLook, turningMarks: true, smoothStatus: false }), look);
    await k.wait(100);
    const style = (id) => work.locator(`[data-testid="${id}"]`).first().evaluate((n) => [getComputedStyle(n).animationName, getComputedStyle(n).animationTimingFunction]);
    const [name, timing] = await style(`t3-sidebar-${move}`);
    same([name, timing.startsWith("steps(")], [`t3-sidebar-${move === "spin" ? "turning" : move}`, true], `${look} fast`);
    same(await k.row("done").locator("xpath=../..").locator(`[data-testid="t3-sidebar-${move}"]`).count(), 0, "a finished chat moves");
    await k.page.evaluate(() => t3.host.setPreferences({ smoothStatus: true }));
    await k.wait(500);
    same((await style(`t3-sidebar-${move}-smooth`))[1], move === "spin" ? "linear" : "ease-in-out", `${look} smooth`);
    await k.page.emulateMedia({ reducedMotion: "reduce" });
    same((await style(`t3-sidebar-${move}-smooth`))[0], "none", `${look} reduced`);
    await k.page.emulateMedia({ reducedMotion: "no-preference" });
  }
});
test("status animation: smooth fades to the next state, also into another section; fast switches at once", async (k) => {
  const leaving = () => k.id("t3-sidebar-status-leaving").count();
  const watch = () => k.page.evaluate(() => new Promise((done) => {
    let most = 0;
    const until = Date.now() + 1500;
    const look = () => {
      most = Math.max(most, document.querySelectorAll('[data-testid="t3-sidebar-status-leaving"]').length);
      Date.now() < until ? requestAnimationFrame(look) : done(most);
    };
    look();
  }));
  const change = async (chat, patch) => {
    const seen = watch();
    await k.page.evaluate(([c, p]) => t3.host.update(c, p), [chat, patch]);
    return seen;
  };
  await k.page.evaluate(() => t3.host.setPreferences({ statusLook: "gradient-right" }));
  await k.wait(200);
  const done = { status: "idle", activeTurn: null, waitingOn: 0, backgroundWork: { count: 0 }, requiresAttention: true, attentionReason: "finished", attentionTimestamp: new Date().toISOString() };
  same(await change("work-1", done), 0, "fast fades");
  await k.page.evaluate(() => t3.host.setPreferences({ smoothStatus: true }));
  await k.wait(300);
  same(await leaving(), 0, "fades without a change");
  same(await change("ask", { status: "error", lastError: "x", requiresAttention: true, attentionReason: "error", pendingPermissions: [] }), 2, "picture and words");
  same(await change("work-2", done), 2, "into another section");
  same(await leaving(), 0, "left behind");
});
test("a change goes straight into the list, without reading it again", async (k) => {
  await k.wait(1500);
  const reads = () => k.page.evaluate(() => t3.host.listReads());
  const before = await reads();
  await k.page.evaluate(() => { t3.host.update("docs", { title: "A new title" }); t3.host.updateWorkspace("docs", { branch: "new-branch" }); });
  await k.wait(700);
  const text = await k.row("docs").innerText();
  ok(text.includes("A new title") && text.includes("new-branch"), `not shown: ${text}`);
  await k.page.evaluate(() => t3.host.update("docs", { archivedAt: new Date().toISOString() }));
  await k.wait(700);
  same(await k.row("docs").count(), 0, "an archived chat stays");
  same(await reads(), before, "read the whole list");
});
test("seconds rest while the sidebar is out of sight, and are right at once after", async (k) => {
  if (!(await k.list()).working.length) await k.open("working");
  const time = () => k.row("work-1").evaluate((n) => /\d+m \d\ds/.exec(n.textContent)?.[0]);
  const place = (display) => k.id("t3-sidebar-layout").evaluate((n, value) => (n.parentElement.style.display = value), display);
  await k.wait(1100);
  await place("none");
  await k.wait(1200);
  const hidden = await time();
  await k.wait(2200);
  same(await time(), hidden, "counts while hidden");
  await place("");
  await k.wait(1200);
  ok((await time()) !== hidden, "does not go on");
}, "compact=1&width=390");
for (const query of ["", "compact=1&width=390"]) test(`looks: themes, corners, cards, edge and font ${query}`, async (k) => {
  const set = (patch) => k.page.evaluate((p) => t3.host.setPreferences(p), patch).then(() => k.wait(150));
  if (!(await k.list()).working.length) await k.open("working");
  const css = (locator, name) => locator.evaluate((n, key) => getComputedStyle(n)[key], name);
  const layout = k.id("t3-sidebar-layout");
  const card = k.row("release").locator("..");
  const edge = (chat) => k.row(chat).locator("..").locator('[data-testid="t3-sidebar-edge"]');
  const title = k.row("release").getByText("Prepare the 4.2 release");
  const usual = await css(title, "fontFamily");
  same([await k.id("t3-sidebar-edge").count(), await css(card, "backgroundColor")], [0, "rgba(0, 0, 0, 0)"], "changed by default");
  for (const [palette, color] of [["paper", "rgb(244, 236, 220)"], ["terminal", "rgb(0, 0, 0)"], ["contrast", "rgb(0, 0, 0)"]]) {
    await set({ palette });
    same(await css(layout, "backgroundColor"), color, palette);
    same(await css(k.row("work-1"), "opacity"), "1", `${palette} fades a working chat`);
  }
  await set({ palette: "paper", corners: "round", cardRows: true, statusEdge: true, roundedFont: true });
  // A color that is still fading in is written with its opacity.
  same((await css(card, "backgroundColor")).replace(/^rgba\((.*), 1\)$/, "rgb($1)"), "rgb(251, 246, 236)", "card");
  same(await css(card, "borderTopLeftRadius"), query ? "20px" : "14px", "round");
  same(await Promise.all(["work-1", "work-2", "ask", "release"].map(async (chat) => ((await edge(chat).count()) ? css(edge(chat), "backgroundColor") : null))),
    ["rgb(29, 86, 136)", "rgb(107, 90, 71)", "rgb(84, 66, 156)", null], "edges");
  ok((await css(title, "fontFamily")).startsWith("ui-rounded") && !usual.startsWith("ui-rounded"), "font");
  await layout.screenshot({ path: `${shots}looks-${query ? "phone" : "desktop"}.png` });
  await k.menu("release");
  ok((await css(k.page.getByText("Unpin chat").last(), "fontFamily")).startsWith("ui-rounded"), "font in the menu");
  await k.page.keyboard.press("Escape");
  await set({ corners: "square" });
  same(await css(card, "borderTopLeftRadius"), "0px", "square");
}, query);
test("details: a working chat shows how long, and it counts on", async (k) => {
  await k.touch.hold(k.row("work-1"));
  const time = async (id) => /Working · (\d+m \d\ds)/.exec(await k.id(id).innerText())?.[1];
  const first = await time("t3-sidebar-peek");
  ok(first, "no time while holding");
  await k.wait(1200);
  ok((await time("t3-sidebar-peek")) !== first, "stands still");
  await k.touch.drop();
  ok(await time("t3-sidebar-details"), "no time in the menu");
}, "compact=1");
test("holding a chat: the card stays on screen, works in sorted lists, and can be off", async (k) => {
  const screen = await k.box(k.id("t3-sidebar-scroll"));
  for (const chat of ["release", "ask", "failed"]) {
    await k.touch.hold(k.row(chat));
    const [card, row] = [await k.box(k.id("t3-sidebar-peek")), await k.box(k.row(chat))];
    ok(card.y >= 0 && card.y + card.height <= 844 && card.x >= 0 && card.x + card.width <= screen.x + screen.width, `${chat}: card off screen`);
    ok(card.y + card.height <= row.y || card.y >= row.y + row.height, `${chat}: card covers the row`);
    same(card.y < row.y, row.y - card.height >= 16, `${chat}: above the row where it fits`);
    await k.page.screenshot({ path: `${shots}peek-${chat}.png` });
    await k.touch.drop();
    ok(await k.id("t3-sidebar-details").isVisible(), `${chat}: details in the menu`);
    await k.page.getByRole("button", { name: "Close", exact: true }).click();
    await k.wait(300);
  }
  await k.page.evaluate(() => t3.host.setPreferences({ groupByProject: true }));
  await k.wait();
  await k.touch.hold(k.row("failed"));
  await k.touch.to(k.at.y + 8, 2);
  ok(await k.id("t3-sidebar-peek").isVisible(), "no card when chats cannot be sorted");
  same(await k.id("t3-sidebar-lifted").count(), 0, "lifted though it cannot be sorted");
  await k.touch.drop();
  await k.page.getByRole("button", { name: "Close", exact: true }).click();
  await k.page.evaluate(() => t3.host.setPreferences({ groupByProject: false, detailsCard: false }));
  await k.wait(300);
  await k.touch.hold(k.row("failed"));
  same(await k.id("t3-sidebar-peek").count(), 0, "card though it is off");
  await k.touch.drop();
  await k.pick("Details…");
  ok(await k.id("t3-sidebar-details").isVisible(), "details page");
}, "compact=1");
test("a short sidebar scrolls as one list, and dragging still reaches every part", async (k) => {
  const scroll = k.id("t3-sidebar-scroll");
  ok((await k.box(scroll)).height > 250, "the inbox has no room");
  ok(await k.row("release").isVisible(), "first chat");
  await k.page.screenshot({ path: `${shots}phone-short.png` });
  await k.touch.hold(k.row("release"));
  const peek = await k.box(k.id("t3-sidebar-peek"));
  ok(peek.y >= 0 && peek.y + peek.height <= 380, `details cut off: ${JSON.stringify(peek)}`);
  await k.page.screenshot({ path: `${shots}peek-short.png` });
  await k.touch.drop();
  await k.page.getByRole("button", { name: "Close", exact: true }).click();
  await k.wait(300);
  await k.id("t3-sidebar-section-settled").scrollIntoViewIfNeeded();
  ok((await scroll.evaluate((n) => n.scrollTop)) > 500, "shelves scroll with the list");
  await k.touch.hold(k.row("work-1"));
  await k.touch.to((await k.box(k.row("work-2"))).y + 50);
  await k.touch.drop();
  same((await k.list()).working, ["work-2", "work-1"], "working order");
  await k.touch.hold(k.row("docs"));
  await k.touch.to((await k.box(scroll)).y + (await k.box(scroll)).height - 5);
  await k.wait(1500);
  await k.touch.to((await k.box(k.id("t3-sidebar-section-settled"))).y + 14);
  same(await k.id("t3-sidebar-lifted-verb").innerText(), "Settle", "verb");
  await k.touch.drop();
  ok((await k.state("docs")).settled, "not settled");
}, "compact=1&height=380");
test("a settled chat comes back when an agent starts a new turn, and stays after reading", async (k) => {
  await k.open("settled");
  ok((await k.list()).settled.includes("settled-1"), "start");
  await goOn(k, "settled-1", { status: "running" });
  ok((await k.list()).working.includes("settled-1"), "not in Working");
  await finish(k, "settled-1");
  same((await k.list()).inbox.filter((id) => !id.startsWith("#") && !/model|speed|db/.test(id)).slice(0, 2), ["release", "settled-1"], "not first");
  await k.page.evaluate(() => t3.host.update("settled-1", { requiresAttention: false, attentionReason: null, attentionTimestamp: null }));
  await k.wait(1150);
  ok(!(await k.list()).settled.includes("settled-1") && !(await k.state("settled-1")).settled, "settled again after reading");
});
test("phone app: plugin pages open from the search line", async (k) => {
  await k.page.evaluate(() => void (window.open = (url) => void (window.__opened = String(url))));
  await k.id("t3-sidebar-plugins").click();
  const menu = k.id("t3-sidebar-plugin-menu");
  await menu.getByText("Tasks", { exact: true }).waitFor();
  await k.wait(250);
  await k.page.screenshot({ path: `${shots}phone-plugins.png` });
  same([await menu.getByText("Agent Inbox", { exact: true }).count(), await menu.getByText("Gen-UI Gallery", { exact: true }).count()], [1, 0], "pages");
  await menu.getByText("Tasks", { exact: true }).click();
  await k.wait(200);
  same(await k.page.evaluate(() => window.__opened), "paseo://h/h1/plugin/better-paseo/surface/tasks", "link");
}, "os=ios");
test("phone app: a project without a picture gets the two-letter tile", async (k) => {
  const marks = async (id) => [await k.row(id).locator('[data-testid="t3-sidebar-monogram"]').count(), await k.row(id).locator('[data-testid="paseo-project-icon"]').count()];
  same([await marks("release"), await marks("failed")], [[1, 0], [0, 1]], "tiles");
}, "os=ios");
test("phone app: remembers what is open", async (k) => {
  await k.open("settled");
  await k.id("t3-sidebar-group-active-g-speed").click();
  await k.wait(200);
  await k.page.reload();
  await k.wait(700);
  const { settled, inbox } = await k.list();
  same([settled.length, inbox.includes("speed-1")], [10, false], "after a restart");
  same(await k.page.evaluate(() => localStorage.length), 0, "used the browser's storage");
}, "os=ios");
test("the sidebar's usual width shows every machine name", async (k) => {
  const cut = await k.page.evaluate(() =>
    [...document.querySelectorAll('[data-testid="t3-sidebar-machine"]')].flatMap((n) => {
      const range = document.createRange();
      range.selectNodeContents(n.lastChild);
      return range.getBoundingClientRect().width > n.lastChild.getBoundingClientRect().width + 0.05 ? [n.textContent] : [];
    }));
  same(cut, [], "cut machine names");
});
test("a clicked chat is marked before it is built", async (k) => {
  const seen = await k.row("done").evaluate(async (row) => {
    const marked = () => (row.closest("[aria-selected]") ?? row.querySelector("[aria-selected]")).getAttribute("aria-selected");
    row.click();
    await new Promise((resolve) => requestAnimationFrame(resolve));
    return [marked(), t3.opened.length];
  });
  same(seen, ["true", 0], "marked, not open yet");
  await k.wait();
  same(await k.page.evaluate(() => t3.opened), ["done"], "opened");
});

test("light theme and a narrow sidebar keep the machine readable", async (k) => {
  const widths = await k.page.evaluate(() => [...document.querySelectorAll('[data-testid="t3-sidebar-machine"]')].map((n) => n.lastChild.clientWidth));
  ok(Math.min(...widths) >= 30, `narrowest name is ${Math.min(...widths)}px`);
}, "theme=light&width=300");

const filter = process.argv[2] ?? "";
const part = /^(\d+)\/(\d+)$/.exec(filter);
const chosen = tests.filter(({ name }, index) => (part ? index % part[2] === part[1] - 1 : name.includes(filter)));
const results = await Promise.all(
  Array.from({ length: 6 }, async (_, lane) => {
    const out = [];
    for (let index = lane; index < chosen.length; index += 6) {
      const { name, run, query } = chosen[index];
      const params = new URLSearchParams(query);
      const context = await browser.newContext({
        viewport: params.get("compact") || params.get("os") ? { width: 390, height: 844 } : { width: 900, height: 1000 },
        hasTouch: Boolean(params.get("compact") || params.get("os")),
        deviceScaleFactor: 2,
      });
      const page = await context.newPage();
      page.setDefaultTimeout(6000);
      const errors = [];
      page.on("pageerror", (error) => errors.push(error.message));
      try {
        await page.goto(`${page_}?${query}`);
        await page.waitForSelector('[data-testid^="t3-sidebar-row-"]');
        await page.waitForTimeout(200);
        await run(kit(page));
        if (errors.length) throw new Error(`page error: ${errors[0]}`);
        out.push({ name, status: "passed" });
      } catch (error) {
        await page.screenshot({ path: `${shots}fail-${name.replace(/\W+/g, "-")}.png` }).catch(() => {});
        out.push({ name, status: "failed", message: `${String(error.message).split("\n").slice(0, 3).join(" ")}` });
      }
      await context.close();
    }
    return out;
  }),
);
await browser.close();
const flat = results.flat();
writeFileSync(`${shots}results${part ? `-${part[1]}` : ""}.json`, JSON.stringify(flat));
for (const { name, status, message } of flat) console.log(status === "passed" ? "ok  " : "FAIL", name, message ?? "");
console.log(`${flat.filter((r) => r.status === "passed").length}/${flat.length} passed`);
process.exit(flat.every((r) => r.status === "passed") ? 0 : 1);
