---
name: mission
description: Explicit /mission command only. Keep several agents working toward one verified outcome across sessions, from a shared ledger that records progress, questions, blockers and every AFK decision.
disable-model-invocation: true
---

# /mission

Coordinate agents toward the user's outcome, round after round and session after session, until the **Done when** checks pass or nothing authorized can advance. A finished task list alone proves nothing. Respect a pause, cancellation or change of direction immediately.

Accept an objective, brief or ledger path, and recover missing context from the session before asking. For `help`, `--help` or `-h` alone, explain [HELP.md](HELP.md) and change nothing. `--afk` adds the [AFK rules](#afk); everything else is the same in both modes.

## Ledger

One `ledger.md` per mission holds everything an agent needs to resume. Keep it in a unique `<date>-<topic>/` directory outside code checkouts: the user's chosen home, else `~/hq/missions/` for personal work or `$HQ_WORK_HOME/missions/` for work. Ask once before dispatch if the domain is unclear. Run no Git in synced domains. Store briefs, worker reports, judge findings and evidence beside the ledger; code stays in its repository.

The ledger holds, in this order:

1. **Checkpoint**: one block at the top, rewritten after each material result and before yielding. It names verified state, active assignments, open questions, failed attempts and the next concrete action. When evidence advances without finishing a task, add `Progress: <new evidence pointer>`.
2. **Objective**: the user's request, examples, constraints and granted authority. Link source briefs; never overwrite them.
3. **Done when**: the acceptance checks, frozen at start. Fix a faulty check only in a way that keeps the user's criteria.
4. **Tasks**: `- [ ] <task>`, ticked only when verified as `- [x] <task> — evidence: <check and revision> → <observed result>`. The last task is `- [ ] Final outcome audit`, ticked as `- [x] Final outcome audit — evidence: <check> → verified`.
5. **Assignments**: for each, its assignment ID, task, role, model and effort, brief path, worker session ID and status.
6. **Decisions**: every decision made without the user, as `Ruling: <who or what decided> — <decision> — <evidence> — <what would change it>`. Name the agent, model or judge pair that decided. A ruling stays provisional until the user confirms it.
7. **Questions and blockers**: `Needs user: <question and what the answer changes>` for each open question, and `BLOCKED: <obstacle and what would unblock it>` only when nothing meaningful can advance. Omit empty lines. When one is resolved, rewrite it as `Resolved: <question or blocker> — <answer> — <who answered>`, so the history stays and the plugin no longer reads it as open.

The OpenCode plugin parses these lines exactly as written, at the start of a line and outside code fences. It counts the mission done only when every task line is ticked with evidence and the final audit line matches.

## Start

1. Resume the recorded mission directory, or create one and write the ledger. Record the domain in the Objective so a restart reads the same config.
2. Read the `mission:` section of the domain's `config/config.yaml` for each role's model and effort per harness: `$HQ_WORK_HOME/config/config.yaml` for missions under `$HQ_WORK_HOME/missions`, `~/hq/config/config.yaml` for `~/hq/missions`. If a role or harness is missing, choose a capable model and record the choice.
3. In OpenCode, create the mission state file as [OPENCODE.md](OPENCODE.md#mission-state) describes. Claude Code and Codex continue within the active turn and need a restart command after an interruption.

A planning mission ends at the requested artifact. A build ends at a reviewed, tested local integration and a handoff. Pushes, publication, messages, protected-branch merges, secrets and destructive actions need authorization the user already gave.

## Round

1. Compare what remains with the Done when checks. Settle uncertainty from evidence and record each decision as a Ruling.
2. Before substantial implementation, have one fresh `routine_checks` session challenge the choice against the strongest alternative, and record the result as a Ruling. Reuse it while the choice and its basis hold.
3. Dispatch all independent ready work concurrently up to capacity, as [Agents](#agents) describes. Refill slots as dependencies clear.
4. Run the acceptance checks yourself on the integrated result. Tick only verified tasks. Add newly exposed work the objective needs.
5. When a failure repeats, give the worker the actual failure, challenge the brief, instruction or test, and try a simpler approach on the same cases without weakening the requirements. Log each attempt. After two failed retries, park that approach unless new evidence supports a materially different one, and continue other work.
6. Update the checkpoint and report verified progress and the next action. In OpenCode, finish the batch before yielding; elsewhere, continue directly.

Ask the user only for missing authority, intent or facts that you cannot recover and that affect the result. Record `Needs user:`, notify once when possible and keep independent work moving. Without `--afk`, bring consequential decisions to the user too.

## AFK

With `--afk` the user is away. Keep going without them:

1. Decide routine questions yourself from evidence, and record each automatic answer as a Ruling naming who decided.
2. Send consequential decisions to two [judges](#judges): material changes to architecture, behavior, acceptance checks, dependencies or shared plans, and any decision behind a stalled outcome.
3. Stop and ask only for missing authority, intent or facts. Keep all other work moving.
4. Take only actions the user already authorized. A ruling or judge agreement never adds authority or spending. At handoff, mark provisional designs as drafts.

## Agents

One coordinator owns the ledger, dispatch and integration. Workers do only their assignment; they never edit the ledger or start another Mission.

| Role | Work |
|---|---|
| `coordination` | The mission coordinator: dispatch, decisions, ledger |
| `architecture` | Architecture and hard engineering |
| `small_work` | Discrete coding and mechanical work: small, well-specified edits, test runs, log and evidence collection, scoring scripts |
| `routine_checks` | Validation and sanity checks, in a fresh session |
| `consequential_rulings` | Judge, adversarial architecture review, important judgment calls |

1. The `coordination` and `architecture` models do not do small or mechanical work. Hand it to the `small_work` tier.
2. Keep the coordinator's context small. Reading logs, traces, large diffs and evidence files is `small_work`; those workers return short results with file and line references. When the coordinator's context passes about 60%, it updates the checkpoint and restarts from the ledger instead of running into auto-compact. Record each restart. In OpenCode the plugin binds the mission to one owning session, so write the checkpoint and continue in that session.
3. A consequential ruling gets two independent judges from different model families, who converge through hashout as [Judges](#judges) describes.
4. Use Fable or Astra only when the user asks for one interactively. Never pick them for a role.
5. Record the model and effort of each assignment in the ledger. An explicit model choice from the user for an assignment overrides the config.

Save each brief under a stable assignment ID before dispatch, pass the ID to the worker and record the session ID it returns. A brief is self-contained: task and assignment ID, absolute ledger path, done condition with exact checks, role, model and effort, what to read, the verified tasks it depends on and their base revision, the files or worktree it may edit, and its authority, never broader than the mission's. The worker returns changed files and commit or cited findings, commands with observed results, proposed rulings and the model that actually ran. In Rex, name new tabs by task and keep existing names.

Run graders, judges, hashout seats and any worker expected to take more than about 5 minutes in its own Rex tab, in the mission's Rex session, labeled with its assignment ID, so the user can watch it. Quick reads can run as in-session subagents. Without Rex, use the harness's subagents and say so in the ledger.

Close your own finished helper tabs. At launch, record each helper's Rex session, window and block IDs in its assignment. Close a helper only when its result is saved and its process exited 0 (`rex block call -s SESSION_ID -b BLOCK_ID process` shows `last_exit.exit_code: 0`). Close it by full block ID, scoped to its session: `rex api call -s SESSION_ID block.close '{"block_id":"BLOCK_ID","keep_last":true}'`. Never close the user's tabs, a parent tab or a report tab; when in doubt, leave it open and record why.

Isolate concurrent writes, ports and databases; parallel readers can share a pinned revision. One merger integrates serially: verify each candidate before advancing the integration branch to that exact commit or releasing dependents, and keep failed candidates separate.

Launch forms: Claude Code `--model <id> --effort <level>` (Agent tool `model: <alias>`); Codex `codex exec --yolo -m <id> --effort <level> "<prompt>" < /dev/null`; OpenCode as [OPENCODE.md](OPENCODE.md#dispatch) describes. Check each worker's actual output, errors and reported model: empty output or a child error is a failure. If delegation is unavailable, say so and work directly. Use other installed skills, such as grilling, to-spec, implement, tdd or code-review, when their method fits a step; read the skill's file first.

## Judges

A routine check gets one fresh `routine_checks` session that returns a verdict: `accept`, `revise`, `needs_evidence` or `needs_human`.

A consequential ruling, or an investigation that needs two models to converge, uses the [hashout](../hashout/SKILL.md) skill with two seats: the two `consequential_rulings` judges from the domain config, which come from different model families. If the config names no pair, choose two permitted models from different families and record them.

1. Write the question, original request, constraints, evidence and checks to the mission directory, with compared inputs pinned. Withhold your preference.
2. Write the hashout prompt yourself to a file, with that material in its Context, **Decide by:** unanimous and no **After agreement** line. Your mission authority stands in for hashout's approval step. Run `hashout init --blind --title "<title>" --topic-file <file> --participants 2 --root <mission directory>/hashouts`. If `--blind` is unavailable, leave the ruling pending as `Needs user:` rather than run an unsealed debate.
3. Record the ruling as pending in the ledger with the hashout file path. Launch both seats concurrently as non-interactive sessions in their configured harnesses, using the launch forms in [Agents](#agents). Tell each seat to read the hashout skill, run the `join:` line with its harness and model, loop until the debate closes, write only through the hashout script, and never read the other seat's sealed opening. Record each seat's number, model and session ID as it joins. After an interruption, check `hashout status`; if a seat is lost, start a new debate with both seats.
4. The ruling stands only when hashout closes `agreed` and `hashout status` shows both seats present and accepting the latest Outcome. Verify the evidence the Outcome cites before relying on it. A deadlock goes to the user as `Needs user:`. If a seat fails after one retry, or independence cannot be verified, mark the ruling unvalidated. Record the hashout file path, both models and the result in the Ruling.

## Resume

After compaction, interruption, a coordinator restart or a new day, read the checkpoint, objective and relevant evidence. Check live workers, branches, pending approvals and actual external outcomes before repeating work, and reconcile missing session IDs against live work before relaunching. Reuse verified results only when their inputs and base revision are unchanged; recheck the rest before releasing dependent work. Never retry a possibly completed external action until it is reconciled. Keep decisions and retry counts. Give the user a restart command with the absolute ledger path and the original mode.

## Exit

Audit each Done when check against observed evidence, including failed attempts, and have an independent reviewer challenge consequential claims. Report what is drafted, tested, integrated, published or merged; every Ruling and who made it; open questions; evidence; and the restart command. Then tick the final audit. On verified completion or a genuine block, remove only this run's own `.mission-state.json` and keep the ledger. A round cap, idle stop or interruption never proves completion.
