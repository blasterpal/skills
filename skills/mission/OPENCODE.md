# Mission in OpenCode

OpenCode runs Mission through a `mission` primary agent, five worker agents, a continuation plugin that resumes the mission when the session goes idle, and `opencode-task-model@1.3.1` for a model per assignment.

## Install

This skill's `opencode/` directory holds the agents, plugin, plugin tests, optional profiles and launcher. Installing the skill alone does not install them.

1. Copy or link `opencode/agents/*.md` into your OpenCode config's `agents/` folder. Keep all six together.
2. Add the plugins to `opencode.jsonc`, keeping existing entries:

   ```json
   {
     "plugin": [
       "file:///absolute/path/to/skills/mission/opencode/mission-loop.js",
       "opencode-task-model@1.3.1"
     ]
   }
   ```

   The plugin reads `SKILL.md` and `HELP.md` relative to its own file, so keep the skill directory intact. Repeat the setup in each environment (for example `oc-me` and `oc-work`).
3. Optional: put `opencode/mission-budget.json` and `opencode/mission-deep.json` in `~/.config/opencode/profiles/`, adjust their model IDs, and link `opencode/oc-mission` onto your PATH. `oc-mission` uses the budget profile; `oc-mission --profile deep` the stronger one. Profiles only supply defaults.
4. Restart OpenCode from the project directory and run `/mission help`.

Select the `coordination` model from the domain's `mission:` config before running `/mission`: the plugin pins the model that started the mission for every later round.

Restart OpenCode after changing agents or the plugin. Keep a persistent TUI or server session for unattended work; one-shot `opencode run` is not a mission host.

## Mission state

After resolving the ledger, the coordinator writes `<mission directory>/.mission-state.json` with the absolute ledger path in `ledger`, `max_rounds` (the `--max-rounds N` value, default 20; the plugin reads only this field) and `mode: afk` when requested, and symlinks it from the launch directory where permitted. Check that no other session owns it first, and keep existing session and model bindings; the plugin binds missing ones.

Only the owning root session resumes the mission. The plugin keeps its coordinator model, serializes rounds, and persists round and stall counts across restarts. It stops at the round cap, after two rounds with no new `Progress:` evidence, on a real `BLOCKED:` line, or when the final audit is ticked. Removing the state file stops continuation.

## Dispatch

Use the `task` tool with `subagent_type` (a `mission-*` agent), a self-contained `prompt`, an empty `task_id` for a new child, the exact `provider/model` in `model`, and `reasoning: default` unless a variant is needed. Use `background: false` for implementation and mission batches, dispatch independent calls concurrently, and collect them before the round yields; background tasks in 1.3.1 are read-only.

1. Stay in the launching environment's providers and credentials. List IDs with `opencode models`, and never borrow another environment's routes. A model in the catalog can still be blocked by provider policy.
2. Validate route IDs before dispatch: the pinned plugin does not reliably reject a malformed one.
3. For a routine check, use `mission-judge` in a fresh child with the `routine_checks` model. `mission-judge` cannot run shell commands, so the coordinator launches the two hashout seats for a consequential ruling itself, as the Judges section of SKILL.md describes.
4. Record task ID, role, requested and actual model. Empty output, a child API error or a mismatched model is a failure even when the task says completed; inspect it with `opencode export <task_id>`.

Agent permissions limit tools; they are not an OS sandbox. Research, judge and review agents are read-only. Subagent depth is one.

## Recover an uncertain continuation

If OpenCode restarted or cannot confirm what ran, check the conversation, live workers, worktrees and external outcomes first, and wait for active work. Then, in the idle owning session, run the original mode with the exact ledger path:

```text
/mission --resume-reconciled "/absolute/path/to/ledger.md"
/mission --afk --resume-reconciled "/absolute/path/to/ledger.md"
```

This keeps the loop's ownership and limits. To move to a new session, reconcile and stop the old loop first; a new loop resets the round budget, and the ledger keeps prior attempts.

## Checks

```sh
# From the skills repository root:
node --test skills/mission/opencode/mission-loop.test.mjs
```

The tests use synthetic sessions and mocked providers. Don't publish raw resolved OpenCode configuration; it can contain secrets.
