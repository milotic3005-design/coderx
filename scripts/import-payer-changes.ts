/**
 * Converts one WA Infusion Coverage Alert (the plain-text body of the email) into data/payer-changes.json, which
 * /tools/payer-changes shows. Run by the twice-monthly refresh task, or by hand:
 *
 *   npm run import:payer-changes -- <alert.txt> [--dry-run] [--force]
 *
 * Follow-up notes on rows of the current file are carried to the same rows (same payer, drug and date). Writes
 * nothing, and exits 1, when a line could not be read, the alert has no changes, or the alert is older than the
 * current file (--force overrides the last).
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { carryReviews, parseAlert } from "@/lib/payer-changes/parse-alert";
import { payerChangesFileSchema, type PayerChangesFile } from "@/lib/payer-changes/types";

const OUT = resolve(process.cwd(), "data/payer-changes.json");
const log = (m: string) => console.log(`payer-changes: ${m}`);
const fail = (m: string): never => {
  console.error(`payer-changes: failed — ${m}`);
  process.exit(1);
};

const input = process.argv.slice(2).find((a) => !a.startsWith("--"));
const dryRun = process.argv.includes("--dry-run");
const force = process.argv.includes("--force");
if (!input) fail("give the alert's text file: npm run import:payer-changes -- <alert.txt>");

let parsed: ReturnType<typeof parseAlert>;
try {
  parsed = parseAlert(readFileSync(input!, "utf8"));
} catch (e) {
  fail((e as Error).message);
}
const { file, warnings } = parsed!;
for (const w of warnings) log(`WARNING ${w}`);
if (warnings.length) fail(`${warnings.length} line(s) could not be read; fix the text or the converter, then run again. Nothing was written.`);
if (!file.changes.length) fail("the alert lists no changes; nothing was written.");

let previous: PayerChangesFile | null = null;
if (existsSync(OUT)) {
  const prior = payerChangesFileSchema.safeParse(JSON.parse(readFileSync(OUT, "utf8")));
  if (prior.success) previous = prior.data;
  else log(`WARNING the current ${OUT} does not match the expected shape; its follow-up notes cannot be carried.`);
}
if (previous && file.edition < previous.edition && !force) fail(`this alert (${file.edition}) is older than the current edition (${previous.edition}). Use --force to replace it anyway.`);

const { carried, dropped } = carryReviews(file, previous);
const checked = payerChangesFileSchema.safeParse(file);
if (!checked.success) fail(`the converted data does not match the expected shape: ${checked.error.message}`);

const count = (s: string) => file.changes.filter((c) => c.status === s).length;
log(`edition ${file.edition}${previous ? ` (replacing ${previous.edition})` : ""}: ${file.changes.length} changes — ${count("NEW")} new, ${count("REPEAT")} re-checked, ${count("NOT RE-CHECKED")} not re-checked, ${count("UNVERIFIED")} unverified.`);
log(`${file.flags.length} source conflict(s); source log covers ${file.sources.length} payers (${file.coverage}).`);
log(`follow-up notes carried: ${carried}.`);
for (const d of dropped) log(`NOTE NOT CARRIED (its row is gone or reworded): ${d}`);

if (dryRun) log("dry run: nothing written.");
else {
  writeFileSync(OUT, `${JSON.stringify(checked.data, null, 2)}\n`);
  log(`wrote ${OUT}`);
}
