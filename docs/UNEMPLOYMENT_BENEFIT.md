# #124 F1: fictional unemployment benefit domain contract

Knot: payroll and the food bank do not provide contributory benefits.

This pure, inactive contract explicitly files and resolves a claim, checks
confirmed historical contribution spans within a supplied lookback and
requires evidence of unemployment. A supplied future payment schedule, policy ID
and decision delay make test rules configurable. They are **not** balance
defaults and do not model a real jurisdiction. A paid installment conserves
cents between a separate supplied fund and the recipient. Repeating settlement
on the committed state cannot double-pay; a missed installment or a changed
employment spell requires an explicit reconciliation, not an automatic transfer.

The application has not been wired. Before activation, preserve claim and
employment history canonically; bind evidence and schedules to the authoritative
policy and actor; prevent duplicate claims or reuse of credited contribution
periods at the ledger level; define what happens on reemployment/missed payment
and exhaustion; and execute decisions and paired money transfers atomically
in the real minute and hybrid engines (including LOD and restore). Institutional
funding, job search, UI and real save migration remain separate. No claim,
calendar, work score, reserve or default in the current game is changed.

The prior food-aid audit ran six 90-day pairs using 100 NPC plus Alex:
[50482666337](https://github.com/Jonamarti/Routinebound/actions/runs/50482666337).
All six pairs matched economic histories in both engines, including the first
35 stress days versus the previous artifacts. In stress, 67 / 32 / 6 residents
were sampled in critical hunger with payroll only / reserves / shared bank;
11 / 11 / 1 were sampled at zero health at least once. None were sampled at
zero at day 90. One resident (Alex, whose audit assumption is no bank visit)
still reached zero in the bank stress arm. No claim is made about continuous
time in need, the effects of manual player collection, or live defaults.

## F2: canonical application and award ledger (still inactive)

A repeated application is idempotent only for the same ID, actor and minute.
A final decision on a claim is replay-stable. At most one award per employment
spell and one unfinished award per actor. In this conservative contract, a
reapplication against an unfinished award is denied until a later lifecycle
slice defines suspension, resumption and closure. An award records only the
minimum qualifying verified minutes under the supplied rule; the lab selects
the earliest unused intervals deterministically. Denials consume none. When a
later claim's lookback overlaps prior attributed intervals, those portions
cannot be reused. Actor histories are independent.

An existing ledger and its used evidence are validated on load. The caller
must commit state, account balances and the payment receipt together. No
compaction of spent evidence, automatic closure or catch-up is added. No
world stores, accepted job events, existing saves, UI, defaults or engines
are wired by this slice. To integrate, feed actual paid intervals and job
events, not schedules or a balance heuristic.

### Normal 500-NPC desktop candidate

[Matched trial at 500 NPC plus Alex](https://github.com/Jonamarti/Routinebound/actions/runs/50487581442):
with payroll only versus reserves plus bank, 318 versus 107 residents sampled
in critical hunger on day 31, 318 versus 116 at least once in 35 days,
no sampled zero-health actors in either arm. The bank arm completed 105
NPC visits; Alex did not deliberately visit. The comparison does not isolate
reserves vs aid, validate Android, or approve default balance.
