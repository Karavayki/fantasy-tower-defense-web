/**
 * The visit counter (src/visits.ts), checked without counting anything: every request to GoatCounter is caught here
 * and never leaves the test. The page is opened under its public address, answered by the local build unless
 * BASE_URL points at the live site.
 */
import { expect, type Page, test } from "@playwright/test";

const SLUG = "fantasy-tower-defense-web";
const PUBLIC = `https://karavayki.github.io/${SLUG}/`;
const live = !!process.env.BASE_URL;

async function open(page: Page, o: { person: boolean; optedOut?: boolean; blocked?: boolean }) {
  const counts: URLSearchParams[] = [];
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.route("https://karavayki.goatcounter.com/**", (route) => {
    counts.push(new URL(route.request().url()).searchParams);
    return o.blocked ? route.abort() : route.fulfill({ status: 200, contentType: "image/gif", body: "" });
  });
  if (!live)
    await page.route(`${PUBLIC}**`, async (route) => {
      const response = await route.fetch({ url: route.request().url().replace(PUBLIC, "http://localhost:4173/") });
      await route.fulfill({ response });
    });
  if (o.person) await page.addInitScript(() => Object.defineProperty(Navigator.prototype, "webdriver", { get: () => false }));
  if (o.optedOut) await page.addInitScript(() => localStorage.setItem("skipgc", "t"));
  await page.goto(`${PUBLIC}?ref=friends&note=private-words#private-hash`);
  await page.waitForFunction(() => document.body.classList.contains("ready"), null, { timeout: 120_000 });
  await page.evaluate(() => {
    const hooks = (window as unknown as { __td: { game: { state: string; startNextWave(): void } } }).__td;
    hooks.game.startNextWave();
  });
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { __td: { game: { state: string } } }).__td.game.state), { timeout: 60_000 })
    .toBe("playing");
  await page.waitForTimeout(1500);
  expect(errors, "no errors in the page").toEqual([]);
  return counts;
}

test("a person's visit and start of play are counted, with nothing private", async ({ page }) => {
  const counts = await open(page, { person: true });
  await expect.poll(() => counts.map((c) => c.get("p"))).toEqual([`/${SLUG}/`, `${SLUG}/start`]);
  expect(counts[0].get("q")).toBe("?ref=friends");
  expect(counts[0].get("r")).toBe("direct-visit");
  for (const c of counts) expect(c.toString()).not.toContain("private");
});

test("automated browsers and opted-out browsers are not counted", async ({ page, context }) => {
  expect(await open(page, { person: false })).toEqual([]);
  expect(await open(await context.newPage(), { person: true, optedOut: true })).toEqual([]);
});

test("the game plays the same when the counter is blocked", async ({ page }) => {
  expect((await open(page, { person: true, blocked: true })).length).toBeGreaterThan(0);
});
