# Washington Drug Coverage Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Show every Washington payer's answer for a drug in one compact board, with a searchable plan list, on desktop and phone.

**Architecture:** A pure module turns the page's existing data into one summary per payer. The page renders the summaries as native `<details>` rows (server-rendered, no JavaScript needed). Only the plan search is a client component.

**Tech Stack:** Next.js 16.4.6, React 19, Tailwind v4, Vitest, Playwright.

**Spec:** docs/superpowers/specs/2026-12-13-wa-coverage-redesign-design.md

## Global Constraints

- No prettier: match the long-line style by hand.
- Nothing is matched by name; "unknown" always has a reason; costs are never called a patient's price.
- Bump the `cachedWaCoverage` key to `wa-coverage:v4` with the data shape change.
- WCAG 2.2 AA, light and dark; existing color tokens only.
- Do not push or deploy without the user's OK.

## Review Focus

- A drug no plan lists (Remicade): restrictions show a dash, not "No", and the medical-benefit note shows. (Task 1, 2)
- Searching for a plan that exists but does not list the drug: says "Not on this plan's formulary", not "no match". (Task 1, 3)
- Insulin: the summary says "Up to $35", never a tier's general copay. (Task 1)
- A plan that charges a copay plus a percent: the range must not hide the copay. (Task 1)
- A source not loaded yet: the row says so and does not read as "not covered". (Task 1, 2)

### Task 1: Payer summaries

**Files:** Create `src/lib/coverage-summary.ts`, `tests/unit/coverage-summary.test.ts`. Modify `src/lib/wa-coverage.ts` (partDRow), `src/lib/copay-compare.ts` (unlisted plans), `src/lib/data/wa-coverage.ts`, `src/lib/data/cached.ts`, `tests/integration/wa-coverage.test.ts`.

**Interfaces (produces):**
- `CoverageRow.planCounts?: PlanCounts` with `PlanCounts = { listed: number; total: number } & Record<"priorAuth" | "stepTherapy" | "quantityLimit", { yes: number; some: number; no: number }>`, set by `partDRow`.
- `CoverageGroup.name: string` ("Medicare Part D", "Ambetter"); `WaCoverageData.copays.unlisted: UnlistedPlan[]`, `UnlistedPlan = { group: CopayGroup; insurer: string; plan: string; planId: string }`.
- `tierLabel(tier: string): string`, `costRange(rows: CopayRow[], insulin: InsulinKind): string`, `payerSummary(group: CoverageGroup, copays: WaCoverageData["copays"]): PayerSummary` with `PayerSummary = { listed: Cell; tier: string; priorAuth: Cell; stepTherapy: Cell; quantityLimit: Cell; cost: string }`, `Cell = { text: string; tone: "yes" | "no" | "some" | "unknown" | "none" }`.

- [ ] Write failing unit tests for each Review Focus line above plus Ozempic's real shape (104 of 123; $0–$47 copay or 15–25%).
- [ ] Run `npx vitest run --project unit tests/unit/coverage-summary.test.ts`; expect failures. Implement; expect PASS.
- [ ] Extend the integration test for `name`, `planCounts`, `unlisted`; run it; commit.

### Task 2: Page layout

**Files:** Create `src/components/tools/payer-board.tsx`. Modify `src/app/tools/wa-coverage/page.tsx`, `src/components/layout-bits.tsx` only if a shared piece is needed.

- [ ] Build search, match line, board (`<ul aria-label="Coverage by payer">`, one `<details>` per payer), folded NADAC and method.
- [ ] `npx tsc --noEmit` and `npx eslint src tests`; commit.

### Task 3: Find a plan

**Files:** Create `src/components/tools/plan-finder.tsx`. `searchPlans` lives in `src/lib/coverage-summary.ts`, with its tests.

**Interfaces:** `searchPlans<T extends { plan: string; insurer: string; planId: string }>(rows: T[], query: string): T[]`: every typed word must appear in the name, insurer, or plan ID, ignoring case.

- [ ] Failing test, implement, pass. Component shows 10 rows, then "Show all"; an empty result explains itself.
- [ ] Commit.

### Task 4: Verify

- [ ] Local server with the real December 12 files: Ozempic, Remicade, Lantus, atorvastatin at 1280, 768 and 375 px, light and dark; no sideways scroll; no console errors.
- [ ] Update `tests/e2e/wa-coverage.spec.ts`; run it against the local server; run all unit and integration tests, lint, types, and the local e2e suite. Commit.
