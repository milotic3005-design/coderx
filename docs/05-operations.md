# Operations runbook

## Environments

| Environment | Database | How data is loaded |
| --- | --- | --- |
| Local development | PGlite in `.data/pglite` (or `DATABASE_URL`) | `npm run ingest -- --source all` |
| Tests | PGlite `memory://` / `.data/e2e-pglite` | Real fixture excerpts via `tests/helpers/fixtures.ts` |
| Vercel production | Neon Postgres (`DATABASE_URL`) | Admin import endpoint or CLI with `DATABASE_URL`; daily cron afterwards |

## Initial load

1. Apply migrations: they run automatically in the Vercel build (`npm run vercel-build`), or locally with `npm run db:migrate`. If the database is down or over its plan quota during a build, the step prints `migrate: SKIPPED` and the build continues so the site can still deploy; migration errors of any other kind still fail the build. After a skipped build, redeploy once the database is back if that commit added a migration (`drizzle/`).
2. Import all sources (every CMS quarter from `CODERX_MIN_PERIOD`, default 2021-Q1, that the publisher still posts):
   - CLI (any machine with `DATABASE_URL`): `npm run ingest -- --source all`
   - Or the admin endpoint, one source per request (see README).
3. Check `/sources` (every release, checksum, record count) and `/api/health`.

## Scheduled refresh

`vercel.json` schedules `GET /api/cron/refresh` daily at 10:15 UTC (Vercel Hobby allows one run per day; timing is approximate). The job (`src/ingest/refresh.ts`):

| Source | Imports when |
| --- | --- |
| CMS HCPCS, payment limits, crosswalks | a quarter appears on the CMS page that is not imported, or a quarter’s posting label changed (CMS re-post) |
| FDA NDC directory + excluded | `Last-Modified` is newer than the current snapshot **and** `CODERX_FDA_REFRESH_DAYS` (default 7) have passed — or a new crosswalk was imported the same run |
| FDA Purple Book | a newer monthly file is posted — but FDA blocks Vercel's egress for this file, so the weekly launchd job below does the actual import |
| CMS Medicare Coverage Database articles | the export's `Last-Modified` date (HEAD request) is newer than the current release; CMS updates it weekly |
| CMS Medicare Coverage Database LCDs | same rule, for `current_lcd.zip` |
| CMS Part D formulary and pricing (Washington) | the CMS data catalog, read at most weekly, lists a newer quarterly archive than the current release. It runs alone: if anything else imported that run, it waits for the next one. Only the four needed files are read, by byte range. `npm run ingest -- --source cms_partd_wa` runs it by hand |
| CMS Medicaid Drug Rebate Program product data | the next quarter's `drugproducts-q{N}-{YYYY}.csv` exists (HEAD probe); the ~330 MB file is streamed and filtered |
| CMS NCCI MUE tables (practitioner, outpatient hospital, DME supplier) | a new quarter's table appears on the CMS MUE page (matched by file name), or a quarter's posting label changed |
| Washington HCA home infusion fee schedule | the manifest pins a newer effective date than the current release. When HCA posts a new schedule, add its URL and effective date to `MANIFEST` in `src/ingest/sources.ts` (no automatic discovery yet) |

Imports run sequentially with a 240-second budget; anything left is deferred to the next run. Derived tables are rebuilt once at the end and the Next.js data cache tag `coderx-data` is revalidated. Each run is logged in `import_runs`.

## Administrator-triggered import

```bash
curl -sS -X POST "https://<domain>/api/admin/import" \
  -H "Authorization: Bearer $CODERX_ADMIN_TOKEN" -H "Content-Type: application/json" \
  -d '{"source":"cms_payment_limits","force":false,"latestOnly":true}'
```

- `source`: `all` or one source key. `latestOnly: false` re-checks every retained quarter. `force: true` re-imports identical files (normally skipped by checksum).
- The endpoint returns 404 when `CODERX_ADMIN_TOKEN` is unset and 401 for a wrong token; it is rate limited to 10 requests/minute per IP.

