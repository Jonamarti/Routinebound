# #124: a paired player visit in the stress opening

Reproduce the 100-NPC stressed opening using the same real payroll, reserves
and bank commands as the 90-day audit. No money or food is granted by the
fixture. Alex starts at zero cash in both arms. Both scripts advance to the
same opening hour, walk to the bank with the normal travel command, then
return home. One arm requests a visit, waits in the real collection activity,
resumes after save/reload halfway through, and carries the resulting ingredients
home to store, cook and eat. The control waits the same amount of game time
without requesting a visit. NPCs use the shared bank in both arms.

Validate actual receipt, one additional visit, four rice and four vegetable
units removed from the common stock, no cash change, four prepared portions,
one actually eaten with increased satiety, and exact comparison of player and
bank checkpoints between granular and hybrid. Withdrawing ingredients alone
does not satisfy the meal assertion. The control does not receive a free meal.

This tests a single explicit player decision in a stressful opening, not an
autonomous player policy, Android, long-run prevention of zero health, or
default balance. It does not activate anything in production.
