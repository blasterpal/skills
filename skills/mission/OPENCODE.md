# OpenCode mission setup

Restart OpenCode after changing agents or the mission plugin. Start OpenCode from the project directory. If you use aliases to separate personal and work environments, start the appropriate alias:

```sh
opencode
# Or your configured environment alias, such as oc-me or oc-work
# In the session:
/mission --afk <objective or plan path>
```

The runtime setup below supplies the `mission` primary agent, its five bounded worker roles, the continuation plugin, and `opencode-task-model@1.3.1`. The task plugin lets the orchestrator specify a model and reasoning level for each assignment. Profiles are optional defaults; they are not required for parallelism or per-call model selection. Read [MODEL_ROUTING.md](MODEL_ROUTING.md) for routing, result checks, and provider boundaries.

## Model and permission boundaries

Keep separate environments’ provider allowlists, credentials, and session stores separate. Mission selects only models available and permitted in the active environment. If an environment has no permitted open-weight endpoint, record that missing capability rather than borrowing another environment’s credentials. No premium or cross-provider escalation is implied by a judge disagreement.

Subagent depth is one. The mission primary agent performs Matt's coordinator methods and dispatches leaf workers. Research, judge, and review roles deny unspecified tools, shell, edits, and delegation. Implementers and the merger perform local work within their briefs. These permissions are not an OS sandbox. Published task-model 1.3.1 background agents are read-only; use concurrent foreground calls for implementation and verified mission batches.

## Optional global LiteLLM profiles

The optional standalone `oc-mission` launcher selects the budget example profile; `oc-mission --profile deep` selects the stronger global profile. These examples use `litellm/` routes. Configure that provider or change the examples to your available IDs before using them. They do not configure provider access for a separate environment.

| Agent | Global budget | Global deep |
|---|---|---|
| `mission` | `litellm/gpt-6.1-sol` | `litellm/claude-opus-5-5` |
| `mission-research` | `litellm/gpt-6-luna` | `litellm/gpt-6.1-sol` |
| `mission-implement` | `litellm/gpt-6-luna` | `litellm/claude-sonnet-5-5` |
| `mission-judge` / `mission-review` | `litellm/claude-sonnet-5-5` | `litellm/gpt-6-astra` |
| `mission-merger` | `litellm/gpt-6-luna` | `litellm/gpt-6-luna` |

These are configured route aliases, not proof of the proxy's upstream deployment or a measured task-quality benchmark. Agent Markdown intentionally omits model settings because OpenCode 1.19.4 gives them precedence over profile JSON assignments. Explicit task-plugin model arguments can override either. An open-weight-only policy can be supplied in the objective and applied per assignment; these examples do not define an `open-budget` profile.

## Source and installation

This skill's `opencode/` directory contains the agents, optional profile examples, launcher, continuation plugin, and plugin tests. Installing the skill alone does not install the OpenCode runtime files.

1. Copy or link `opencode/agents/*.md` into your OpenCode config directory's `agents/` folder. Keep the `mission` primary agent and its five worker definitions together.
2. Register the bundled continuation plugin and pinned task-model package in your `opencode.jsonc` plugin list, preserving existing entries:

   ```json
   {
     "plugin": [
       "file:///absolute/path/to/skills/mission/opencode/mission-loop.js",
       "opencode-task-model@1.3.1"
     ]
   }
   ```

   OpenCode installs the npm plugin at startup. The bundled plugin resolves SKILL.md, AFK.md, and HELP.md relative to its own file, so keep the skill directory intact. Use the same setup in each isolated environment where mission should be available.
3. For the optional profile launcher, put the two profile JSON files in `~/.config/opencode/profiles/` and link `opencode/oc-mission` into a directory on your PATH. Customize their provider/model IDs first. The launcher uses an existing `oc` wrapper when available, otherwise `opencode`.
4. Restart OpenCode and run `/mission help`. Help does not create a ledger or start idle continuation, even when a mission loop already exists in that session.

## Continuation

The mission agent creates `<mission directory>/.mission-state.json` during startup, after resolving the ledger, and a symlink of the same name in the OpenCode launch directory. The plugin resolves that symlink before reading, updating, or removing state. It resolves relative ledger paths from the state file’s directory and serializes in-process continuations by the canonical state path. Only the owning root session may resume it; children never own it. An explicit `/mission` command binds new state after its first completed turn. Reopen the original session after a restart. A fresh session cannot take ownership until you reconcile the prior work and stop its loop. The plugin preserves its orchestrator model/variant, serializes scheduling, and persists round/stall counters across restarts. Replacement state remains owned by its new session. Removing shared state stops continuation and leaves the checkout symlink inactive. A legacy checkout-local `.loop` remains readable when no new discovery pointer exists; a dangling new pointer does not reactivate a legacy loop. Migrate stopped legacy state to the new shared filename before resuming. Restart OpenCode to load this plugin change.

The default cap is 20 continuation rounds; `/mission --afk --max-rounds N ...` changes it. The ledger records task retries. Collect workers and verify each batch before yielding. Cap/no-progress stops retain partial results. Use a persistent TUI/server session for unattended continuation; one-shot `opencode run` is a bounded check, not a persistent mission host.

## Checks

```sh
# From the skills repository root:
node --test skills/mission/opencode/mission-loop.test.mjs
```

Inspect resolved agent and model settings inside the launching environment. Raw resolved configuration can contain sensitive settings; do not publish it. Plugin unit tests use synthetic sessions and mocked provider/notification calls. Live verification records should identify which environment and routes were actually tested; they do not establish success on an arbitrary product build.

## Ledger format

Keep a final task open as `- [ ] Final outcome audit`. After checking all outcomes and verifying the other tasks, use this exact line with the actual check in place of the placeholder.

```text
- [x] Final outcome audit — evidence: <check> → verified
```

Older ledgers need this line before automatic completion. When a substantial investigation advances without completing a task, record `Progress: <new evidence pointer>` in the current checkpoint. Change the pointer only for new evidence. A timestamp or routine status update does not show progress. Keep a single OpenCode host per active mission. After a failed or uncertain dispatch, check the original session before attempting another launch.

## Recover an uncertain continuation

Restarting OpenCode alone may leave a mission idle. Reopen the owning session and run the original command with its absolute ledger path. If OpenCode cannot confirm what ran, check the conversation, live workers, worktrees and external outcomes first. Wait for active work. When you have reconciled the previous submission, run the matching command in that idle owner session.

```text
/mission --resume-reconciled "/absolute/path/to/ledger.md"
/mission --afk --resume-reconciled "/absolute/path/to/ledger.md"
```

Use the exact ledger path and original mode. This is an explicit recovery after checking for duplicate effects. It preserves the active loop’s ownership and limits. To change sessions, reconcile and stop the original loop before starting a new one. A new loop resets the round budget. The ledger retains prior attempts.
