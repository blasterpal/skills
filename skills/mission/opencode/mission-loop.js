import { readFile, writeFile, unlink, realpath, lstat, stat, chmod, rename, rm } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
const skill = fileURLToPath(new URL("../SKILL.md", import.meta.url));
const afkSkill = path.join(path.dirname(skill), "AFK.md");
const helpFile = path.join(path.dirname(skill), "HELP.md");
const helpSessions = new Set();
const idleQueues = new Map();
async function findLoop(directory) {
  let pointer = path.join(directory, ".mission-state.json");
  try { await lstat(pointer); }
  catch (error) { if (error.code === "ENOENT") pointer = path.join(directory, ".loop"); else throw error; }
  try { return await realpath(pointer); }
  catch (error) { if (error.code !== "ENOENT") throw error; }
}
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
  const mode = (await stat(file)).mode & 0o777;
  const temp = path.join(path.dirname(file), `.${path.basename(file)}.${randomUUID()}.tmp`);
  try {
    await writeFile(temp, updated, { flag: "wx", mode: 0o600 });
    await chmod(temp, mode);
    if (!await sameLoop(file, snapshot)) return null;
    await rename(temp, file);
    return updated;
  } finally {
    await rm(temp, { force: true });
  }
}
function completedAssistant(message) {
  const info = message.info;
  return info.role === "assistant" && info.id && Number.isFinite(info.time?.completed) && !info.error
    && info.finish && !["tool-calls", "unknown", "error"].includes(info.finish) && !info.summary
    && !message.parts?.some((part) => part.type === "tool" && ["pending", "running"].includes(part.state?.status));
}
function hasMarker(message, key, token) {
  return message.parts?.some((part) => part.type === "text" && part.metadata?.[key] === token);
}
function dispatchCompleted(messages, token) {
  if (typeof token !== "string" || !token) return false;
  const user = messages.find((message) => message.info?.role === "user" && hasMarker(message, "missionDispatch", token));
  return user && messages.some((message) => message.info?.parentID === user.info.id && completedAssistant(message));
}
function dispatchRecovery(loop, id) {
  const command = loop.mode === "afk" ? "/mission --afk" : "/mission";
  return `Mission continuation needs confirmation in session ${id}. Inspect the prior prompt and reconcile its workers and effects. Then run ${command} --resume-reconciled ${JSON.stringify(loop.ledger)} in the owning session.`;
}
function ownerMismatch(loop, id) {
  return `Mission for ${loop.ledger} belongs to session ${loop.session}. Reopen that session, or reconcile its work and stop its loop before using /mission with this ledger in session ${id}. Ownership was left unchanged.`;
}
function executionModel(loop, assistant, user) {
  if (loop.model?.providerID && loop.model?.modelID) {
    return { model: loop.model, ...(loop.variant ? { variant: loop.variant } : {}) };
  }
  if (!assistant?.providerID || !assistant?.modelID) throw new Error("Cannot resume mission without the initiating model; no default model was selected");
  const variant = assistant.variant ?? user.model?.variant;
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
  const tasks = lines.filter((line) => /^[ \t]*- \[[ xX]\]/.test(line));
  const checked = tasks.filter((line) => {
    const evidence = line.match(/^[ \t]*- \[[xX]\].*— evidence: (.+?) → (.+)$/);
    return evidence?.[1].trim() && evidence[2].trim() && !/^(fail|failed|failure)[.!]?$/i.test(evidence[2].trim());
  });
  const verifiedAudit = checked.some((line) => {
    const check = line.match(/^- \[[xX]\] Final outcome audit — evidence: (\S(?:.*\S)?) → verified$/)?.[1];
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
export const MissionLoopPlugin = async ({ client, directory }) => {
  let command;
  const warnings = new Set();
  const log = (level, message) => client.app.log({ body: { service: "mission-loop", level, message } });
  const warnOnce = async (key, message) => {
    if (warnings.has(key)) return;
    warnings.add(key);
    await log("warn", message);
  };
  async function warnRecoveryIfIdle(key, loop, id) {
    if (warnings.has(key)) return;
    const status = await client.session.status({});
    if (!status.error && status.data && (!status.data[id] || status.data[id].type === "idle")) {
      await warnOnce(key, dispatchRecovery(loop, id));
    }
  }
  async function recentMessages(id) {
    const response = await client.session.messages({ path: { id }, query: { limit: 20 } });
    if (response.error) throw response.error;
    const messages = (response.data ?? []).filter((message) => message.info?.id)
      .sort((a, b) => (b.info.time?.created ?? 0) - (a.info.time?.created ?? 0)
        || Number(a.info.id < b.info.id) - Number(a.info.id > b.info.id));
    if (!messages.some((message) => message.info.role === "user")) {
      const parent = messages.find((message) => message.info.role === "assistant" && !message.info.summary)?.info.parentID;
      if (parent) {
        const result = await client.session.message({ path: { id, messageID: parent } });
        if (result.error) throw result.error;
        if (result.data?.info?.id === parent && result.data.info.role === "user") messages.push(result.data);
      }
    }
    return messages;
  }

  async function continueLoop(file, id) {
    try {
      const session = await client.session.get({ path: { id } });
      if (session.error || !session.data || session.data.parentID) return;
      let snapshot = await readFile(file, "utf8");
      const loop = loopConfig(snapshot, path.dirname(file));
      if (loop.session && loop.session !== id) {
        await warnOnce(`owner:${file}:${loop.session}:${id}`, ownerMismatch(loop, id));
        return;
      }
      const claim = command?.session === id ? command : null;
      if (loop.admissionFailed === true && !claim?.resume) return;
      if (!loop.session && !claim) {
        await warnOnce(`unbound:${file}:${id}`, `Unbound mission for ${loop.ledger} requires an explicit /mission command in its owning session.`);
        return;
      }

      const messages = await recentMessages(id);
      const user = messages.find((message) => message.info.role === "user");
      const assistant = messages.find((message) => message.info.role === "assistant" && !message.info.summary);
      const turn = user?.info.id;
      if (user && hasMarker(user, "missionHelp", true)) return;
      const dispatch = loop.dispatch;
      if (claim && (!user || !hasMarker(user, "missionCommand", claim.token))) {
        if (loop.session && user && hasMarker(user, "compaction_continue", true)) {
          await warnRecoveryIfIdle(`command:${claim.token}`, loop, id);
        }
        return;
      }
      const resume = claim?.resume;
      if (resume && (resume.file !== file || resume.ledger !== loop.ledger
        || resume.dispatch !== dispatch?.token || resume.lastTurn !== loop.lastTurn
        || resume.admissionFailed !== loop.admissionFailed)) return;
      if (dispatch && !resume && !dispatchCompleted(messages, dispatch.token)) {
        if (dispatch.nextState || (turn && turn !== loop.lastTurn)) {
          await warnRecoveryIfIdle(`dispatch:${file}:${dispatch.token}`, loop, id);
        }
        return;
      }
      if (!turn || loop.lastTurn === turn || !assistant || assistant.info.parentID !== turn || !completedAssistant(assistant)) return;
      if (!loop.session && (command !== claim || assistant.info.agent !== "mission")) return;

      const ledger = inspectLedger(await readFile(loop.ledger, "utf8"));
      const saved = (resume ? resume.confirmedState : dispatch?.nextState) ?? loop.state;
      const state = { rounds: saved?.rounds ?? 0, previous: saved?.previous ?? null, stalled: saved?.stalled ?? 0 };
      const previousEvidence = saved?.evidence ?? [];
      if (![state.rounds, state.stalled, loop.max_rounds].every((value) => Number.isSafeInteger(value) && value >= 0)
        || state.previous !== null && (!Number.isSafeInteger(state.previous) || state.previous < 0)
        || !Array.isArray(previousEvidence) || previousEvidence.some((pointer) => typeof pointer !== "string")) {
        throw new Error("Mission state has invalid round or progress counters");
      }
      const evidence = new Set([...previousEvidence, ...ledger.evidence]);
      const changed = state.previous !== ledger.checked || evidence.size > previousEvidence.length;
      state.stalled = changed ? 0 : state.stalled + 1;
      const reason = stopReason(loop, ledger, state);
      if ((claim || command?.session === id) && command !== claim) return;
      if (reason) {
        if (!await sameLoop(file, snapshot)) return;
        await unlink(file);
        if (!loop.session && command === claim) command = undefined;
        notify(`mission ${reason}: ${loop.ledger}`);
        return;
      }
      const selected = executionModel(loop, assistant.info, user.info);
      state.previous = ledger.checked;
      if (evidence.size) state.evidence = [...evidence];
      state.rounds++;
      const token = randomUUID();
      const bound = { ...loop, session: id, agent: "mission", ...selected, state: saved, lastTurn: turn, admissionFailed: undefined };
      const reserved = { ...bound, dispatch: { token, nextState: state } };
      snapshot = await writeLoop(file, snapshot, reserved);
      if (snapshot === null || !await sameLoop(file, snapshot)) return;
      if (command === claim) command = undefined;
      const continuation = loop.mode === "afk"
        ? `Continue /mission --afk using ${loop.ledger}. Follow ${afkSkill} § Round. Resume any claimed batch before dispatching new work. Complete one ready batch, await its workers, verify the results, and update the ledger before yielding. Keep AFK decisions provisional and use the configured judge; do not turn them into human approval.`
        : `Continue /mission using ${loop.ledger}. Follow ${skill} § Round. Resume any claimed batch before dispatching new work. Complete one ready batch, await its workers, verify the results, and update the ledger before yielding.`;
      const ledgerInstructions = ' Record new evidence as "Progress: <new evidence pointer>". When the final audit passes, write "- [x] Final outcome audit — evidence: <check> → verified".';
      try {
        const result = await client.session.promptAsync({ path: { id }, body: {
          agent: "mission", ...selected,
          parts: [{ type: "text", synthetic: true, text: continuation + ledgerInstructions, metadata: { missionDispatch: token } }],
        } });
        if (result.error) throw result.error;
      } catch (error) {
        const paused = await writeLoop(file, snapshot, { ...reserved, admissionFailed: true });
        if (paused !== null) {
          notify(`mission admission failed: ${loop.ledger}. Check the owning session before resuming.`);
          throw new Error(`Mission continuation paused after a prompt admission error: ${error}. ${dispatchRecovery(loop, id)}`);
        }
        throw error;
      }
      await writeLoop(file, snapshot, { ...bound, state, dispatch: { token } });
    } catch (error) {
      if (error.code !== "ENOENT") await log("error", String(error));
    }
  }

  return {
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
      const id = input.sessionID;
      const args = input.arguments.trim();
      if (["help", "--help", "-h"].includes(args)) {
        if (command?.session === id) command = undefined;
        helpSessions.add(id);
        output.parts.splice(0, output.parts.length, {
          type: "text", metadata: { missionHelp: true },
          text: `Read ${helpFile} and explain how to use mission. This is help only: do not create or modify ledgers, mission state, branches, worker assignments, or project files, and do not resume an existing mission. Return after showing help.`,
        });
        return;
      }
      const prior = command;
      const claim = { session: id, token: randomUUID() };
      const recovery = args.match(/^(--afk\s+)?--resume-reconciled(?:\s+|$)(.*)$/);
      let recoveryPrompt;
      command = claim;
      try {
        const file = await findLoop(directory);
        if (recovery && !file) throw new Error("Recovery requires an active Mission ledger owned by this session.");
        if (file) {
          const loop = loopConfig(await readFile(file, "utf8"), path.dirname(file));
          if (loop.session && loop.session !== id) throw new Error(ownerMismatch(loop, id));
          if (recovery && !loop.session) {
            const start = loop.mode === "afk" ? "/mission --afk" : "/mission";
            throw new Error(`This Mission ledger has no owner yet. Run ${start} ${JSON.stringify(loop.ledger)} in the session that should own it.`);
          }
          if (idleQueues.has(file)) throw new Error("Mission is handling a continuation. Check its owning session before running /mission again.");
          if (recovery || loop.admissionFailed || loop.dispatch) {
            if (recovery && (Boolean(recovery[1]) !== (loop.mode === "afk")
              || ![loop.ledger, JSON.stringify(loop.ledger)].includes(recovery[2]))) throw new Error(dispatchRecovery(loop, id));
            if (!recovery && loop.admissionFailed) throw new Error(dispatchRecovery(loop, id));
            let confirmed;
            if (loop.dispatch && (!recovery || loop.dispatch.nextState)) {
              const messages = await recentMessages(id).catch((error) => {
                if (!recovery) throw error;
                return [];
              });
              confirmed = dispatchCompleted(messages, loop.dispatch.token);
            }
            if (!recovery && !confirmed) throw new Error(dispatchRecovery(loop, id));
            const status = await client.session.status({});
            if (status.error || !status.data) throw new Error("Could not check the Mission owner's session status.");
            if (status.data[id] && status.data[id].type !== "idle") throw new Error("The Mission owner is still running. Wait for it to stop before resuming.");
            // The owner's command can push the prior dispatch out of recent history.
            claim.resume = {
              file, ledger: loop.ledger, dispatch: loop.dispatch?.token, lastTurn: loop.lastTurn, admissionFailed: loop.admissionFailed,
              confirmedState: confirmed ? loop.dispatch.nextState : undefined,
            };
            if (recovery) {
              recoveryPrompt = `Read ${skill} and follow its Resume section for ${JSON.stringify(loop.ledger)}${loop.mode === "afk" ? " in --afk mode" : ""}. The owner requested recovery after reconciling the previous submission. Check the ledger and outstanding work before taking action. Preserve the recorded limits and never repeat an action based on missing history.`;
            }
          }
        }
        if (command !== claim) throw new Error("A newer /mission command superseded this invocation.");
      } catch (error) {
        if (command === claim) command = prior;
        throw error;
      }
      helpSessions.delete(id);
      const text = output.parts.find((part) => part.type === "text");
      if (text) {
        text.metadata = { ...text.metadata, missionCommand: command.token };
        if (recoveryPrompt) text.text = recoveryPrompt;
      } else {
        output.parts.push({ type: "text", text: recoveryPrompt ?? "", synthetic: true, ignored: !recoveryPrompt,
          metadata: { missionCommand: command.token } });
      }
    },
    event: async ({ event }) => {
      const id = event?.properties?.sessionID;
      if (event?.type !== "session.idle" || !id || helpSessions.delete(id)) return;
      let file;
      try { file = await findLoop(directory); }
      catch (error) {
        await log("error", String(error));
        return;
      }
      if (!file) return;
      const pending = idleQueues.get(file);
      if (pending) {
        pending.set(id, () => continueLoop(file, id));
        return;
      }
      const queue = new Map([[id, () => continueLoop(file, id)]]);
      idleQueues.set(file, queue);
      try {
        while (queue.size) {
          const [session, resume] = queue.entries().next().value;
          queue.delete(session);
          await resume();
        }
      } finally {
        idleQueues.delete(file);
      }
    },
  };
};
