# Payer policy & formulary changes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A password-protected `/tools/payer-changes` page that lists the WA Infusion Coverage Alert's changes with instant search and filters, the preferred-biosimilar map, and the alert's source log, refreshed by a twice-monthly pull request.

**Architecture:** A tested converter turns the alert email's plain text into `data/payer-changes.json`; a server page (behind the shared CodeRx password) imports that file and `data/preferred-biosimilars.json` and hands the rows to one client component that filters in the browser. A scheduled Claude task runs the converter after each alert and opens a pull request.

**Tech Stack:** Next.js 16 App Router, React 19, TypeScript, Tailwind v4, zod, Vitest, Playwright + axe.

**Spec:** `docs/superpowers/specs/2026-12-13-payer-changes-design.md`

## Global Constraints

- Route `/tools/payer-changes`; title "Payer policy & formulary changes"; `robots: { index: false, follow: false }`.
- Locked unless `benchmarkUnlocked()`; reuse `BenchmarkUnlockForm` / `BenchmarkLockButton`.
- "Today" is Pacific time (`America/Los_Angeles`), computed on the server.
- No patient information; no director summary or revenue watch on the page.
- Unconfirmed rows are visibly labeled; follow-up notes show beside the row they correct.
- axe: no serious or critical violations; usable at 375 px.

## Review Focus

1. A payer name with parentheses ("Ambetter (Exchange formulary) (Exchange)") must split into payer "Ambetter (Exchange formulary)" and plans "Exchange". → Task 1 test.
2. A link wrapped as `https://www.google.com/url?q=...%2520...` must become the payer URL with `%20`. → Task 1 test.
3. A row whose effective date is past (Dec 1 vs today Dec 13) shows "In effect · 12 days ago", not a negative count. → Task 2 test.
4. A search for an HCPCS code in lower case ("j9279") finds the row that names J9279. → Task 2 test.
5. A follow-up note on a row survives the next import when payer, drug and date match, and the converter reports notes it could not carry. → Task 1 test.

---

### Task 1: Alert converter and data file

**Files:**
- Create: `src/lib/payer-changes/types.ts`, `src/lib/payer-changes/parse-alert.ts`, `scripts/import-payer-changes.ts`, `data/payer-changes.json`, `tests/fixtures/payer-alert-2026-12-11.txt`, `tests/unit/payer-changes-parse.test.ts`
- Modify: `package.json` (script `import:payer-changes`)

**Interfaces:**
- Produces `PayerChange`, `PayerChangesFile`, `SourceRow`, `payerChangesFileSchema` (zod) in `types.ts`.
- Produces `parseAlert(text: string): { file: PayerChangesFile; warnings: string[] }` and `carryReviews(next: PayerChangesFile, prev: PayerChangesFile | null): { carried: number; dropped: string[] }` in `parse-alert.ts`.

- [ ] Test `parseAlert` on the fixture: `edition === "2026-12-11"`, 48 changes, first change `{ effective: "2026-12-01", payer: "UnitedHealthcare (Commercial)", plans: "Commercial", status: "NOT RE-CHECKED" }`, the Ambetter split above, the unwrapped Ambetter URL containing `Coordinated%20Care`, 6 flags, 34 sources with `sources[0].payer === "Washington Medicaid: HCA fee-for-service / PDL"` and `status === "PARTLY"`.
- [ ] Test `carryReviews` keeps a review when payer+drug+effective match and lists the dropped one otherwise.
- [ ] Implement; the script reads a text file, parses, carries reviews from the current `data/payer-changes.json`, validates with the schema, writes, prints a summary and warnings; exits 1 with no change rows.
- [ ] Generate `data/payer-changes.json` from the fixture; add follow-up `review` notes for the Regence denosumab (2 rows) and Regence Kanjinti rows from the Dec 11 corrections and biosimilar-map docs.
- [ ] Commit.

### Task 2: Filtering and derived fields

**Files:**
- Create: `src/lib/payer-changes/view.ts`, `tests/unit/payer-changes-view.test.ts`

**Interfaces:**
- Produces `daysBetween(from: string, to: string): number`, `whenLabel(days: number): string`, `changeTypes(c: PayerChange): ChangeType[]`, `filterChanges(rows: PayerChange[], f: Filters, today: string): PayerChange[]`, `tiles(rows, today)`, `Filters`, `ChangeType`, `parseFilters(sp: Record<string,string|string[]|undefined>): Filters`, `filtersToQuery(f: Filters): string`.

- [ ] Tests: `whenLabel(-12) === "In effect · 12 days ago"`, `whenLabel(0) === "Today"`, `whenLabel(19) === "19 days away"`; search "j9279" finds the Premera Otarmeni row; `window: "14"` keeps only rows 0–14 days ahead plus nothing past; `current: true` keeps rows whose current-patients text starts with "Yes"; types for the Ambetter removal row include `"coverage"`; Aetna precert row includes `"pa"`; `parseFilters` ignores unknown values.
- [ ] Implement; commit.

### Task 3: The page

**Files:**
- Create: `src/app/tools/payer-changes/page.tsx`, `src/components/tools/payer-changes-explorer.tsx`, `src/components/tools/preferred-biosimilars.tsx`, `data/preferred-biosimilars.json`, `tests/e2e/payer-changes.spec.ts`
- Modify: `src/lib/tools.ts`, `src/components/command-palette.tsx`, `src/components/tools-bento.tsx` (layout entry), `src/app/robots.ts` (`/tools/payer-changes?`)

- [ ] E2E: locked without password (no "Before" text); after unlock, the edition date shows, searching "Kanjinti" shows the Premera row and hides the CHPW Xolair row, the Regence denosumab row shows its follow-up note, the biosimilar table has a "Humana Medicare Advantage" row, axe has no serious/critical violations.
- [ ] Implement page + components following soc-check's lock pattern and layout-bits.
- [ ] Run typecheck, lint, unit tests, the new e2e spec; commit.

### Task 4: Docs and the refresh task

- [ ] Add the tool to README's tool list and an operations section in `docs/05-operations.md` (how the refresh works, how to import by hand).
- [ ] After the owner approves the first push: create the scheduled task (8th and 22nd, 10:47 AM Pacific) that reads the newest alert, runs the converter, opens a pull request, and messages the owner.
