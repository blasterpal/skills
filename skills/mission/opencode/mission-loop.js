import { readFile, writeFile, unlink, realpath, lstat } from "node:fs/promises";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
const skill = fileURLToPath(new URL("../SKILL.md", import.meta.url));
const afkSkill = path.join(path.dirname(skill), "AFK.md");
const helpFile = path.join(path.dirname(skill), "HELP.md");
const helpSessions = new Set();
const inFlight = new Set();
const unownedWarnings = new Set();
function loopConfig(raw, directory) {
  const data = raw.trim().startsWith("{")
    ? JSON.parse(raw)
    : Object.fromEntries(raw.split(/\r?\n/).filter(Boolean).map((line) => line.split(/[:=]\s*/, 2)));
  if (!data.ledger || typeof data.ledger !== "string") throw new Error("Mission state needs ledger");
  return { ...data, ledger: path.resolve(directory, data.ledger), max_rounds: Number(data.max_rounds ?? 20) };
}
async function sameLoop(file, snapshot) {
  try { return await readFile(file, "utf8") === snapshot; }
  catch (error) { if (error.code === "ENOENT") return false; throw error; }
}
async function writeLoop(file, snapshot, loop) {
  if (!await sameLoop(file, snapshot)) return null;
  const updated = JSON.stringify(loop) + "\n";
  await writeFile(file, updated);
  return updated;
}
function executionModel(loop, messages) {
  if (loop.model?.providerID && loop.model?.modelID) {
    return { model: loop.model, ...(loop.variant ? { variant: loop.variant } : {}) };
  }
  const infos = messages.map((message) => message.info).filter(Boolean)
    .sort((a, b) => (b.time?.created ?? 0) - (a.time?.created ?? 0));
  const assistant = infos.find((message) => message.role === "assistant");
  if (!assistant?.providerID || !assistant?.modelID) throw new Error("Cannot resume mission without the initiating model; no default model was selected");
  const user = infos.find((message) => message.id === assistant.parentID);
  const variant = assistant.variant ?? user?.variant ?? user?.model?.variant;
  return { model: { providerID: assistant.providerID, modelID: assistant.modelID }, ...(variant ? { variant } : {}) };
}
function inspectLedger(ledger) {
  const lines = [];
  let fence;
  for (const line of ledger.split(/\r?\n/)) {
    const marker = line.match(/^ {0,3}(`{3,}|~{3,})(.*)$/);
    if (fence) {
      if (marker?.[1][0] === fence[0] && marker[1].length >= fence.length && !marker[2].trim()) fence = undefined;
    } else if (marker) {
      fence = marker[1];
    } else {
      lines.push(line.trimEnd());
    }
  }
  const tasks = lines.filter((line) => /^- \[[ xX]\]/.test(line));
  const checked = tasks.filter((line) => {
    const evidence = line.match(/^- \[[xX]\].*— evidence: (.+?) → (.+)$/);
    return evidence?.[1].trim() && evidence[2].trim() && !/^(fail|failed|failure)[.!]?$/i.test(evidence[2].trim());
  });
  const verifiedAudit = checked.some((line) => {
    const check = line.match(/^- \[x\] Final outcome audit — evidence: (\S(?:.*\S)?) → verified$/)?.[1];
    return check && check !== "<check>";
  });
  const blockers = lines.filter((line) => line.startsWith("BLOCKED:"));
  const emptyBlockers = new Set(["", "none", "n/a", "na", "no", "not blocked", "no blockers"]);
  return {
    blocked: blockers.some((line) => !emptyBlockers.has(line.slice("BLOCKED:".length).trim().replace(/[.!]+$/, "").toLowerCase())),
    done: checked.length === tasks.length && verifiedAudit,
    checked: checked.length,
    evidence: lines.filter((line) => line.startsWith("Progress: ")).map((line) => line.slice("Progress: ".length).trim()).filter(Boolean),
  };
}
function stopReason(loop, ledger, state) {
  if (ledger.blocked) return "blocked";
  if (ledger.done) return "done";
  if (state.rounds >= loop.max_rounds) return "round cap";
  if (state.stalled >= 2) return "no progress";
  return null;
}
function notify(message) {
  spawn("terminal-notifier", ["-title", "Mission loop", "-message", message], { stdio: "ignore" }).on("error", () => {});
}
export const MissionLoopPlugin = async ({ client, directory }) => ({
  config: async (config) => {
    config.command ??= {};
    config.command.mission = { description: "Orchestrate a plan or objective; help shows usage, --afk runs unattended",
      template: `Read ${skill} and follow it. Mission arguments: $ARGUMENTS`, agent: "mission" };
    const current = config.permission?.skill;
    config.permission ??= {};
    config.permission.skill = typeof current === "object" && current !== null
      ? { ...current, mission: "deny" } : { "*": current ?? "allow", mission: "deny" };
  },
  "command.execute.before": async (input, output) => {
    if (input.command !== "mission") return;
    if (["help", "--help", "-h"].includes(input.arguments.trim())) {
      helpSessions.add(input.sessionID);
      output.parts = [{ type: "text", text: `Read ${helpFile} and explain how to use mission. This is help only: do not create or modify ledgers, mission state, branches, worker assignments, or project files, and do not resume an existing mission. Return after showing help.` }];
    } else {
      helpSessions.delete(input.sessionID);
    }
  },
  event: async ({ event }) => {
    const id = event?.properties?.sessionID;
    if (event?.type !== "session.idle" || !id) return;
    if (helpSessions.delete(id)) return;
    let file;
    try {
      let pointer = path.join(directory, ".mission-state.json");
      try { await lstat(pointer); }
      catch (error) { if (error.code === "ENOENT") pointer = path.join(directory, ".loop"); else throw error; }
      file = await realpath(pointer);
    }
    catch (error) {
      if (error.code !== "ENOENT") await client.app.log({ body: { service: "mission-loop", level: "error", message: String(error) } });
      return;
    }
    if (inFlight.has(file)) return;
    inFlight.add(file);
    try {
      const session = await client.session.get({ path: { id } });
      if (session.error || session.data?.parentID) return;
      let snapshot = await readFile(file, "utf8");
      const loop = loopConfig(snapshot, path.dirname(file));
      if (loop.session && loop.session !== id) return;
      if (loop.admissionFailed === true) return;
      let messages = null;
      if (!loop.session) {
        const response = await client.session.messages({ path: { id }, query: { limit: 20 } });
        if (response.error) throw response.error;
        messages = response.data ?? [];
        const latest = messages.map((message) => message.info).filter((message) => message?.role === "assistant")
          .sort((a, b) => (b.time?.created ?? 0) - (a.time?.created ?? 0))[0];
        if (latest?.agent !== "mission") {
          if (!unownedWarnings.has(id)) {
            unownedWarnings.add(id);
            await client.app.log({ body: { service: "mission-loop", level: "warn",
              message: `Unbound mission state left unchanged: session ${id} did not run the mission agent. Start /mission in its owning session.` } });
          }
          return;
        }
        unownedWarnings.delete(id);
      }
      const ledger = inspectLedger(await readFile(loop.ledger, "utf8"));
      const state = { rounds: loop.state?.rounds ?? 0, previous: loop.state?.previous ?? null, stalled: loop.state?.stalled ?? 0 };
      const previousEvidence = loop.state?.evidence ?? [];
      if (![state.rounds, state.stalled, loop.max_rounds].every((value) => Number.isSafeInteger(value) && value >= 0)
        || state.previous !== null && (!Number.isSafeInteger(state.previous) || state.previous < 0)
        || !Array.isArray(previousEvidence) || previousEvidence.some((pointer) => typeof pointer !== "string")) {
        throw new Error("Mission state has invalid round or progress counters");
      }
      const evidence = new Set([...previousEvidence, ...ledger.evidence]);
      const changed = state.previous !== ledger.checked || evidence.size > previousEvidence.length;
      state.stalled = changed ? 0 : state.stalled + 1;
      const reason = stopReason(loop, ledger, state);
      if (reason) {
        if (!await sameLoop(file, snapshot)) return;
        await unlink(file);
        notify(`mission ${reason}: ${loop.ledger}`);
        return;
      }
      if ((!loop.model?.providerID || !loop.model?.modelID) && messages === null) {
        const response = await client.session.messages({ path: { id }, query: { limit: 20 } });
        if (response.error) throw response.error;
        messages = response.data ?? [];
      }
      const selected = executionModel(loop, messages ?? []);
      if (!loop.session || !loop.model?.providerID || !loop.model?.modelID) {
        snapshot = await writeLoop(file, snapshot, { ...loop, session: id, agent: "mission", ...selected });
        if (snapshot === null) return;
      }
      if (!await sameLoop(file, snapshot)) return;
      const continuation = loop.mode === "afk"
        ? `Continue /mission --afk using ${loop.ledger}. Follow ${afkSkill} § Round. Resume any claimed batch before dispatching new work. Complete one ready batch, await its workers, verify the results, and update the ledger before yielding. Keep AFK decisions provisional and use the configured judge; do not turn them into human approval.`
        : `Continue /mission using ${loop.ledger}. Follow ${skill} § Round. Resume any claimed batch before dispatching new work. Complete one ready batch, await its workers, verify the results, and update the ledger before yielding.`;
      const ledgerInstructions = ' Record new evidence as "Progress: <new evidence pointer>". When the final audit passes, write "- [x] Final outcome audit — evidence: <check> → verified".';
      try {
        const result = await client.session.promptAsync({ path: { id }, body: {
          agent: "mission", ...selected,
          parts: [{ type: "text", synthetic: true, text: continuation + ledgerInstructions }],
        } });
        if (result.error) throw result.error;
      } catch (error) {
        const paused = await writeLoop(file, snapshot, { ...loop, session: id, agent: "mission", ...selected, admissionFailed: true });
        if (paused !== null) {
          notify(`mission admission failed: ${loop.ledger}. Check the owning session before resuming.`);
          throw new Error(`Mission continuation paused after a prompt admission error: ${error}. Check session ${id} for an accepted continuation before clearing admissionFailed in ${file}.`);
        }
        throw error;
      }
      state.previous = ledger.checked;
      if (evidence.size) state.evidence = [...evidence];
      state.rounds++;
      await writeLoop(file, snapshot, { ...loop, session: id, agent: "mission", ...selected, state });
    } catch (error) {
      await client.app.log({ body: { service: "mission-loop", level: "error", message: String(error) } });
    } finally {
      inFlight.delete(file);
    }
  },
});
