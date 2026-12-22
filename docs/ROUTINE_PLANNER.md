# Routine planning extraction (#26)
The pure planner in web/domain/routines.mjs owns the fixed weekly calendar, routine validation, planned slot lookup, look-ahead destination and selection of one executable outcome. It asks the accounting boundary whether costs are affordable, without knowing how money is represented; it never charges a wallet or modifies a state. Engine keeps movement/tick execution and existing causal messages. Existing application command and debug routes continue to use engine. No change to balance, time granularity, saved schema or scheduling priorities.

Decisions explicitly distinguish pending-event block, explicit travel, urgent care, unaffordable fallback, required-place transfer and scheduled activity. Preserve explicit travel bypassing care, at most 24 hours of look-ahead, travel replacing the current slot, and rest when a meal cannot be afforded. Do not retry or consume a second action in the same simulated hour.

This is extraction, not the named routine library (#37), granular clock (#32), multimodal navigation or autonomous NPC planning. Those changes require separate acceptance. The planner uses an injected affordability query so the exact-cents migration can proceed independently. This increment retains whole euros and save v3; the exact-cents branch had no commits beyond main when reviewed, so the migration follows this extraction. Gate includes the routines suite and requires at least 63 tests.

As of 0.2.7, the same planner receives an affordability query over canonical string cents (`costCents`), preserving decision ordering and the 21,600-cell parity matrix. Save v4 migration and gate are documented in ENGINEERING.md.

## Minute agenda: named copies (#37, partial)

In the minute view, open **Rutina → Plantillas de rutina** to name and save a
copy of the active week, then list saved copies after reload. Capture only
stores the explicit weekly blocks, name, version and generated ID. It does
not save gameplay, copy NPC data, advance time or load a template.

Each v1 copy uses its own local-storage key in the minute-mode namespace.
Other save namespaces are untouched. A failed write does not replace an
existing copy; unreadable entries remain untouched. This slice does not yet introduce legacy debug integration or scheduled
application at the next week boundary, and therefore does not complete #37.

A saved template can also be duplicated from its row. The duplication
creates an independent ID and keeps the selected source unchanged. If
the selected entry has changed or is no longer readable, refresh the
list and choose again; this check does not make browser storage a
cross-tab transaction. Neither the active game nor an unfinished name
in the capture form is changed by duplication.

Use **Renombrar** on a saved row to edit its name explicitly, or **Cancelar**
to leave it untouched. The same template ID and all 168 weekly blocks are
preserved; the capture form and active game are independent. If the entry
changed or disappeared, the library refreshes without overwriting it. Invalid
names and failed writes keep the editor open for correction. The stale-entry
check remains non-atomic across tabs.

Use **Eliminar** on a saved row and then **Eliminar definitivamente** to
remove exactly that saved copy, or **Cancelar** to keep it. The confirmation
initially focuses the cancel button; after removal, focus returns to the
status message. A changed, missing or unreadable selection is not removed:
the list is refreshed. Other templates, unknown storage versions, active
game and capture draft remain independent. Storage operations are not
atomic across tabs; a concurrent write between validation and deletion is
outside this contract. No undo or bulk deletion is introduced.

Use **Editar semana** to select a day and hour and change the activity in a
detached draft of all 168 blocks. The editor uses the same minute activity
catalogue and Spanish labels as the active routine editor. Moving between
days/hours preserves the draft; the displayed count compares it with the
selected template. **Guardar semana** validates and replaces only its week,
preserving ID/name; **Cancelar** discards every unsaved change. Other library
actions are blocked while an editor or deletion confirmation is open so they
cannot silently discard a draft. An unchanged valid week performs no write.
A stale source is rejected and refreshed; a storage failure keeps the draft
available. No active-game read, time advance, application or new save format
is introduced; cross-tab validation and write are still non-atomic.

## Portable minute templates (#37, partial)

Use **Exportar JSON** on a saved row to prepare a read-only JSON field
and a local download. The v1 envelope contains exactly format
("routinebound-minute-template"), version (1), name and week (7 x 24
known activity IDs). It excludes the local ID, game, NPCs and all other
storage. Export verifies that the selected saved snapshot is still current.

Under **Importar / exportar JSON**, paste the document or read a selected
local file into the field. Reading does not import it. **Importar como copia**
validates the full v1 envelope (maximum 8192 UTF-16 code units; file read
also bounded) and creates a fresh local ID. Repeated imports create copies;
an ID collision, malformed/oversize JSON, unknown activities, unsupported
version, unexpected fields or storage failure cannot overwrite existing
data. Unknown versions are rejected, not silently migrated. Failed import
keeps the input available. A late file read cannot replace newer edits.
No network, bulk transfer, game mutation or automatic routine application.

## Apply immediately (#37, partial)

Use **Aplicar ahora** on a saved row to preview the number of changed recurring
blocks and those involving work, study or sleep. Confirmation is explicit;
identical weeks need no write. The preview and commit both use the same
canonical `routine.applyWeek` command, which validates a dense week and
requires the expected minute, served slot and entire old week to still match.
It changes only Alex's recurring calendar. Elapsed time, cash, inventory,
needs, NPCs, relationships, histories and the saved template are unchanged.
Earlier slots take effect on their next occurrence, not retroactively.

A running or paused advance, an active activity/travel, an unresolved event
or invitation, a previously served current slot that would change, or a stale
preview prevents application. There are no independent future appointments
in this slice; an active encounter is protected as an activity. The preview
counts changes to scheduled obligations, not a guarantee of future feasibility.

Confirmation rereads the selected template; a stale selection is rejected.
The minute UI commits the canonical candidate to storage before publishing it
in memory; a failed write preserves the prior active week and permits retry.
Other storage keys and the capture draft remain untouched. This is not a
cross-tab atomic transaction. No scheduled next-week change, legacy debug
binding, hybrid-pilot support or save-schema migration is added here.

## Schedule next Monday: canonical contract (#37, partial)

The canonical `routine.scheduleWeek` command accepts a named detached
week and the same expected minute/served slot/current week as immediate
application. It creates exactly one optional versioned `routineSchedule`
record in the existing granular save, with a strict next Monday 00:00
computed from the Tuesday epoch. Existing saves without this record are
unchanged. Scheduling during an activity is allowed; it does not cancel
or change it. Pending decisions block creating a schedule. Explicit
`routine.cancelScheduledWeek` checks the whole expected schedule
identity and week before removing it, including if a decision is pending.
Manual routine edits, immediate application, and second schedules are
rejected until the existing schedule is applied or explicitly cancelled.

The old calendar runs to the boundary, with real world receipts and NPC
time; the new calendar becomes active before the next newly planned
activity when no active activity, unresolved event or invitation, or
conflicting served slot prevents it. Work, travel, visits and conversations
already under way complete under their existing contracts. A due schedule
can persist beyond Monday if blocked, and applies at the first safe
boundary; it never replays a served slot. No new calendar is inferred from
later changes to or deletion of a template. A failed command rejects all
its prefixes, including the scheduled transition; a normal decision pause
commits only the actual prefix. No pending record enters NPC actor drafts.

The NPC-only indexed shadow rejects worlds with a pending player schedule;
the owned hybrid player transaction supports it as described below. The
legacy hourly mode supports scheduling as described below. There are no independent
future appointment contracts or multi-week schedules here. The optional
record is compatible with older saves in the new reader, not a guarantee
that an older game executable will respect a newly scheduled save.

## Schedule next Monday: minute UI (#37, partial)

Use **Programar próximo lunes** in a saved template row to preview its
simulated date, changed blocks and changed work/study/sleep blocks.
Confirmation saves the canonical pending snapshot before publishing it
in memory. A failed write leaves the prior state unchanged and permits
retry. The template is reread immediately before confirmation. A changed
template, active week, simulated minute or newer external save is rejected.

The **Programación pendiente** area is derived from the loaded game, not
another local-storage key. It reports the scheduled name and date, a due
but blocked state, and an in-session application or cancellation notice.
Cancellation requires explicit confirmation, is durable, and preserves
the currently active week. It can also be requested while a jump is
paused; the target and recoverable jump association are preserved.
The active-week editor explains and blocks edits while a schedule exists.
Saved copies remain editable, since the schedule owns its own snapshot.
After automatic activation the selected slot in the active editor is
resynchronized. The sleep-until-wake shortcut considers the queued
calendar at the weekly boundary. Reset clears the game's pending schedule
and its transient notice, not the separate library.

Scheduling and cancellation are not cross-tab atomic. Automatic time
advances retain the established in-memory/failed-save behavior and the
existing retry control. Browser and mobile physical validation, hourly
debug parity, integration with main and hybrid support remain outstanding.

## Owned hybrid routine application (#37 / #152)

The owned hybrid player API now accepts `routine.applyWeek`,
`routine.scheduleWeek` and `routine.cancelScheduledWeek` through the same
canonical zero-time authorization transaction as other player commands.
It retains a pending schedule in the player projection and canonical save.
The indexed NPC-only shadow still rejects it, because that adapter does
not own the player's clock.

The canonical and hybrid owners share the safe activation and prefix
selection rules. Hybrid advances still dispatch every NPC through its
own detailed or compact representation. A scheduled advance uses the
existing private window fork even for a request inside one social slice.
It completes any protected activity, preserves absolute social-boundary
ordering, and publishes the calendar only after the actual committed
prefix and invitation decision. The actor kernel never receives the
pending world-policy record. A precommit fault discards all prefixes.
No canonical fallback or owner retirement is performed for these commands.

The pilot session API accepts the same three commands; it retains its
existing explicit checkpoint save behavior and isolated storage key.
The pilot screen now reuses the routine-library controls described below.
Detailed-epoch parity tests compare canonical facts exactly. Compact
tests check preservation of representation ownership and exact time,
money and player state, not numerical equivalence of approximated learning.
Full CI, specialized hybrid audits and real-browser acceptance remain
necessary before enabling or publishing anything.

### Boundary regression matrix

The owned-hybrid schedule suite also covers walking across Monday (partial
route, detached checkpoint, exact distance, precommit rollback and manual
advance stopping at arrival), an exclusive conversation ending at the
weekly boundary, an invitation that pauses the switch (accept, decline,
or cancel the schedule without answering), and a defensive overdue
checkpoint with a served meal in the current hour. The latter is a
deliberately constructed valid save, not a claimed ordinary player path.
Exclusive encounters cannot overrun the hourly availability window;
the test settles exactly at Monday rather than changing consent rules.
These tests use the canonical engine as the detailed-epoch oracle.

The overdue served-slot regression exposed a report-code mismatch despite
equal committed world facts. Internally manual prefixes can return
`ACTIVITY_COMPLETE`; a public automatic `routine.advance` now normalizes
that normal completion to `OK` in both engines, without changing manual
advance, interruption codes, the completed flag or any state/receipt.
A focused test compares both public request types and the observed API at
the exact end of a protected paid activity.

## Hybrid pilot library (#37, partial)

The experimental screen uses the existing template renderer and schema,
with a separate `routinebound-hybrid-pilot-templates-v1:` namespace.
It neither reads ordinary template values nor writes ordinary save keys.
Transfer a portable template between modes explicitly through JSON; local
IDs are not shared. Capturing, editing or deleting a copy affects only
that copy, not the experimental game or its queued snapshot.

The pilot keeps its explicit checkpoint policy. Confirmation applies or
queues a calendar in the owned world in memory and marks the session
dirty; **Guardar prueba** is required to persist it. The status text does
not claim a successful save on confirmation. Save failure retains the
last checkpoint and the new in-memory world; normal retry and stale-save
rules are unchanged. No writes on preview or automatic advance.

An explicit preview authorizes only the three routine commands using a
detached canonical snapshot. It does not advance, switch owners, or expose
NPC facts to the UI. The session revision invalidates previews after any
successful command or world replacement, even at the same minute.
Confirmation reauthorizes through the owned transaction. Running jumps
block confirmation; cancellation of a pending schedule is separate from
answering an invitation. The status panel is derived from the observation,
including an overdue state and in-session activation notice.

This change does not enable the pilot by default, alter the normal mode's
auto-save semantics, or provide a shared live template namespace. Real
browser/mobile acceptance, hourly debug support and specialized hybrid
audits remain pending.

## Hourly and developer toolkit: immediate application (#37, partial)

The hourly page and its developer mode reuse the template renderer with
different storage namespaces: `routinebound-hourly-templates-v1:` and
`routinebound-hourly-debug-templates-v1:`. Transfer explicit JSON copies
between modes. Capture, rename, delete, duplicate and edit never write
the active game; the application command checks the hourly catalog and
rejects unknown minute-only activities rather than silently translating them.

Both UI and debug use the same hourly `routine.applyWeek` command, which
shares dense-week validation, detached copying and expected-week comparison
with the minute engine. The hourly clock has atomic one-hour actions and
no unfinished minute activity. Application preserves all other facts,
emits a zero-time trace with no receipts, and refuses pending events.
UI confirmation also checks a session revision and expected hour. It writes
the new save before publishing the replacement, rejects stale/unreadable
save origins and keeps memory and checkpoint unchanged on write failure.
The regular hourly advance/save paths retain their existing semantics;
there is no cross-tab atomic transaction.

The developer console exposes `routine.list` (ID and name only) and
`routine.applyWeek <id>`. The explicit command selects a current snapshot
from the isolated debug library; it uses the same durable application
boundary, normal debug trace and undo mechanism. Failed applications do
not create undo entries. Developer undo retains the existing debug
commit behavior. The developer launcher mounts in the hourly HUD when
there is no header element.

The next section extends the hourly world with a versioned optional
schedule; older template formats have not been migrated.
Real-browser and mobile acceptance, full integrated CI, metadata
(description/goals), and specialized hybrid audits remain outstanding.

## Hourly and developer toolkit: next Monday (#37, partial)

The hourly and minute engines share the saved schedule validator, exact
cancellation identity, strict next-Monday arithmetic and detached calendar
activation. Hourly state uses the existing integer hour as its sole clock;
the optional `routineSchedule` record uses minute timestamps aligned to
hours. It is absent from old saves. An unresolved event may retain a due
schedule; a due, unblocked hourly save is rejected as inconsistent because
the hourly settlement path already applies it. Older executables are not
guaranteed to respect the added record.

Both automatic and explicit hourly actions (including travel and domestic
commands) finish their ordinary costs and needs before the calendar changes.
If the last hour produces an event, the change waits until the event is
resolved. The first future hour then uses the new week. No second clock,
replay of completed hours, or economic settlement is added. A trace records
the actual activation name, due minute and applied minute alongside the
ordinary action or event resolution. Scheduling/cancellation themselves
emit a zero-time trace. Until the pending snapshot is applied or cancelled,
active calendar edits and other applications are refused; saved copies are
still independent.

The hourly UI previews the date and changes, reports a pending decision
and supports explicit cancellation with the same durable save boundary as
immediate application. The developer console additionally exposes
`routine.scheduleWeek <id>`, `routine.inspectSchedule` and
`routine.cancelScheduledWeek`; it uses the same normal commands and
isolated debug save. Automatic advance retains existing hourly save
behavior, including reporting write failure rather than rolling back time.

No independent future appointments, multiseason schedules, cross-tab
atomicity, template metadata migration or browser E2E is introduced here.

## Template format 2: descriptions, goals and explicit migration (#37)

New captures, duplicates and imports use template version 2:
`{version:2,id,name,week,description,goals}`. The description is optional
text of at most 500 UTF-16 code units; goals are an optional ordered list
of at most six nonempty single-line texts of up to 120 code units each.
These are advisory notes, not simulation objectives, rewards or commands.
The library validates dense weeks against each receiving mode's catalog.
Future transport/automation/interruption preferences are deliberately
not introduced until their domain contracts exist.

Version 1 remains readable in all four existing storage namespaces. The
storage-key prefix is intentionally unchanged: it identifies the library,
not the record schema. Loading/listing, applying, exporting, renaming or
editing the week of a legacy record does not implicitly migrate it.
Choose **Editar detalles**, then **Guardar detalles** to explicitly
upgrade that one record in place, even with empty details. Its local ID,
name and week are preserved. Cancel, stale source, malformed data or
quota failure cannot replace the original; other keys are untouched.
Unsupported versions remain unreadable and preserved.

Portable exports retain their record version and omit local ID. Both v1
and v2 imports create fresh v2 IDs; legacy metadata defaults to empty.
Duplication always creates a detached v2 copy and preserves any details.
No metadata enters the active or scheduled world; existing confirmation
and clock rules are unchanged. Metadata editing checks the same selected
snapshot as other mutations, with the established non-atomic cross-tab
limitation. The JSON character limit is 16384, allowing the additional
bounded fields and JSON escaping. Old executables cannot read v2 entries;
they do not automatically downgrade or delete them.
