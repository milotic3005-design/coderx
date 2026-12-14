import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import biosimilars from "../../data/preferred-biosimilars.json";
import ivIron from "../../data/iv-iron-policies.json";
import data from "../../data/payer-changes.json";
import { BENCHMARK_COOKIE, benchmarkToken } from "../../src/lib/benchmark-access";

/**
 * Payer policy changes inside the Coverage and policy section of drug and HCPCS code pages. The alert data is replaced
 * twice a month, so a test that needs a matching row is skipped when the current edition no longer has one.
 */
const PASSWORD = process.env.CODERX_BENCHMARK_PASSWORD ?? "local-e2e-benchmark";
const DRUG = "/drugs/prolia-denosumab";
const CODE = "/hcpcs/J0897";
const IRON = "/drugs/monoferric-ferric-derisomaltose";
const words = (c: (typeof data.changes)[number]) => [c.drug, c.old, c.new, c.currentPatients, c.action].join(" ");
const named = data.changes.filter((c) => /\b(denosumab|prolia)\b/i.test(words(c)));

/** Sets the cookie a correct password sets; password posts are limited to 5 a minute. */
async function unlock(page: Page, baseURL: string | undefined, path: string) {
  await page.context().addCookies([{ name: BENCHMARK_COOKIE, value: benchmarkToken(PASSWORD), url: baseURL! }]);
  await page.goto(path, { waitUntil: "networkidle" });
}
const section = (page: Page) => page.getByRole("region", { name: "Coverage and policy" });
const lockForm = (page: Page) => section(page).getByRole("form", { name: "Unlock payer policy and formulary changes" });
const rows = (page: Page, subject: string) => section(page).getByRole("list", { name: `Payer changes for ${subject}` }).locator("> li");