## Failure handling and rollback

- Every import runs in one database transaction. Any download, integrity (ZIP CRC-32, truncation), parsing, validation, or load error rolls back completely; the previous release stays current.
- The failure is then recorded as a `failed` row in `source_releases` with the error message (visible on `/sources`).
- To roll back a successful but unwanted release, re-import the previous file with `force: true` (it becomes current again) or delete the release’s rows and run `npm run ingest -- --derive-only`.

## Manual review

`data/manual-relationships.json` holds manually reviewed NDC→HCPCS or drug→HCPCS relationships. Each entry requires `kind`, `hcpcsCode`, `ndc11` or `drugSlug`, `evidenceUrl`, `reviewer`, `reviewedAt`, and `notes` (≥ 10 characters); invalid entries are rejected with a warning in the import report. Approved entries appear with the “Manually reviewed” badge. The file ships empty.

## Clinical reference

Drug pages show FDA-labeled indications with common ICD-10-CM codes (section 03). The data is keyed by HCPCS code and has two tiers that the page never mixes up:

| Tier | Source file | Badge | Dose shown |
| --- | --- | --- | --- |
| **AI-drafted** | `data/clinical-drafts/batch-NN.json` (listed in `src/lib/clinical.ts`) | AI-drafted, not verified | **No.** The dose is removed in `clinicalFor`, so the page and `/api/drugs/{slug}` never carry it. |
| **Reviewed** | `data/clinical-reference.json` | Manually reviewed, with reviewer and date | Yes |

A reviewed entry replaces the draft with the same `id`. The drafts are written by an AI model from its knowledge of the FDA labels; every HCPCS code in a draft is checked against the current CMS HCPCS file before it is committed, but the labels and the official ICD-10-CM file could not be re-read when batch 1 was drafted (the CMS, FDA, and CDC hosts are blocked from the cloud session). Spot checks of the riskiest codes (the 2025 multiple sclerosis G35 codes, M31.30, M33.10, G61.81) were made against public code references.

