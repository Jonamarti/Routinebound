# #124: paired first-month stress audit

Based on #177 at `1e7e962876b9b8f22cb99ee728952a471d3bdf50`. Three arms (monthly payroll
only, aggregate NPC ration reserves, and those same reserves plus the single
shared food bank) in granular and hybrid. Identical 100-NPC stress fixture and
35 calendar days, including the first payroll; no opening-balance or model
differences other than the two explicit activation commands. This is a
shorter follow-up to the 90-day payroll audit, not a substitute for it.

Existing cash, payroll, clock and real weekly reentry checks remain. Compare
per-day hunger and health snapshots, completion and first block, bank visits
and physical stock/supply/distribution/waste, and aggregate purchased/donated/
consumed/store balance. No manually forced collection for Alex; this captures
autonomous NPC effects, not benefit to a player who deliberately visits.
Absence of visits is a finding, not a passing efficacy criterion. Compare
granular/hybrid on the same arm before comparing efficacy across arms. Daily
samples do not establish continuous time in need or effects after health zero.

This is developer-only CI. No activation for players, generosity, prices,
new welfare rules or publication. If the short run distinguishes mechanisms,
retest normal and stressed worlds over 90 days before choosing defaults.

## Paired 90-day continuation

Keep the original short audit and activation rules intact. Run the same 100 NPC
and Alex in normal and stress cohorts, each with payroll only, reserves, and
reserves plus the shared bank. Compare both engines on each of the six arms,
checking every daily observation, all actor summaries and intervention records.
Storage size and execution time are not parity metrics. Also compare the first
35 stress days against artifacts of run 50479767530, exact prior head.

Read poverty, food conservation and sampled hardship as separate outcomes.
Do not treat reaching day 90, equal engines, or a terminal recovery as proof
that everyone was well fed throughout. The test is headless, not physical
Android QA. No defaults, production builds or product gates change.
