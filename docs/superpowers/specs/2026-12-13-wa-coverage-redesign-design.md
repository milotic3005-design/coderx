# Washington drug coverage page: easier layout (drug first)

Approved by the user on 2026-12-13 ("drug first") from a sketch with live Ozempic numbers.

## Why

A pharmacist wants to answer "is it covered, and what's the catch?" in a few seconds. Today the drug-matching details come first (on a phone, coverage starts below the first screen), each payer has its own nine-column table and source box so payers cannot be compared, PA/step/quantity sit off-screen on a phone, the 152-row copay table has no search, and some words are unclear ("Unknown" where the file says 104 of 123 plans; "PREFERREDBRAND").

## What they see

1. Drug search on top; the RxNorm match shrinks to one line that opens to the product list.
2. **Coverage at a glance**: one row per payer with on formulary, tier, PA, step therapy, quantity limit, stated cost, and the source's date. A row opens to its notes, individual plans, and source.
3. **Find a plan**: a box that filters the stated-cost list as you type, with the All / Part D / Exchange filter. Plans that do not list the drug are found too, and say so.
4. NADAC and "How to read this" are folded at the bottom.
5. On a phone each payer, plan, and price row is a small card. Nothing scrolls sideways.

## Rules that do not change

- Data sources, matching by code only, and every coverage rule stay the same. No new requests, nothing stored or sent about a patient.
- "Unknown" always has a reason. Counts ("104 of 123 plans") replace "Unknown" only where the file gives them.
- A cost is what the plan's file states, not a quote; coinsurance stays a percent.
- Source dates stay visible without opening anything.

## Not doing

A plan-first picker, new data, a change to the weekly refresh, or a change to other tools.

## Approaches

- **Drug first, one row per payer (picked).** Works for one patient and for comparing payers.
- **Plan first, with a plan picker.** Faster for one patient, an extra step when comparing.
- **Keep the sections, reorder them.** Cheapest, but payers still cannot be compared side by side.

## Left to the builder

Component split, exact wording, colors from the existing tokens, how many plans show before "Show all".
