# Matt's workflows inside mission

Read each named skill's actual `SKILL.md` before using it. Resolve it through the installed skill catalog or shared skill directories; do not route from a summary alone. Mission's explicit invocation delegates the relevant workflow methods even when a runtime hides an explicit-only skill from its skill tool: read its file directly, preserving upstream invocation settings. If a required skill cannot be found, identify the missing dependency instead of inventing its instructions.

## Choose the entry point and requested end

| Current work | Workflow | Result used by the next step |
|---|---|---|
| Large unresolved effort spanning sessions | `wayfinder` | Map and linked decision evidence |
| Bounded idea with open choices | `grill-with-docs`, using `grilling` and `domain-modeling` | Confirmed answers or visibly provisional AFK answers |
| Missing facts or behavior that needs a concrete trial | `research` or `prototype` | Cited findings or a preserved prototype |
| Decisions sufficient to specify the requested work | `to-spec` | Spec covering behavior, testing, decisions, and exclusions |
| Spec ready to split | `to-tickets` | Verifiable vertical slices and dependency edges |
| One implementation ticket | `implement`, using `tdd` | Tested local commit |
| Multiple implementation tickets | `implement-spec`, using `tdd` workers | One verified integration branch |
| Implementation ready for review | `code-review` | Separate Standards and Spec findings against a pinned base |

Enter at the actual state of the work; reuse valid specs and tickets. Continue only to the result authorized by the objective. Preserve the distinction between wayfinder decision tickets and implementation tickets. Research is evidence, not approval.

## Working agreements

Use the workflow only for the relevant step. Keep decisions that require an actual human exchange open, including Wayfinder HITL tickets. For ordinary design choices in unattended work, follow [AFK](AFK.md#round). Keep provisional choices distinct from human confirmations. Follow the [mission's authorization](SKILL.md#start) for every external action. Draft locally when publication is outside scope.

Mission coordinates `implement-spec` directly. Use [one scheduler and one merger](SKILL.md#delegation). Pin the base before implementation. Run independent Standards and Spec reviews against the same final commit, then fix and verify relevant findings. Follow repository rules for ticket closure.