To review (this adds doses and the reviewer's name):

1. `npm run clinical -- export` writes `clinical-review.csv`, one row per indication (entries already reviewed are left out unless `--all`). The reviewer opens it in Excel, corrects any cell, and for each row enters `APPROVE` or `REJECT`, their name and credentials, and the date. Rows left blank are not imported. Save as **CSV UTF-8**.
2. `npm run clinical -- import clinical-review.csv` adds every approved row to `data/clinical-reference.json`. Any invalid row (missing reviewer, bad date, a code that is not ICD-10-CM or HCPCS shaped, an Entry ID not in a draft) stops the whole import and nothing is written; `--dry-run` checks without writing. Commit the file; the next deploy publishes it.

With the CMS ICD-10-CM code file (`icd10cm-codes-YYYY.txt` or `icd10cm-order-YYYY.txt` from the CMS ICD-10 page), add `--icd10-file <path>` to `export`, `import`, or `check` to reject any code that is not a billable code in that release. Run `npm run clinical -- check --icd10-file <path>` after each October 1 ICD-10-CM update to catch retired codes.

To add a batch: save `data/clinical-drafts/batch-NN.json` (same shape as batch 1, with `draftedAt`), import it in `src/lib/clinical.ts`, and add it to `DRAFT_FILES`. The unit tests check that every file in the folder is registered, that every HCPCS code and ICD-10-CM code has a valid shape, and that no dose reaches a draft entry.

These are example diagnoses for the labeled indications, not a payer's covered-diagnosis list. The diagnoses Medicare contractors list as covered are official CMS data in the ICD-10 section (source 13, `cms_mcd_articles`).

## Rate limiting and firewall

`src/proxy.ts` applies per-IP fixed windows per instance (suggest 240/min, search 120/min, other reads 180/min, admin/cron 10/min). For global enforcement add a Vercel Firewall rule, e.g. rate-limit `/api/*` to 300 requests per minute per IP.

### Scripted lookups

`/calculator` and `/tools/*` URLs that carry `?code=` read the database on every cache miss. On 2026-11-08 a script walking them one code at a time, every ~5 seconds around the clock, kept the Neon database awake until it used its free monthly compute (100 CU-hours), and every data page then failed. `src/proxy.ts` now answers such a request with a 403 before it reaches the page unless it looks like a browser: it sends `Sec-Fetch-Site`, or asks for `text/html` with an `Accept-Language`. Scripts should use `/api/hcpcs/{code}`, which is rate limited. `/robots.txt` also disallows these query URLs.

The proxy logs one `proxy.script-lookup` line a minute per instance with the path and user agent (no address, no query), so the sender can be identified; find it in the Vercel runtime logs and, if it is a known bot, block it by user agent in Vercel Firewall as well. A sender that copies browser headers is not stopped by this check.

If real users are ever stopped, remove the `isScriptedLookup` branch in `src/proxy.ts`. When the database is unavailable, pages fall back to cached copies and the build continues without migrating (see step 1 of Initial load).

## Monitoring

- `/api/health`: database latency, record counts, and per source the release in effect (`latest`) and any imported release that has not started yet (`upcoming`). A quarter CMS posts early moves from `upcoming` to `latest` on its start date, Eastern time, with no import or deploy. HCPCS is the exception: its table is rebuilt from the newest file, so `latest` names that file.
- Vercel runtime logs: structured JSON errors (`scope`, `message`) without query text or IP addresses.
- `/sources`: failed releases are listed with their error.

## Secrets

Generate tokens with `openssl rand -base64 48`. Store `DATABASE_URL`, `CODERX_ADMIN_TOKEN`, and `CRON_SECRET` as **sensitive** Vercel environment variables. The Purple Book job reads `CODERX_ADMIN_TOKEN` from `.env.production.local` on the operator's Mac (below). No secret is read by client code; only `NEXT_PUBLIC_SITE_URL` is public.

`CODERX_BENCHMARK_PASSWORD` (sensitive; production and preview) is the CodeRx password. It protects `/tools/soc-check`, `/tools/payer-changes`, and the payer changes shown in the Coverage and policy section of drug and HCPCS code pages (the rest of those pages is public): they render only for a browser holding the `coderx_benchmark` cookie, which `POST /api/benchmark-access` sets (httpOnly, 30 days) after a constant-time password check, rate-limited to 5 attempts per minute per IP. The cookie is an HMAC derived from the password, so changing the variable (and redeploying) signs everyone out. With the variable unset all of them stay locked. The names say "benchmark" because the gate was built for the MultiCare price benchmark (retired below); they were kept so the password and existing sign-ins carry over. The production E2E run reads the password from `.env.production.local`.

## MultiCare price benchmark (retired 2026-12-13)

The MultiCare price benchmark (`/tools/price-benchmark`, the negotiated-rates box on code pages, the commercial hint in the site-of-care tool) and its monthly Mac job were removed. The rows it uploaded stay in the database, unused: the `hospital_drug_rates` table is still defined in `src/lib/db/schema.ts` so no migration drops it, and `RETIRED_SOURCE_KEYS` in `src/ingest/sources.ts` keeps the `hpt_multicare` releases off `/sources` and the home page.

If the job was installed on a Mac, switch it off there (the script that installed it is gone, so use launchctl directly):

```bash
launchctl bootout "gui/$(id -u)/com.coderx.price-benchmark-refresh"
```

```bash
rm -f ~/Library/LaunchAgents/com.coderx.price-benchmark-refresh.plist
```

Its private report and cache stay in `~/Documents/CodeRx Price Benchmark/` and its log in `~/Library/Logs/coderx-price-benchmark-refresh.log` until deleted by hand.

## Washington drug coverage (operator's Mac, weekly)

`/tools/wa-coverage` reads three datasets built on the operator's Mac, because Cambia's exchange formulary files are about 400 MB and the refresh peaks near 2.6 GB of memory. `scripts/refresh-wa-coverage.ts` (`npm run refresh:wa-coverage`):

1. Runs the checker in `wa-coverage-check/` (`npm ci` the first time, then `npm run refresh`), which downloads and checks the Apple Health PDL (HCA, weekly), the Washington exchange formularies of Ambetter and Regence/BridgeSpan (CMS machine-readable format), and NADAC (newest week), and stops if any file looks wrong.
2. Uploads each dataset gzip-compressed to `POST /api/admin/wa-coverage` with `CODERX_ADMIN_TOKEN` (from the environment or `.env.production.local`). The site keeps one current release per dataset (per insurer for exchange files), deletes the rows it replaces, and skips data it already has unless `--force`.

```bash
scripts/wa-coverage-launchd.sh install     # weekly: Saturdays 07:30 local time
scripts/wa-coverage-launchd.sh status
scripts/wa-coverage-launchd.sh run         # run now (add --dry-run, --force, --skip-refresh, or --only apple_health,exchange,nadac)
scripts/wa-coverage-launchd.sh uninstall
npm run refresh:wa-coverage -- --dry-run   # by hand: build and check the uploads, send nothing
```

Same token handling, Node selection, network wait, and failure notification as the Purple Book job below. Log: `~/Library/Logs/coderx-wa-coverage-refresh.log`. HCA's PDL takes effect each Saturday, so the job runs Saturday morning; a run missed while the Mac sleeps happens at the next wake.

Medicare Part D on the page comes from `cms_partd_wa`, which the daily cron already imports. The UMP (PEBB/SEBB) list is a PDF without drug codes, so the page links to it rather than reading it. Drug names are looked up in NLM's RxNav at request time (cached a week); scripts that walk `?q=` URLs are refused like `?code=` lookups.

## Payer site-of-care policies (operator's Mac, monthly)

`/tools/soc-check` (behind the CodeRx password, `CODERX_BENCHMARK_PASSWORD`) reads each payer's public site-of-care policy and drug list: UnitedHealthcare (policy 2026D0121X and its Applicable Medications code list), Premera (11.01.523, plus any version linked ahead of its effective date from Premera's monthly "policy updates" pages), Regence (dru408 and its Appendix 1), Aetna (policy page and its drug-therapy XML), Cigna (1605; its drug list is under a path Cigna's robots.txt disallows, so it is not fetched) and Anthem (CG-MED-83; no public Washington list). `scripts/refresh-soc-policies.ts` (`npm run refresh:soc-policies`) downloads only those files, one request a second, checks each list against a minimum size, and uploads to `POST /api/admin/soc-policies`. Each upload replaces the payer's current release and records what changed (drugs added or removed, criteria wording, future versions). Safety stops: redirects are not followed (a moved file is reported, to check against robots.txt before updating the URL); a list or future version below its minimum size is not uploaded; an upload that would remove more than 10% of the list in force is held (the run prints `REVIEW NEEDED … upload held`; if the removals are real, rerun with `--only <payer> --force`); and a rule whose quoted words no longer appear in the policy prints `REVIEW NEEDED`.

Drug codes and dates update on their own. The windows and quotes in `src/lib/soc/rules.ts` are written by hand from a specific version of each policy (`writtenFrom.criteriaHash`). When a payer's criteria wording changes, the refresh prints `REVIEW NEEDED`, the job notifies, and the page marks that payer "changed since this rule was written" and shows the new wording, until the rule is reviewed and its fingerprint updated.

```bash
scripts/soc-policies-launchd.sh install     # monthly: the 2nd at 07:00 local time
scripts/soc-policies-launchd.sh status
scripts/soc-policies-launchd.sh run         # run now (add --dry-run, --force, or --only uhc,premera)
scripts/soc-policies-launchd.sh uninstall
```

Log: `~/Library/Logs/coderx-soc-policies-refresh.log`.

## Payer policy and formulary changes (twice monthly, by pull request)

`/tools/payer-changes` (behind the same password as the site-of-care check) shows files in the repository, read when the site is built:

- `data/payer-changes.json`: the change rows, source conflicts and source log of the newest **WA Infusion Coverage Alert** email. The alert's director summary and revenue notes are left out.
- `data/preferred-biosimilars.json`: preferred trastuzumab, bevacizumab and denosumab products by payer, copied by hand from the "Preferred biosimilar map by payer" doc. Edit it when a payer's list changes; the alert import does not touch it.
- `data/iv-iron-policies.json`: what each payer's policy says today about each IV iron, written by hand from the payer's own document. It appears only on the pages of those drugs and their codes. Nothing updates it: when a document changes, edit the rule and its `checked` date. Payers are in name order, with a separate row where a payer's Medicare Advantage rule differs. Use "no approval needed" only when the payer's own lookup tool or drug list says so; when the drug is merely missing from a published approval list, use "not on approval list" and tell the reader to confirm. Regence, Asuris and the CHPW and Wellpoint lookup tools need a browser to read; Regence's drug list link appears only after a Washington ZIP code is set. Molina's site and Coordinated Care's Pre-Auth Check refuse automated use, so check those by hand. Set `reviewed` to true once a pharmacist has checked the wording.

The page is password protected, but anyone who can read the repository can read these files.

**On drug and code pages.** The Coverage and policy section of `/drugs/[slug]` and of drug codes on `/hcpcs/[code]` shows the rows that name that drug, behind the same password. The alert has no drug identifiers, so `src/lib/payer-changes/match.ts` matches by words: the brand, the ingredient, the HCPCS code, or a drug group (IV iron, G-CSFs, FcRn blockers, ophthalmic VEGF drugs, antibiotics, antifungals). Each row says which words matched, and a row that names only a group asks the reader to check that it covers the drug. Group members come from FDA's drug classes where those fit and are otherwise listed by hand in `GROUPS`: add a new product, or a group a later alert names, there. Rows that name no drug or group (340B rates, payment for all drugs) appear only on `/tools/payer-changes`.

**How it updates.** The alert runs on the 8th and 22nd at 04:17 Pacific and emails its report. At 10:47 Pacific on the same days, a scheduled Claude session finds the newest alert in Gmail, saves the email's plain text, runs the converter and the unit tests, and opens a pull request with the new data file. Nothing reaches the site until someone merges that pull request; Vercel builds a preview of it first. If a refresh is missed, the page shows "This list may be out of date" once the newest alert is more than 18 days old.

**The converter** (`npm run import:payer-changes -- <alert.txt>`) reads the email's plain text, unwraps Gmail's link redirects, reads HCPCS codes out of the row text, and writes `data/payer-changes.json`. It writes nothing and exits 1 when any change line cannot be read, when the alert has no changes, or when the alert is older than the file's current edition (rerun with `--force` to replace it anyway). `--dry-run` prints the summary without writing.

**Follow-up notes.** A row can carry a `review` object written by hand after a later check: `{ "date": "2026-12-11", "verdict": "Confirmed" | "Partly confirmed" | "Not confirmed", "text": "…", "source": { "label": "…", "url": "…" } }`. The converter copies each note to the same row (same payer, drug and effective date) in the next alert and lists any note whose row disappeared or was reworded, so it can be moved by hand. A row with a note that is not "Confirmed", or that the alert itself calls unconfirmed, counts under "Still to confirm".

To update by hand from an alert email:

```bash
npm run import:payer-changes -- alert.txt --dry-run   # check the summary and warnings
npm run import:payer-changes -- alert.txt
npx vitest run --project unit tests/unit/payer-changes-parse.test.ts tests/unit/payer-changes-view.test.ts tests/unit/payer-changes-match.test.ts
```

## Publisher files blocked from cloud egress (Purple Book)

FDA's bot defense blocks the Purple Book CSV for cloud networks: Vercel gets a 404, and GitHub-hosted Actions runners get a 302 to `/apology_objects/abuse-detection-apology.html` for both the downloads page and the file (checked 2026-10-15 from two Azure regions). Ordinary networks are not blocked. The Vercel cron records its failure; the import is done from an operator's Mac by `scripts/refresh-purple-book.ts` (`npm run refresh:purple-book`):

1. Reads FDA's downloads page with the cron's own parser (`parsePurpleBookDownloads` in `src/ingest/discover.ts`) and takes the newest monthly CSV on `www.accessdata.fda.gov`.
2. Skips (exit 0, no upload) when `/api/sources` already lists that period as `succeeded`.
3. Downloads the official file, refusing redirects, HTML responses, and anything over 4 MB (the upload-mode cap), and POSTs it to the admin endpoint's upload mode. Provenance keeps the official URL and the SHA-256 of the uploaded bytes.

### Weekly schedule (launchd)

```bash
scripts/purple-book-launchd.sh install     # writes ~/Library/LaunchAgents/com.coderx.purple-book-refresh.plist and loads it
scripts/purple-book-launchd.sh status      # launchd state and the last log lines
scripts/purple-book-launchd.sh run         # run now, exactly as launchd does (add --dry-run or --force)
scripts/purple-book-launchd.sh uninstall
```

- Runs Mondays at 09:00 local time; if the Mac is asleep then, launchd runs it at the next wake (a week missed while the Mac is off is caught the next Monday). FDA posts the monthly file on no fixed day, and runs after the import are no-ops.
- Targets `CODERX_BASE_URL` as set at install time (default `https://coderxnsl.vercel.app`) and waits up to 10 minutes for the network after wake.
- Reads `CODERX_ADMIN_TOKEN` at run time from `.env.production.local` in the checkout; the token is never copied into the plist or written to the log. Rotate it there and in Vercel together.
- Runs the code checked out in that folder, so keep a branch with `scripts/refresh-purple-book.ts` checked out there (main once merged) and `npm ci` done. Node comes from `CODERX_NODE` at install time (default `/usr/local/bin/node`).
- Log: `~/Library/Logs/coderx-purple-book-refresh.log`. A failed run (FDA block page, layout change, rejected upload, missing token) exits 1 and posts a macOS notification.

### Manual upload

`CODERX_ADMIN_TOKEN=… npm run refresh:purple-book -- --base-url https://coderxnsl.vercel.app` from any machine FDA does not block, or the same request by hand:

```bash
U=https://www.accessdata.fda.gov/drugsatfda_docs/PurpleBook/2026/purplebook-search-September-data-download.csv
curl -sSo pb.csv "$U"
curl -sS -X POST "https://<domain>/api/admin/import?source=fda_purple_book&period=2026-09&url=$U" \
  -H "Authorization: Bearer $CODERX_ADMIN_TOKEN" -H "Content-Type: text/csv" --data-binary @pb.csv
```

Upload mode accepts only known source keys, an official URL from that source's publisher (`www.cms.gov` / `www.accessdata.fda.gov` for federal sources, `www.hca.wa.gov` for the Washington HCA fee schedule), and files up to 4 MB. For example:

```bash
U=https://www.hca.wa.gov/assets/billers-and-providers/home-infusion-parenteral-nutrition-20260701.xlsx
curl -sS -X POST "https://<domain>/api/admin/import?source=wa_hca_home_infusion&period=2026-07-01&url=$U" \
  -H "Authorization: Bearer $CODERX_ADMIN_TOKEN" --data-binary @home-infusion-parenteral-nutrition-20260701.xlsx
```
