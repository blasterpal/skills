---
name: mission
description: Explicit /mission command only. Pursue a verified outcome across sessions with parallel workers and independent AFK judgment.
disable-model-invocation: true
---

# /mission

Keep working toward the user's outcome until you verify it or nothing authorized can advance. A finished task list alone proves nothing. Respect a pause, cancellation or change of direction immediately.

Run only on explicit invocation. For `help`, `--help` or `-h` alone, explain [HELP.md](HELP.md) and return without starting, resuming or changing anything. Accept an objective, brief or ledger path. Recover missing context from the session before asking. For `--afk`, also read [AFK.md](AFK.md). Both modes use the same loop.

## Start

1. Identify the requested result, original examples, constraints, permissions and **Done when** checks. Freeze these checks in the ledger. Preserve the user's criteria when fixing a faulty measurement. Preserve source briefs. Planning ends with the requested artifact. A build normally ends with a reviewed, tested local integration and handoff. Pushes, publication, messages, protected-branch merges, secrets and destructive actions require existing authorization.
2. Resume the recorded mission directory when available. For new work use the user's chosen home or established domain default. If neither is clear, ask once before dispatch, suggesting `~/hq/missions/` for personal work or `$HQ_WORK_HOME/missions/` for work. Create a unique `<date>-<topic>/` outside code checkouts. For legacy checkout-local state agree on an external home, move it and leave a pointer. Respect workspace rules, including no Git in synced domains.
3. Keep one authoritative `ledger.md` and a concise `result.md` there. Record absolute paths, sources, scope, checks, dependencies, environment, models and decisions. Use `- [ ] <task>` including a final outcome audit. Link canonical requirements. Store worker briefs, reports, judge findings and evidence beside the ledger. Keep code in its repository.
4. In OpenCode use the mission primary agent and [OPENCODE.md](OPENCODE.md). Create shared `.mission-state.json` with the absolute ledger path in `ledger`, `max_rounds` (default 20) and `mode: afk` when requested. Symlink it from the launch root where permitted. Check ownership first. Preserve existing session and model bindings. Let the plugin bind missing IDs. Codex and Claude Code continue within the active turn and require resumption after interruption.
5. Read the `mission:` section of the domain's `config/config.yaml` for the model and effort per role and harness. The domain is the one holding the mission home: `$HQ_WORK_HOME/missions` is work (`$HQ_WORK_HOME/config/config.yaml`), `~/hq/missions` is personal (`~/hq/config/config.yaml`). If the section lacks a role or harness, choose a capable model for it and record the choice.

## Resume

After compaction, interruption or a new day, read the checkpoint at the top of the ledger, original objective and relevant evidence. Check live workers, branches, pending approvals and actual external outcomes before repeating work. Reuse verified results unless their inputs changed. Never retry a possibly completed external action until reconciled. Preserve decisions and retry counts. Give the user a restart command with the absolute ledger path and original mode at handoff.

## Round

1. Check what remains against the original outcome. Resolve uncertainty from evidence first. Make routine choices directly. Record `Ruling: <who chose what> — <evidence> — <what would change it>`. A coordinator’s hypothesis stays provisional when forwarded. Ask only for missing authority, intent or facts you cannot recover that affect the result. Record `Needs user:`, notify the user once when possible and keep independent work moving.
2. Start all independent useful work concurrently up to available capacity. Refill slots as dependencies clear. Follow [Delegation](#delegation). Use [Matt Pocock's skills](MATT.md) when their methods help. Skip unnecessary phases.
3. Run acceptance checks yourself on the integrated result. If a failure repeats or outcomes stall, compare the request with observed effects. Challenge the brief, instructions and test. Try a simpler approach on the same cases without weakening requirements. In AFK use [JUDGE.md](JUDGE.md). Give workers the actual failure. Log attempts across restarts. After two failed retries, continue only if new evidence supports a materially different test. Otherwise park that approach and continue independent work.
4. Mark only verified work `- [x] <task> — evidence: <check and revision> → <observed result>`. Add newly exposed work needed for the objective. After each material result and before yielding, update the single checkpoint at the top of the ledger with verified state, active assignments, pending decisions, failed attempts and the next concrete action. Keep the audit open until the outcome holds. In OpenCode follow the [ledger format](OPENCODE.md#ledger-format).
5. Report verified progress and next action. In OpenCode finish or safely stop the batch before yielding for idle continuation. Else continue directly. Check active workers before declaring `BLOCKED: <obstacle and what would unblock it>` only when nothing meaningful can advance. Omit empty blocker lines.

If Mission itself caused a repeatable failure, test a simpler method against the same outcome and an unaffected case. Prefer removing conflicting instructions. Keep improvements local to the run unless the user authorized changing the skill. For permanent changes, verify the shared Git source, commit the tested change separately and record the revision for recovery.

## Delegation

Use any configured vendor permitted for the data and budget. Take the model and effort for each role from the config read at Start. An explicit model choice from the user for an assignment overrides it.

| Role | Work |
|---|---|
| `coordination` | The mission coordinator: dispatch, decisions, ledger |
| `architecture` | Architecture and hard engineering |
| `small_work` | Discrete coding and mechanical work: small, well-specified edits, test runs, log and evidence collection, scoring scripts |
| `routine_checks` | Validation and sanity checks, in a fresh session |
| `consequential_rulings` | Judge, adversarial architecture review, important judgment calls |

1. The `coordination` and `architecture` models do not do small or mechanical work. Hand it to the `small_work` tier.
2. Keep the coordinator's context small. It dispatches, decides and keeps the ledger. Reading logs, traces, large diffs and evidence files is mechanical work: `small_work` workers do it and return short results with file and line references. When the coordinator's context passes about 60%, it updates the ledger checkpoint and restarts from the ledger, instead of running into auto-compact. Record each restart in the ledger.
3. A consequential ruling gets two independent judges from different model families. See [JUDGE.md](JUDGE.md).
4. Use Fable or Astra only when the user asks for one interactively. Never pick them for a role.
5. Record the model and effort of each assignment in the ledger.

Command forms: Claude Code `--model <id> --effort <level>` (Agent tool `model: <alias>`, effort `<level>`); Codex `codex --yolo -m <id> -c model_reasoning_effort=<level>`.

In OpenCode follow [MODEL_ROUTING.md](MODEL_ROUTING.md) for dispatch. Inspect actual outputs, errors and reported models. If delegation is unavailable, say so and proceed directly where possible.

One coordinator owns the ledger and dispatch. Save each [brief](BRIEF.md) under a stable assignment ID before dispatch. Pass that ID to the worker and record the returned session ID. Reconcile missing IDs against live work before relaunching. Workers never launch Mission loops. Isolate concurrent writes, ports and databases. Parallel readers can share a pinned revision. Serialize integration through one merger. Verify each isolated candidate before advancing the integration branch to that exact commit or releasing dependents. Leave failed candidates separate.

## Exit

Audit each outcome against the original request and observed evidence, including failed attempts. Have an independent reviewer challenge consequential claims against the frozen checks. Fix gaps while authorized. Show what is drafted, tested, integrated, published or merged and what remains uncertain. Report decisions, judge findings, unresolved approvals, evidence and restart details. Notify when available.

On verified completion or a genuine block, remove only this run's owned shared state file. Keep the ledger and results. A runtime cap, idle stop or interruption leaves resumable work and never proves completion.
