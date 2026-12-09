# Routinebound Developer Toolkit — 0.1
Issue #25. The toolkit currently targets the hourly prototype, not the default minute engine. Open `hourly.html?debug=1` (or `?debug=1` at the game entry); use F2 or DEV on mobile. Hourly normal and debug saves use separate localStorage keys, independent of the granular save. Clone normal means clone the hourly normal save only, with explicit confirmation; no changes go back to normal. Granular debug parity remains pending. Debug code is not an anticheat boundary; exclude from future release build.
## Command examples
```
help
money.set 999000000000000
money.add 1000
skill.set coding 100
skill.set judo 100
skill.set social 100
skill.maxall
needs.set health 10
needs.restore
time.advance 7d
time.speed 20
time.pause
player.teleport gym
event.resolve reject
world.validate
snapshot.save before
snapshot.load before
debug.undo
scenario.list
scenario.load rich
```
Money uses exact cents since 0.2.7; debug balance capped at +/-1e15 euros. Skill edits retain historical memory and reset inactivity. Time advances normally and stops on events. Speed changes apply when resuming auto mode. Teleport bypasses time explicitly. Undo and named snapshots are in-session only; undo restores previous debug command state, including elapsed gameplay since that command. Debug saves persist. Cloning normal replaces the current debug state only; snapshots from earlier in the session remain available. Inspector supports existing variables only: charisma, property purchases, inventory and NPC editing must wait for their systems. 
## Browser API
`RoutineboundDebug.execute('money.set 1000000')`, `getState()`, `listCommands()`, `validate()`, `report()`, `inspector()`. Snapshots are cloned; no arbitrary property paths or eval. Commands validate before commit. Report includes game/toolkit/world versions, seed, current state, last 100 command results and validation. Export via the UI. Reports reproduce the final state; the command history alone cannot replay intervening ordinary gameplay.
## Headless
Import `runScenario(commands, startState)` from web/debug/core.mjs; deterministic from same fixture, stops on failed command, returns results and final state. Tests via npm test. Future: report import and full gameplay trace, persistent snapshots, condition breakpoints, entity inspectors, release bundle exclusion, browser E2E and richer validation.

## Laboratory modules (0.2)
`module.list`, `module.set events off`, `module.set learning off`, `profile.list`, `profile.set basic|learning|full`. Events requires learning; resolve pending event before disabling events. Learning freezes skill/memory/idle while time and costs continue; events off prevents offers. Profile saved with state; v2 migrates to full. Debug controls are not normal gameplay options.

## Action trace (0.2.3)
`trace.list` and the Trazas button show the most recent 200 ordinary action records in the browser session. Reports include the same trace; each record includes simulated hours, actor, action, target, reason, actual activity, location and actual money/needs/skills deltas. A failed command keeps the prior state and stops the auto clock; a failed multi-hour command rolls back the whole command. Trace is not persistent or a complete replay log. Debug injection/undo are separately recorded in command history.

## Money ledger (0.2.5)
Each ordinary action trace includes `moneyLedger` (ordered entries with `reason`, `target`, `delta`, `before`, `after`). Free actions and routine edits have an empty ledger; actual salary, meal, midnight housing and accepted opportunities have distinct receipts. `MONEY_OVERFLOW` rejects the whole command (including previous hours); `MONEY_CONSERVATION` indicates a failed reconciliation. Debug money.set/add remain explicit injections, not ordinary income. Superseded in 0.2.7 by exact cents and save v4; no persistent accounting journal yet.

## Exact cents (0.2.7)
`money.set 35,17`, `money.add 0.01`: both separators accepted, at most two decimal places. State uses `moneyCents` as an exact decimal string; trace delta uses `moneyCents` and ledger uses `deltaCents`, `beforeCents`, `afterCents`. UI and inspector display euros. Prior saves migrate automatically without losing cents or large balances.

## Domestic economy laboratory (#24 B)
`scenario.load domestic` creates an isolated fresh basic-profile fixture; `domestic.inspect`, `domestic.buy rice 4` (at work), `domestic.store rice 4` (at home). Use ordinary movement or `player.teleport` only as explicit debug setup. Each successful purchase/storage takes an hour; exact cash and inventory receipts are in the action trace. Other scenarios and migrated saves have `domestic:null`; commands reject when disabled. This is a laboratory, not complete player-facing food gameplay.

## Cooking and real food (#24 C)
In the domestic scenario, buy and store rice and vegetables first, then `domestic.cook rice-vegetables 4` and `domestic.eat`. Each operation takes one hour, only purchases debit the food price. Inspect prepared meals and cooked/eaten counters using `domestic.inspect`; ordinary routine eating also consumes real prepared meals in this scenario. Empty pantry does not create food. Save v6 migrates prior lab stocks. Standard menu automation is not yet available.

## Automatic provisioning laboratory (#55 D2)
After `scenario.load domestic`, use `domestic.quote 2 4.40` for a read-only estimate of the commands, purchase cost in cents and elapsed hours; `domestic.provision 2 4.40` executes the plan using actual game commands. Target is total ready portions (1–4), budget is euros per invocation. Both report explicit statuses; a partial result is possible, a blocked or already-ready request consumes no time or funds and adds no undo entry. Executed transactions are traced and can be undone as one debug operation. A pending event interrupts the batch; committed steps remain. This is a lab command, not weekly menu automation or normal gameplay activation.
