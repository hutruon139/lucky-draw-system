import { test, expect } from "@playwright/test";
import fs from "node:fs";
import { DRAW_FLOWS } from "../../src/logic/flows.js";
import { selectDraw, THIRD_QUOTAS } from "../../src/logic/generatePrizeQueue.js";
import { initialState, STORAGE_KEY as LEGACY_KEY } from "../../src/logic/drawState.js";
import { encodeSession } from "../../src/logic/flowStorage.js";

const people = JSON.parse(fs.readFileSync(new URL("../../src/data/participants.json", import.meta.url)));
const { third, big } = DRAW_FLOWS;
const getRaw = (page, flow) => page.evaluate(key => localStorage.getItem(key), flow.storageKey);
const saved = async (page, flow) => JSON.parse(await getRaw(page, flow)).state;
const startButton = page => page.getByRole("button", { name: "Bắt đầu", exact: true });
const stopButton = page => page.getByRole("button", { name: "Dừng", exact: true });
const continueButton = page => page.getByRole("button", { name: "Tiếp tục", exact: true });

async function clock(page) { await page.clock.install(); }
async function ready(page, flow) {
  await page.goto(flow.path);
  await expect(startButton(page)).toBeVisible();
  await page.clock.runFor(1000);
}
async function rawState(page, flow, state) {
  await page.evaluate(({ key, raw }) => localStorage.setItem(key, raw), { key: flow.storageKey, raw: encodeSession(flow, state) });
}
async function assertCode(page, number) {
  const digits = await page.locator(".reel-strip").evaluateAll(nodes => nodes.map(node => {
    const y = new DOMMatrixReadOnly(getComputedStyle(node).transform).m42;
    return String(Math.round(-y / node.firstElementChild.offsetHeight) % 10);
  }).join(""));
  expect(digits).toBe(number);
}
async function stopAndReveal(page, flow, count, keyboard = false) {
  if (keyboard) await page.keyboard.press("PageDown"); else await stopButton(page).click();
  await expect(stopButton(page)).toBeDisabled();
  await page.keyboard.press("Enter"); // Must not advance while settling.
  expect((await saved(page, flow)).history).toHaveLength(count);
  await page.clock.runFor(2800);
  const state = await saved(page, flow);
  expect(state.phase).toBe("winner");
  await assertCode(page, state.history.at(-1).participant.number);
  await page.clock.runFor(2400);
  await expect(page.locator(".announce-code")).toBeVisible();
  expect((await page.locator(".announce-code").textContent()).replaceAll(" ", "")).toBe(state.history.at(-1).participant.number);
  expect(await page.locator(".screen-image").evaluateAll(nodes => nodes.filter(n => getComputedStyle(n).visibility === "visible").length)).toBe(1);
}

test("chooser, deep links, refresh, back and forward do not start a draw", async ({ page }) => {
  await clock(page);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Chọn phần quay thưởng" })).toBeVisible();
  expect(await getRaw(page, third)).toBeNull();
  expect(await getRaw(page, big)).toBeNull();
  await page.getByRole("link", { name: /Giải ba/ }).click();
  await expect(startButton(page)).toBeVisible();
  await expect(page).toHaveURL(/\/third-prize$/);
  expect((await saved(page, third)).history).toHaveLength(0);
  await page.reload();
  await expect(startButton(page)).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("heading", { name: "Chọn phần quay thưởng" })).toBeVisible();
  await page.goForward();
  await expect(startButton(page)).toBeVisible();
  await page.goto(big.path + "/");
  await expect(startButton(page)).toBeVisible();
  await expect(page).toHaveTitle(/Giải lớn/);
  expect((await saved(page, big)).history).toHaveLength(0);
  expect(await page.locator(".screen-image").count()).toBe(12);
});

