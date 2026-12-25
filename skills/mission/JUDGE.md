# Independent AFK decision review

Choose a highly capable independent model from any authorized vendor, preferably a different family. Use a fresh read-only context. In OpenCode use `mission-judge` with [explicit routing](MODEL_ROUTING.md). Else use the available agent or CLI. Record requested and actual model when available. If independence cannot be verified, mark the judgment unvalidated.

The judge has read-only tools, no worker delegation, and no authority over the ledger, tracker, or integration branch. The orchestrator persists its reports and verifies its factual claims. Permission settings reduce tool access; they are not an OS sandbox.

## When to judge

Judge material changes to architecture, behavior, acceptance criteria, dependencies or shared plans. On repeated failure or stalled outcomes, reopen the relevant decision even if previously accepted. Show the judge the original request and observed results first, separating proposed actions from verified effects. Ask which assumption, instruction or measure could be wrong and what small comparison would test it. Reuse current decisions for routine work. Judge unrelated decisions in parallel.

## Review and converge

1. Send the question, goal, constraints, evidence and acceptance checks. For comparisons pin both inputs so a working tree cannot change the baseline. Withhold your preference. Save the judge’s independent recommendation and session ID.
2. Show the same judge your proposed decision and rationale. Request a verdict (`accept`, `revise`, `needs_evidence`, `needs_human`) with concrete consequences. Test objections against evidence. Return to the judge only with substantive changes, up to three critique rounds.
3. Record a provisional, judge-converged ruling only for the exact proposal accepted after checks pass and material objections are resolved. Save evidence, alternatives and what would change the decision. For disagreement or missing evidence, record the open issue and next check. Retry a failed judge call once separately from task retries. If still unavailable, mark the decision unvalidated. Continue independent work.

Follow [AFK authority](AFK.md#round). Judgment cannot increase permissions or spending.