test.describe("Payer changes on drug and code pages", () => {
  for (const path of [DRUG, CODE]) {
    test(`${path} keeps them locked without the password, and the Medicare links open`, async ({ page, request }) => {
      await page.goto(path, { waitUntil: "networkidle" });
      await expect(lockForm(page).getByLabel("Password")).toBeVisible();
      await expect(lockForm(page).locator('input[name="next"]')).toHaveValue(`${path}#coverage`);
      await expect(section(page).getByRole("heading", { name: "Medicare coverage documents" })).toBeVisible();
      await expect(section(page).getByRole("link", { name: /Self-administered drug/ })).toBeVisible();
      // Nothing from the alert reaches a locked browser, not even in the page's source or a hint of how many rows match.
      const html = await page.content();
      for (const c of named) for (const text of [c.new, c.action]) expect(html).not.toContain(text);
      expect(html).not.toContain(biosimilars.rows[0].cells.denosumab60.note);
      expect(html).not.toMatch(/changes? may affect/);
      // A made-up cookie does not open it.
      const forged = await request.get(path, { headers: { cookie: `${BENCHMARK_COOKIE}=not-the-token`, "user-agent": await page.evaluate(() => navigator.userAgent) } });
      const body = await forged.text();
      expect(body).toContain("are password protected");
      for (const c of named) expect(body).not.toContain(c.action);
    });
  }

  test("the password opens them in place, and Lock closes them", async ({ page, baseURL }) => {
    test.skip(!/localhost|127\.0\.0\.1/.test(baseURL ?? ""), "Types the password, so it runs only against the local server.");
    // Counts as its own visitor, so it does not use up the 5 password posts a minute that the site-of-care tests need.
    await page.setExtraHTTPHeaders({ "x-forwarded-for": "198.51.100.7" });
    await page.goto(DRUG, { waitUntil: "networkidle" });
    await lockForm(page).getByLabel("Password").fill("not-the-password");
    await lockForm(page).getByRole("button", { name: "Unlock" }).click();
    await expect(lockForm(page).getByRole("alert")).toHaveText("That password is not correct.");
    await expect(page).toHaveURL(/\/drugs\/prolia-denosumab\?access=denied#coverage$/);

    await lockForm(page).getByLabel("Password").fill(PASSWORD);
    await lockForm(page).getByRole("button", { name: "Unlock" }).click();
    await expect(section(page).getByText(/From the WA Infusion Coverage Alert of/)).toBeVisible();
    await expect(page).toHaveURL(/\/drugs\/prolia-denosumab#coverage$/);
    await expect(section(page).getByRole("heading", { name: "Coverage and policy" })).toBeInViewport();

    await section(page).getByRole("button", { name: "Lock" }).click();
    await expect(lockForm(page)).toBeVisible();
  });

  test("a drug page shows the rows that name it, soonest first, with what to do", async ({ page, baseURL }) => {
    test.skip(!named.length, "The current alert names no denosumab change.");
    await unlock(page, baseURL, DRUG);
    const list = rows(page, "Prolia");
    const texts = await list.allInnerTexts();
    // Every row that names the drug or its ingredient is there.
    for (const c of named) expect(texts.some((t) => t.includes(c.payer) && t.includes(c.new))).toBe(true);
    const first = list.first();
    await first.locator("summary").click();
    await expect(first.getByText("To do", { exact: true })).toBeVisible();
    await expect(first).toContainText(/Shown here because it names .*(denosumab|Prolia|J0897)/);
    await expect(section(page).getByRole("link", { name: /See all \d+ changes/ })).toHaveAttribute("href", "/tools/payer-changes?when=all");

    await section(page).getByText("Which products each payer prefers").click();
    const table = section(page).getByRole("region", { name: "Preferred biosimilars by payer" });
    await expect(table.getByRole("columnheader", { name: /Denosumab, osteoporosis/ })).toBeVisible();
    await expect(table.getByRole("columnheader", { name: /Trastuzumab/ })).toHaveCount(0);
    await expect(table.getByRole("rowheader")).toHaveCount(biosimilars.rows.length);
  });

  test("a code page shows the same rows as its drugs", async ({ page, baseURL }) => {
    test.skip(!named.length, "The current alert names no denosumab change.");
    await unlock(page, baseURL, CODE);
    const texts = await rows(page, "J0897").allInnerTexts();
    for (const c of named) expect(texts.some((t) => t.includes(c.payer) && t.includes(c.new))).toBe(true);
  });

  test("an IV iron page lists each payer's current policy once unlocked, and nothing of it before", async ({ page, baseURL }) => {
    await page.goto(IRON, { waitUntil: "networkidle" });
    await expect(lockForm(page)).toBeVisible();
    const html = await page.content();
    for (const p of ivIron.payers) expect(html).not.toContain(p.rules.monoferric.rule);
    await unlock(page, baseURL, IRON);
    const policies = section(page).getByRole("region", { name: "Current policies for Monoferric (ferric derisomaltose)" });
    await expect(policies.getByRole("listitem")).toHaveCount(ivIron.payers.length);
    await expect(policies.getByRole("listitem").filter({ hasText: "Regence (Medicare Advantage)" })).toContainText("Not on approval list");
    // A drug that is not an IV iron has no such list.
    await unlock(page, baseURL, DRUG);
    await expect(section(page).getByRole("heading", { name: /^Current policies/ })).toHaveCount(0);
  });

  test("says so when the alert names no change, without calling that proof", async ({ page, baseURL }) => {
    test.skip(
      data.changes.some((c) => /treprostinil|remodulin/i.test(words(c)) || (c.codes as string[]).includes("J3285")),
      "The current alert names treprostinil.",
    );
    await unlock(page, baseURL, "/hcpcs/J3285");
    await expect(section(page)).toContainText(/The alert names no change for J3285\. That is not proof that nothing changed: it could fully check only \d+ of its \d+ payer sources\./);
  });

  for (const scheme of ["light", "dark"] as const) {
    test(`fits a phone and has no serious accessibility problems (${scheme})`, async ({ page, baseURL }) => {
      await page.emulateMedia({ colorScheme: scheme });
      for (const [path, width] of [DRUG, IRON].flatMap((p) => [1280, 375].map((w) => [p, w] as const))) {
        await page.setViewportSize({ width, height: 900 });
        await unlock(page, baseURL, path);
        for (const s of await section(page).locator("details > summary").all()) await s.click();
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
        const results = await new AxeBuilder({ page }).include("#coverage").withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
        expect(results.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => v.id)).toEqual([]);
      }
    });
  }
});
