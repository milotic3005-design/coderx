import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

/**
 * Washington coverage: needs the uploaded Washington files and NLM's RxNav, so it runs against deployments, or against a
 * local server that has the files loaded when E2E_WA_DATA=1.
 */
test.describe("Washington drug coverage", () => {
  test.skip(({ baseURL }) => !process.env.E2E_WA_DATA && (!baseURL || /localhost|127\.0\.0\.1/.test(baseURL)), "Needs the uploaded Washington data and RxNav; runs with npm run test:e2e:prod.");

  test("answers each payer for Enbrel in one row that opens to its plans and source", async ({ page }) => {
    await page.goto("/tools/wa-coverage?q=Enbrel", { waitUntil: "networkidle" });
    await expect(page.getByText(/Matched Enbrel in RxNorm: \d+ products/)).toBeVisible();
    const payers = page.getByRole("list", { name: "Coverage by payer" });
    await expect(payers.locator("#payer-apple_health summary")).toContainText("Yes");
    await expect(payers.locator("#payer-partd summary")).toContainText(/(All \d+|\d+ of \d+) plans/);
    const ambetter = payers.locator("#payer-exchange_ambetter");
    const plans = ambetter.getByRole("table", { name: "Exchange plans: Ambetter: coverage by plan" });
    await expect(plans).toBeHidden();
    await ambetter.locator("summary").click();
    await expect(plans.getByRole("row", { name: /^Ambetter / }).first()).toBeVisible();
    await expect(ambetter.getByRole("complementary", { name: "Data provenance" })).toContainText("Ambetter");
    await expect(payers.getByRole("link", { name: "UMP preferred drug list (PDF, HCA)" })).toHaveAttribute("href", /ump-preferred-drug-list\.pdf$/);
    await page.locator("#nadac summary").click();
    await expect(page.getByRole("table", { name: "NADAC per pricing unit by product" })).toBeVisible();
  });

  test("finds a plan by name, filters by group, and keeps old comparison links working", async ({ page }) => {
    await page.goto("/tools/wa-coverage?q=Enbrel&compare=exchange#copays", { waitUntil: "networkidle" });
    const group = page.getByRole("group", { name: "Which plans to show" });
    const plans = page.getByRole("region", { name: "Plans", exact: true });
    await expect(group.getByRole("button", { name: "Exchange plans" })).toHaveAttribute("aria-pressed", "true");
    await expect(plans.getByText("Medicare Part D plan (PDP)")).toHaveCount(0);
    await group.getByRole("button", { name: "All plans" }).click();
    await page.getByRole("searchbox", { name: "Plan name or ID" }).fill("kaiser");
    await expect(page.locator("#copays").getByRole("status")).toContainText("matching “kaiser”");
    for (const row of (await plans.getByRole("row").all()).slice(1)) await expect(row).toContainText("Kaiser");
  });

  test("says a searched plan does not list the drug, and shows a dash instead of 'No' for its limits", async ({ page }) => {
    await page.goto("/tools/wa-coverage?q=Remicade", { waitUntil: "networkidle" });
    await expect(page.locator("#payer-partd summary")).toContainText(/No \(0 of \d+ plans\).*Prior auth \(PA\): —/);
    await page.getByRole("searchbox", { name: "Plan name or ID" }).fill("kaiser");
    await expect(page.getByRole("region", { name: "Plans", exact: true }).getByText("Not on this plan's formulary").first()).toBeVisible();
  });

  test("fits a phone without sideways scrolling", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/tools/wa-coverage?q=Enbrel", { waitUntil: "networkidle" });
    await page.locator("#payer-exchange_cambia summary").click();
    await page.getByRole("button", { name: /^Show all/ }).click();
    const wide = await page.evaluate(() => [document.documentElement, ...document.querySelectorAll(".table-scroll")].filter((e) => e.scrollWidth > e.clientWidth).length);
    expect(wide).toBe(0);
  });

  for (const colorScheme of ["light", "dark"] as const) {
    test(`has no serious accessibility problem with every row open (${colorScheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme });
      for (const width of [1280, 375]) {
        await page.setViewportSize({ width, height: 900 });
        await page.goto("/tools/wa-coverage?q=Ozempic", { waitUntil: "networkidle" });
        await page.evaluate(() => document.querySelectorAll("main details").forEach((d) => ((d as HTMLDetailsElement).open = true)));
        const results = await new AxeBuilder({ page }).include("main").withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
        expect(results.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => `${width}: ${v.id} ${v.nodes[0]?.target}`)).toEqual([]);
      }
    });
  }

  test("offers RxNorm's closest names instead of guessing", async ({ page }) => {
    await page.goto("/tools/wa-coverage?q=ozempick", { waitUntil: "networkidle" });
    await expect(page.getByText("No exact match in RxNorm")).toBeVisible();
    await page.getByRole("list", { name: "RxNorm's closest names" }).getByRole("link", { name: "Ozempic", exact: true }).click();
    await expect(page).toHaveURL(/q=Ozempic$/);
    await expect(page.getByRole("heading", { name: "Coverage at a glance" })).toBeVisible();
  });
});
