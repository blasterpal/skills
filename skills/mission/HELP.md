# Mission help

Mission keeps several agents working toward one outcome over long periods. One coordinator dispatches work to parallel workers, checks their results and keeps a ledger of progress, questions, blockers and every decision made without you.

## Start

```text
/mission help
/mission Build a local CSV viewer with filtering and no external services
/mission /absolute/path/to/ledger.md
/mission --afk Build the features in /absolute/path/to/brief.md
/mission --afk --max-rounds 12 /absolute/path/to/ledger.md
```

In Codex use `$mission`. `help`, `--help` and `-h` show this without starting or resuming anything.

Give the outcome, constraints, acceptance examples and where to stop:

```text
/mission --afk Build a local CSV viewer. Required: upload a CSV, filter rows,
and export the filtered rows. Keep all data on this machine. No external
services or new dependencies. Finish with tested local code ready for review;
no push, publication, or merge into main.
```

## Attended or AFK

| Mode | What it does |
|---|---|
| `/mission ...` | Works on its own and asks you for consequential decisions |
| `/mission --afk ...` | Decides routine questions itself, sends consequential ones to two independent judges who must agree through hashout (a deadlock comes to you), records every answer, and asks you only for missing authority, intent or facts |

An AFK decision is not your approval. Publication, protected-branch merges, destructive changes and other actions you have not authorized still wait for you. One open question stops only the work that depends on it.

## Ledger, stopping and resuming

1. The ledger lives in a mission directory outside code checkouts, under `~/hq/missions/` or `$HQ_WORK_HOME/missions/` unless you choose another home. Models per role come from the `mission:` section of that domain's `config/config.yaml`.
2. `Needs user:` lines are questions waiting for you. `BLOCKED:` means nothing meaningful can advance.
3. To resume, run `/mission` with the absolute ledger path and the original mode. Mission reconciles live workers and uncertain effects before retrying anything. In OpenCode, if a continuation's submission is uncertain, use `--resume-reconciled` in the owning session, as [OPENCODE.md](OPENCODE.md#recover-an-uncertain-continuation) describes.
4. In OpenCode, a plugin continues the mission when the session goes idle, up to 20 rounds by default (`--max-rounds N` changes it). To stop, interrupt the run and remove `.mission-state.json` from the mission directory. Setup and recovery are in [OPENCODE.md](OPENCODE.md).

The handoff lists outputs, evidence, decisions and who made them, judge results and what still needs you. A passing draft or model agreement does not prove a finished product.