test("complete event on both routes: quotas, Stop guard, exact digits and terminal boundaries", async ({ page }) => {
  const errors = []; page.on("pageerror", error => errors.push(error.message));
  await clock(page);
  const winners = [];
  for (const flow of [third, big]) {
    await ready(page, flow);
    expect(await page.locator(".screen-image").count()).toBe(flow === third ? 4 : 12);
    await startButton(page).click();
    for (let i = 0; i < flow.prizes.length; i++) {
      await page.clock.runFor(1000);
      await page.mouse.click(30, 30); // Outside the Stop hotspot must do nothing.
      expect((await saved(page, flow)).phase).toBe("spinning");
      await stopAndReveal(page, flow, i + 1, i % 2 === 1);
      if (flow === third) await continueButton(page).click(); else await page.keyboard.press("Enter");
      if (flow === big && i < 2) {
        expect((await saved(page, flow)).phase).toBe("award");
        await page.clock.runFor(1000);
        await page.keyboard.press("ArrowRight");
        await page.clock.runFor(1000);
        await startButton(page).click();
      }
    }
    const final = await saved(page, flow);
    expect(final.phase).toBe("award");
    expect(final.history.map(d => d.prizeType)).toEqual(flow.prizes);
    winners.push(...final.history);
    const before = await getRaw(page, flow);
    await page.clock.runFor(1000);
    await page.mouse.click(600, 400);
    await page.keyboard.press("Enter");
    await page.keyboard.press("PageDown");
    expect(await getRaw(page, flow)).toBe(before);
    await page.reload();
    await expect(page.locator(".screen-image").first()).toBeAttached();
    expect((await saved(page, flow)).phase).toBe("award");
  }
  expect(new Set(winners.map(d => d.participant.number)).size).toBe(18);
  const counts = winners.filter(d => d.prizeType === "third").reduce((a, d) => {
    a[d.participant.region] = (a[d.participant.region] || 0) + 1; return a;
  }, {});
  expect(counts).toEqual(THIRD_QUOTAS);
  expect(errors).toEqual([]);
});

test("reload before and after Stop preserves the same selected person on both routes", async ({ page }) => {
  await clock(page);
  for (const flow of [third, big]) {
    await ready(page, flow);
    await startButton(page).click();
    const pending = (await saved(page, flow)).pending;
    await page.reload();
    await expect(startButton(page)).toBeVisible();
    await page.clock.runFor(1000);
    await startButton(page).click();
    expect((await saved(page, flow)).pending).toEqual(pending);
    await page.clock.runFor(1000);
    await stopButton(page).click();
    await page.reload();
    await expect(page.locator(".announce-code")).toBeVisible();
    expect((await saved(page, flow)).history).toHaveLength(1);
    expect((await saved(page, flow)).history[0]).toEqual(pending);
    expect((await page.locator(".announce-code").textContent()).replaceAll(" ", "")).toBe(pending.participant.number);
  }
});

test("reset and cancellation affect only the selected flow and never re-import the legacy session", async ({ page }) => {
  await clock(page);
  const history = [];
  while (history.length < 16) history.push(selectDraw(people, history, () => 0));
  await page.goto("/");
  const legacy = JSON.stringify({ history, pending: null, phase: "winner" });
  await page.evaluate(({ key, raw }) => localStorage.setItem(key, raw), { key: LEGACY_KEY, raw: legacy });
  await page.goto(third.path);
  await expect(page.locator(".screen-image")).toHaveCount(4);
  expect((await saved(page, third)).history).toHaveLength(15);
  await page.goto(big.path);
  await expect(page.locator(".announce-code")).toBeVisible();
  expect((await saved(page, big)).history).toHaveLength(1);
  const bigBefore = await getRaw(page, big);
  await page.goto(third.path);
  await page.clock.runFor(1000);
  const thirdBefore = await getRaw(page, third);
  page.once("dialog", dialog => dialog.dismiss());
  await page.keyboard.press("r");
  expect(await getRaw(page, third)).toBe(thirdBefore);
  page.once("dialog", async dialog => { expect(dialog.message()).toContain("Giải ba"); await dialog.accept(); });
  await page.keyboard.press("r");
  await expect(startButton(page)).toBeVisible();
  expect((await saved(page, third)).history).toHaveLength(0);
  expect(await getRaw(page, big)).toBe(bigBefore);
  await page.reload();
  await expect(startButton(page)).toBeVisible();
  expect((await saved(page, third)).history).toHaveLength(0);
  const thirdEmpty = await getRaw(page, third);
  await page.goto(big.path);
  await expect(page.locator(".announce-code")).toBeVisible();
  page.once("dialog", async dialog => { expect(dialog.message()).toContain("giải nhì"); await dialog.accept(); });
  await page.keyboard.press("r");
  await expect(startButton(page)).toBeVisible();
  expect((await saved(page, big)).history).toHaveLength(0);
  expect(await getRaw(page, third)).toBe(thirdEmpty);
  expect(await page.evaluate(key => localStorage.getItem(key), LEGACY_KEY)).toBe(legacy);
});

test("different-route tabs remain independent; stale same-route tabs cannot overwrite results", async ({ context }) => {
  const a = await context.newPage(), b = await context.newPage(), c = await context.newPage();
  await clock(a); await clock(b); await clock(c);
  await ready(a, third); await ready(b, big); await ready(c, third);
  await startButton(a).click();
  await expect(c.getByRole("alert")).toContainText("tab khác");
  await expect(b.getByRole("alert")).toHaveCount(0);
  const thirdBefore = await getRaw(a, third);
  await c.keyboard.press("r");
  expect(await getRaw(a, third)).toBe(thirdBefore);
  await startButton(b).click();
  await expect(a.getByRole("alert")).toHaveCount(0);
  const bigBefore = await getRaw(b, big);
  a.once("dialog", dialog => dialog.accept()); await a.keyboard.press("r");
  await expect(startButton(a)).toBeVisible();
  expect(await getRaw(b, big)).toBe(bigBefore);
});

