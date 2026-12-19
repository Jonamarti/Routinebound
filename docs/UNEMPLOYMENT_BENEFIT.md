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
