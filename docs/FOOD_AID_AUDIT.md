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

## Desktop scale candidate: normal 500 NPC plus Alex

At head chosen from the 90-day branch use the same underlying monthly economy
script, initial actor set and cash, once with payroll only and once with reserves
plus a real shared bank. Both runs use the hybrid engine and the normal 500-NPC
fixture, from day 0 to day 35, with first-pay and weekly reload checks inherited.
This isolates the whole food safety net at this scale, not reserves vs bank.
Report days 30–32 and any sampled critical hunger/zero health, and actual NPC
purchases, distribution, visits and consumption. Automatic aid-denial reasons are
not present in this tool; the reported food blocks are only for Alex. No manual
bank visit for Alex is added here. No performance guarantee, scale approval,
granular parity at 500, published settings or physical-device conclusions.

The opt-in Chromium pilot and browser-day instrumentation already merged (#167,
#168). The four-job desktop/mobile-emulated evidence is in
[50386435425](https://github.com/Jonamarti/Routinebound/actions/runs/50386435425).
500 is a candidate for desktop, not a confirmed gameplay/device cap.
