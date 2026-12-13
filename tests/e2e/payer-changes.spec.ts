import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import biosimilars from "../../data/preferred-biosimilars.json";
import data from "../../data/payer-changes.json";
import { BENCHMARK_COOKIE, benchmarkToken } from "../../src/lib/benchmark-access";

/**
 * The page's data is replaced after every alert, so each test picks its example from the current
 * data/payer-changes.json rather than naming a drug that a later alert may drop.
 */
const PASSWORD = process.env.CODERX_BENCHMARK_PASSWORD ?? "local-e2e-benchmark";
const PATH = "/tools/payer-changes";
const withCode = data.changes.find((c) => c.codes.length > 0);
const withReview = data.changes.find((c) => "review" in c && c.review);

/**
 * Unlocks by setting the cookie a correct password sets, rather than posting the form: password posts are limited
 * to 5 a minute, and the benchmark and site-of-care tests need theirs. The form itself is checked in the first test.
 */
async function unlock(page: Page, baseURL: string | undefined, path = PATH) {
  await page.context().addCookies([{ name: BENCHMARK_COOKIE, value: benchmarkToken(PASSWORD), url: baseURL! }]);
  await page.goto(path, { waitUntil: "networkidle" });
}

const cards = (page: Page) => page.getByRole("article");

test.describe("Payer policy & formulary changes", () => {
  test("is locked without the password and shows no changes", async ({ page }) => {
    await page.goto(PATH, { waitUntil: "networkidle" });
    const form = page.getByRole("form", { name: "Unlock payer policy and formulary changes" });
    await expect(form).toBeVisible();
    await expect(form.getByLabel("Password")).toBeVisible();
    await expect(form.locator('input[name="next"]')).toHaveValue(PATH);
    await expect(cards(page)).toHaveCount(0);
    await expect(page.getByText(data.changes[0].action)).toHaveCount(0);
  });

  test("finds a change by a lower-case HCPCS code and keeps the search in the address", async ({ page, baseURL }) => {
    test.skip(!withCode, "No change in the current data names a HCPCS code.");
    await unlock(page, baseURL);
    await expect(page.getByText(/From the WA Infusion Coverage Alert of/)).toBeVisible();
    const code = withCode!.codes[0];
    await page.getByLabel("When").selectOption({ label: "Any date" });
    await page.getByLabel("Search drug, brand, HCPCS code or payer").fill(code.toLowerCase());
    await expect(cards(page).filter({ hasText: withCode!.drug }).first()).toBeVisible();
    for (const text of await cards(page).allInnerTexts()) expect(text).toContain(code);
    await expect(page).toHaveURL(new RegExp(`q=${code.toLowerCase()}`));

    // The same view opens from the address alone.
    await page.reload({ waitUntil: "networkidle" });
    await expect(page.getByLabel("Search drug, brand, HCPCS code or payer")).toHaveValue(code.toLowerCase());
    await expect(cards(page).filter({ hasText: withCode!.drug }).first()).toBeVisible();
  });

  test("a count tile shows exactly the changes it counts, and clear filters brings the rest back", async ({ page, baseURL }) => {
    await unlock(page, baseURL);
    const tile = page.getByRole("button", { name: /Affect current patients/ });
    const count = Number((await tile.innerText()).match(/\d+/)![0]);
    await tile.click();
    await expect(tile).toHaveAttribute("aria-pressed", "true");
    await expect(cards(page)).toHaveCount(count);
    await page.getByRole("button", { name: "Clear filters" }).first().click();
    await expect(tile).toHaveAttribute("aria-pressed", "false");
    await expect(page.getByLabel("When")).toHaveValue("45");
  });

  test("shows follow-up notes, the biosimilar table and the source log, with no serious accessibility problems", async ({ page, baseURL }) => {
    await unlock(page, baseURL, `${PATH}?when=all`);
    if (withReview) {
      const card = cards(page).filter({ hasText: withReview.drug }).filter({ hasText: withReview.payer }).first();
      await expect(card).toContainText(/Follow-up check, .*: (Confirmed|Partly confirmed|Not confirmed)/);
    }
    const table = page.getByRole("region", { name: "Preferred biosimilars by payer" });
    await expect(table.getByRole("rowheader", { name: new RegExp(biosimilars.rows[0].payer) })).toBeVisible();
    await expect(page.getByRole("region", { name: "Sources the alert checked" }).getByRole("row")).toHaveCount(data.sources.length + 1);
    const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
    expect(results.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => v.id)).toEqual([]);
  });
});
