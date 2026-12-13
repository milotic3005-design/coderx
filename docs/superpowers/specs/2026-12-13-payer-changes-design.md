# Payer policy & formulary changes dashboard: design

Date: 2026-12-13 · Status: approved by the owner in conversation, 2026-12-13

## Intent

The owner researches upcoming payer coverage changes for infused and injected drugs in Washington. The research arrives as
the **WA Infusion Coverage Alert** email (a scheduled Claude task on the 8th and 22nd of each month), plus follow-up
checks written as Claude Docs (the Jan 1, 2027 readiness checklist, the preferred biosimilar map, the Regence
denosumab corrections). Today his team has to dig through emails and documents to answer one question:

> What is changing for this drug or this payer, by when, and what do I do?

The dashboard answers that in under a minute for prior-authorization staff, intake, pharmacists and the pharmacy
director.

## Goals

- One CodeRx tool page, `/tools/payer-changes`, listing every change from the newest alert, soonest first.
- Instant search (drug, brand, HCPCS, payer) and filters (payer, time window, change type, affects current
  patients).
- Each row shows: payer and plans, drug, before → now, effective date and days away, effect on current patients,
  what to do, how sure the row is, and links to the payer's own pages.
- Count tiles at the top: in effect now, due within 14 days, due in 15–45 days, later, affects current patients,
  not re-checked or unverified.
- The preferred-biosimilar map (trastuzumab, bevacizumab, denosumab by payer) as a second section.
- The alert's source log (which payers were and were not checked) and its source-conflict flags.
- Updates twice a month as a pull request the owner approves with one click.

## Non-goals

- No new research: the page shows what the alert and its follow-up checks found; it does not fetch payer pages.
- No director summary or revenue watch (the owner asked to leave revenue notes off the page).
- No per-patient features, no patient information.
- No links from drug and HCPCS pages into this tool (possible later).

## Anti-goals (failure even if it works)

- A row that looks more certain than the alert said. Unconfirmed, not re-checked and unverified rows must be
  visibly labeled, and the follow-up corrections must show next to the rows they correct.
- A page an outsider can read: it sits behind the CodeRx password.
- A stale page that looks current: the edition date is shown prominently, and days-away counts use today's date.

## Constraints

- The website cannot read Gmail. The alert must be handed to the site by a Claude session.
- The alert's plain-text body is the stable, parseable copy (rendered by the alert's own script in a fixed line
  format). Gmail wraps its links in `google.com/url?q=` redirects, which must be unwrapped.
- The GitHub repository is public. The page is password protected, but a data file committed to the repository can
  be read on GitHub. The owner decides before the first push.
- Follows CodeRx conventions: server components by default, the shared password (`CODERX_BENCHMARK_PASSWORD`),
  `noindex`, Tailwind design tokens, axe-clean, works at 375 px.

## Approaches considered

1. **Data file in the repository, refreshed by a scheduled Claude session that opens a pull request (chosen).**
   The session reads the newest alert email, runs a tested converter, commits the new data file and opens a pull
   request. The owner approves; Vercel deploys. Pros: every update is reviewed before it goes live (matches the owner's
   "draft first, I approve" habit); git keeps every edition; no secrets in any scheduled task. Cons: one click twice a
   month; the data file is readable on public GitHub.
2. **Database table plus an admin upload endpoint.** Fully automatic, data not in the repository. Cons: the
   scheduled session would need the admin token (a secret), and updates would skip the owner's review.
3. **The alert task writes straight to the site.** Cons: changes a working, critical routine that emails his
   employer address, and has the same secret problem.

## Design

### Data

- `data/payer-changes.json`: the current edition. Shape:
  `{ edition, alertSubject, coverage, changes[], flags[], sources[] }`. Each change:
  `{ effective, payer, plans, drug, hcpcs, old, new, currentPatients, action, status, links[{label,url}], review? }`.
  `review` is an optional follow-up note `{ date, text, source? }` from a later check (for example the Regence
  denosumab corrections).
- `data/preferred-biosimilars.json`: the hand-checked map of Dec 11, 2026 (payer rows × four drug columns, each cell
  with its text and a confirmed / not confirmed / no source status), with its sources.
- Git history is the archive of past editions.

### Converter (`npm run import:payer-changes -- <alert.txt>`)

- Parses the alert's plain text: subject line (edition date), coverage line, ACT NOW and COMING LATER change lines,
  WEBSITE MISMATCHES, SOURCE LOG. Skips the director summary and revenue watch.
- Unwraps Gmail redirect links; labels each link from its file or page name.
- Carries forward `review` notes from the current file to rows with the same payer, drug and effective date, and
  reports any it could not carry.
- Refuses to write when the file has no changes or a line does not parse, and prints what it skipped.

### Page

- Server component gated by `benchmarkUnlocked()` (same password and unlock form as the site-of-care check).
- Computes today in Pacific time on the server and passes it to one client component that filters instantly and keeps
  the filters in the address bar, so a filtered view can be shared.
- Change type is derived from the row's words (prior authorization, preferred product or step therapy, site of care,
  coverage removed, billing and payment); a row can have several. Labeled as sorted by keyword.
- Sections: 01 Changes, 02 Preferred biosimilars by payer, 03 What the alert checked (source log and flags).

### Keeping it current

A scheduled task fires on the 8th and 22nd at 10:47 AM Pacific, after the alert has run. It reads the newest
alert email, runs the converter, runs the checks, commits on a new branch, opens a pull request, and posts the owner a
short message with the link and what changed. It never merges.

## Left to the builder

Component structure, exact filter control styling, link-label wording, test names.