test("corrupt sessions and failed writes block drawing without losing the other route", async ({ page }) => {
  await clock(page);
  await ready(page, third);
  const other = await getRaw(page, third);
  await page.evaluate(key => localStorage.setItem(key, "{bad"), big.storageKey);
  await page.goto(big.path);
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(startButton(page)).toHaveCount(0);
  page.once("dialog", dialog => dialog.accept()); await page.keyboard.press("r");
  await expect(startButton(page)).toBeVisible();
  expect(await getRaw(page, third)).toBe(other);
  const before = await getRaw(page, big);
  await page.evaluate(key => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function(k, value) {
      if (k === key) throw new DOMException("Cannot save session", "QuotaExceededError");
      return original.call(this, k, value);
    };
  }, big.storageKey);
  await page.clock.runFor(1000);
  await startButton(page).click();
  await expect(page.getByRole("alert")).toContainText("Cannot save session");
  expect(await getRaw(page, big)).toBe(before);
  expect(await getRaw(page, third)).toBe(other);
});

test("missing images fail visibly instead of starting on a blank stage", async ({ page }) => {
  await clock(page);
  await page.route("**/*third-spin*.jpg", route => route.abort());
  await page.goto(third.path);
  await expect(page.getByRole("alert")).toContainText("Không tải được hình ảnh");
  await expect(startButton(page)).toHaveCount(0);
  await page.clock.runFor(1000); await page.keyboard.press("Enter");
  expect((await saved(page, third)).history).toHaveLength(0);
  await page.goto(big.path);
  await expect(startButton(page)).toBeVisible();
});

test("focused buttons, repeated presenter keys and fast presses cannot skip a prize", async ({ page }) => {
  await clock(page);
  await ready(page, big);
  await startButton(page).focus();
  await page.keyboard.press("Enter");
  expect((await saved(page, big)).pending.prizeType).toBe("second");
  await page.clock.runFor(1000);
  await page.evaluate(() => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", repeat: true })));
  expect((await saved(page, big)).phase).toBe("spinning");
  await stopAndReveal(page, big, 1, true);
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  expect((await saved(page, big)).phase).toBe("award");
  await page.clock.runFor(1000); await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  expect((await saved(page, big)).phase).toBe("standby");
  expect((await saved(page, big)).history).toHaveLength(1);
  const person = people.find(p => p.number === "25");
  await rawState(page, third, { history: [{ prizeType: "third", participant: person }], pending: null, phase: "winner" });
  await page.goto(third.path);
  await expect(continueButton(page)).toBeVisible();
  await page.clock.runFor(1000);
  await continueButton(page).focus(); await page.keyboard.press("Enter");
  expect((await saved(page, third)).phase).toBe("spinning");
  expect((await saved(page, third)).history).toHaveLength(1);
});

test("layout fits LED, Full HD, laptop and narrow windows; expanded labels stay inside their frame", async ({ page }) => {
  await clock(page);
  await page.goto("/");
  const person = people.find(p => p.number === "13");
  await rawState(page, big, { history: [{ prizeType: "second", participant: person }], pending: null, phase: "winner" });
  await page.goto(big.path);
  await expect(page.locator(".announce-distributor")).toHaveText(person.distributor);
  await page.evaluate(() => document.fonts.ready);
  for (const viewport of [{ width: 2816, height: 1536 }, { width: 1920, height: 1080 }, { width: 1366, height: 768 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(viewport);
    await page.clock.runFor(1000);
    // A real browser resize event and React's render may follow setViewportSize by one frame.
    await expect.poll(async () => {
      const b = await page.locator(".stage").boundingBox();
      return b.x >= -1 && b.y >= -1 && b.x + b.width <= viewport.width + 1 && b.y + b.height <= viewport.height + 1;
    }).toBe(true);
    const bounds = await page.locator(".stage").boundingBox();
    expect(bounds.x).toBeGreaterThanOrEqual(-1); expect(bounds.y).toBeGreaterThanOrEqual(-1);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(viewport.width + 1);
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(viewport.height + 1);
    expect(await page.locator(".announce-distributor").evaluate(n => n.offsetWidth)).toBeLessThanOrEqual(1441);
  }
});
