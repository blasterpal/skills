import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile, mkdtemp, rm, access, symlink, readlink, realpath, chmod, stat, readdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const sourcePath = new URL('./mission-loop.js', import.meta.url);
const verifiedAudit = '- [x] Final outcome audit — evidence: replay acceptance cases at abc123 → verified\n';
let sequence = 0;
const defaultMessages = [
  { info: { role: 'user', id: 'msg_user_1', sessionID: 'root', time: { created: 1 }, agent: 'mission', model: { providerID: 'profile-provider', modelID: 'selected-model', variant: 'high' } }, parts: [] },
  { info: { role: 'assistant', id: 'msg_assistant_1', sessionID: 'root', parentID: 'msg_user_1', time: { created: 2, completed: 3 }, finish: 'stop', agent: 'mission', providerID: 'profile-provider', modelID: 'selected-model', variant: 'high' }, parts: [] },
];
async function fixture(t, { loop = {}, ledger = '- [ ] First batch\n', messages = defaultMessages, parentID, promptError, throwPromptError, holdPrompt, holdMessages, external = false, legacy = false, invoke = !loop.session, autoComplete = true, beforeRename } = {}) {
  const directory = await realpath(await mkdtemp(path.join(os.tmpdir(), 'mission-loop-test-')));
  const missionDirectory = external ? await realpath(await mkdtemp(path.join(os.tmpdir(), 'mission-home-test-'))) : directory;
  const filename = legacy ? '.loop' : '.mission-state.json';
  const loopFile = path.join(missionDirectory, filename);
  const pointerFile = path.join(directory, filename);
  const ledgerFile = path.join(missionDirectory, 'ledger.md');
  await writeFile(ledgerFile, ledger);
  await writeFile(loopFile, typeof loop === 'string' ? loop : JSON.stringify({ ledger: 'ledger.md', ...loop }));
  if (external) await symlink(loopFile, pointerFile);
  const key = `mission-plugin-test-${++sequence}`;
  globalThis[key] = [];
  let source = await readFile(sourcePath, 'utf8');
  source = source.replaceAll('import.meta.url', JSON.stringify(sourcePath.href));
  source = source.replace('import { spawn } from "node:child_process";', `const spawn = (...args) => { globalThis[${JSON.stringify(key)}].push(args); return { on() {} }; };`);
  if (beforeRename) {
    globalThis[key + '-rename'] = beforeRename;
    source = source.replace('chmod, rename, rm', 'chmod, rename as commitFile, rm');
    source += `\nasync function rename(from, to) { await globalThis[${JSON.stringify(key + '-rename')}](from, to); return commitFile(from, to); }\n`;
  }
  let generation = 0;
  const loadPlugin = () => import(`data:text/javascript;base64,${Buffer.from(source + '\n//' + key + '-' + generation++).toString('base64')}`);
  let { MissionLoopPlugin } = await loadPlugin();
  const calls = { prompts: [], messages: 0, message: [], gets: [], logs: [], notifications: globalThis[key] };
  const statuses = {};
  const history = new Map([['root', structuredClone(messages)]]);
  const complete = (parts, sessionID = 'root', { answer = true, finish = 'stop', toolParts = [] } = {}) => {
    const entries = history.get(sessionID) ?? [];
    const time = Math.max(100, ...entries.map((entry) => entry.info.time.created)) + 10;
    const user = { ...defaultMessages[0].info, id: `msg_user_${time}`, sessionID, time: { created: time } };
    entries.push({ info: user, parts: structuredClone(parts) });
    if (answer) {
      const assistant = { ...defaultMessages[1].info, id: `msg_assistant_${time}`, parentID: user.id, sessionID, finish,
        time: { created: time + 1, completed: time + 2 } };
      entries.push({ info: assistant, parts: toolParts });
    }
    history.set(sessionID, entries);
    return entries;
  };
  const client = {
    session: {
      get: async ({ path: params }) => { calls.gets.push(params); return { data: { id: params.id, parentID } }; },
      status: async () => ({ data: { ...statuses } }),
      messages: async ({ path: params, query }) => {
        assert.equal(query.limit, 20);
        calls.messages++;
        if (holdMessages) await holdMessages;
        return { data: structuredClone((history.get(params.id) ?? []).slice(-query.limit)) };
      },
      message: async ({ path: params }) => {
        calls.message.push(params);
        return { data: structuredClone(history.get(params.id)?.find((entry) => entry.info.id === params.messageID)) };
      },
      promptAsync: async (params) => {
        calls.prompts.push(params);
        if (holdPrompt) await holdPrompt;
        if (throwPromptError) throw promptError;
        if (!promptError && autoComplete) complete(params.body.parts, params.path.id);
        return promptError ? { error: promptError } : {};
      },
    },
    app: { log: async (params) => { calls.logs.push(params.body); } },
  };
  let plugin = await MissionLoopPlugin({ client, directory });
  const runCommand = async (sessionID = 'root', args = ledgerFile) => {
    const output = { parts: [{ type: 'text', text: 'Read the Mission skill.' }] };
    await plugin['command.execute.before']({ command: 'mission', sessionID, arguments: args }, output);
    return output.parts;
  };
  if (invoke) {
    const parts = await runCommand();
    const user = history.get('root').filter((message) => message.info.role === 'user')
      .sort((a, b) => b.info.time.created - a.info.time.created)[0];
    if (user) user.parts = parts;
  }
  const restart = async () => {
    ({ MissionLoopPlugin } = await loadPlugin());
    plugin = await MissionLoopPlugin({ client, directory });
  };
  const emit = (sessionID = 'root', type = 'session.idle') => plugin.event({ event: { type, properties: { sessionID } } });
  const exists = async () => { try { await access(loopFile); return true; } catch { return false; } };
  const attach = async (otherDirectory) => MissionLoopPlugin({ client, directory: otherDirectory });
  t.after(async () => {
    delete globalThis[key];
    delete globalThis[key + '-rename'];
    await rm(directory, { recursive: true, force: true });
    if (external) await rm(missionDirectory, { recursive: true, force: true });
  });
  return { plugin, calls, emit, restart, attach, loopFile, pointerFile, ledgerFile, exists, directory, runCommand, complete, history, statuses };
}

test('external loop resolves its ledger from the mission directory and persists across reloads', async (t) => {
  const f = await fixture(t, { external: true, loop: { max_rounds: 1 } });
  await f.emit();
  const state = JSON.parse(await readFile(f.loopFile, 'utf8'));
  assert.equal(state.ledger, f.ledgerFile);
  assert.equal(state.session, 'root');
  assert.equal(state.state.rounds, 1);
  assert.equal(await readlink(f.pointerFile), f.loopFile);
  await f.restart();
  await f.emit();
  assert.equal(await f.exists(), false);
  assert.equal(await readlink(f.pointerFile), f.loopFile);
  assert.equal(f.calls.prompts.length, 1);
});

test('completed external loop is removed while the checkout pointer remains inert', async (t) => {
  const f = await fixture(t, { external: true, ledger: verifiedAudit });
  await f.emit();
  assert.equal(await f.exists(), false);
  assert.equal(await readlink(f.pointerFile), f.loopFile);
  await f.emit();
  assert.equal(f.calls.prompts.length, 0);
  assert.equal(f.calls.notifications.length, 1);
  assert.equal(f.calls.logs.length, 0);
});

test('different worktree pointers serialize continuation through the same external loop', async (t) => {
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  const f = await fixture(t, { external: true, holdPrompt: held });
  const otherDirectory = await mkdtemp(path.join(os.tmpdir(), 'mission-other-worktree-'));
  t.after(() => rm(otherDirectory, { recursive: true, force: true }));
  await symlink(f.loopFile, path.join(otherDirectory, '.mission-state.json'));
  const other = await f.attach(otherDirectory);
  const first = f.emit();
  try {
    while (!f.calls.prompts.length) await new Promise((resolve) => setImmediate(resolve));
    await other.event({ event: { type: 'session.idle', properties: { sessionID: 'other-root' } } });
    assert.equal(f.calls.gets.length, 1);
  } finally {
    release();
    await first;
  }
  await other.event({ event: { type: 'session.idle', properties: { sessionID: 'other-root' } } });
  assert.equal(f.calls.prompts.length, 1);
  assert.equal(JSON.parse(await readFile(f.loopFile, 'utf8')).session, 'root');
});

test('mission command selects mission agent and retains skill permissions', async (t) => {
  const f = await fixture(t);
  const config = { permission: { skill: { '*': 'ask', research: 'allow' } } };
  await f.plugin.config(config);
  assert.equal(config.command.mission.agent, 'mission');
  assert.match(config.command.mission.template, /\$ARGUMENTS/);
  assert.deepEqual(config.permission.skill, { '*': 'ask', research: 'allow', mission: 'deny' });
});

test('first root idle binds session and preserves the actual model and variant', async (t) => {
  const f = await fixture(t, { loop: { mode: 'afk', max_rounds: 7 } });
  await f.emit();
  const binding = JSON.parse(await readFile(f.loopFile, 'utf8'));
  assert.equal(binding.session, 'root');
  assert.equal(binding.agent, 'mission');
  assert.equal(binding.ledger, f.ledgerFile);
  assert.equal(binding.mode, 'afk');
  assert.equal(binding.max_rounds, 7);
  assert.deepEqual(binding.model, { providerID: 'profile-provider', modelID: 'selected-model' });
  assert.equal(binding.variant, 'high');
  assert.equal(f.calls.prompts[0].body.agent, 'mission');
  assert.deepEqual(f.calls.prompts[0].body.model, binding.model);
  assert.equal(f.calls.prompts[0].body.variant, 'high');
  assert.match(f.calls.prompts[0].body.parts[0].text, /one ready batch/);
  assert.match(f.calls.prompts[0].body.parts[0].text, /configured judge/);
  assert.match(f.calls.prompts[0].body.parts[0].text, /Progress: <new evidence pointer>/);
  assert.match(f.calls.prompts[0].body.parts[0].text, /Final outcome audit — evidence: <check> → verified/);
});

test('continuation uses persisted model even if message selection changes', async (t) => {
  const f = await fixture(t, { loop: { session: 'root', model: { providerID: 'chosen', modelID: 'economy' }, variant: 'balanced' } });
  await f.emit();
  assert.equal(f.calls.messages, 1);
  assert.deepEqual(f.calls.prompts[0].body.model, { providerID: 'chosen', modelID: 'economy' });
  assert.equal(f.calls.prompts[0].body.variant, 'balanced');
});

test('latest assistant model wins; parent user supplies absent assistant variant', async (t) => {
  const messages = [
    { info: { ...defaultMessages[1].info, id: 'msg_new_assistant', providerID: 'new', modelID: 'cheap', variant: undefined,
      parentID: 'msg_new_user', time: { created: 20, completed: 21 } } },
    { info: { ...defaultMessages[1].info, providerID: 'old', modelID: 'expensive' } },
    { info: { ...defaultMessages[0].info, id: 'msg_new_user', model: { variant: 'medium' }, time: { created: 19 } } },
  ];
  const f = await fixture(t, { messages });
  await f.emit();
  assert.deepEqual(f.calls.prompts[0].body.model, { providerID: 'new', modelID: 'cheap' });
  assert.equal(f.calls.prompts[0].body.variant, 'medium');
});

test('child session never binds, resumes, or removes the loop', async (t) => {
  const f = await fixture(t, { parentID: 'parent', ledger: verifiedAudit });
  const initial = await readFile(f.loopFile, 'utf8');
  await f.emit();
  assert.equal(await readFile(f.loopFile, 'utf8'), initial);
  assert.equal(f.calls.messages, 0);
  assert.equal(f.calls.prompts.length, 0);
  assert.equal(f.calls.notifications.length, 0);
});

test('bound loop ignores other root sessions and unrelated events', async (t) => {
  const f = await fixture(t, { loop: { session: 'owner' } });
  await f.emit();
  await f.emit('owner', 'message.updated');
  assert.equal(f.calls.prompts.length, 0);
  assert.equal(f.calls.messages, 0);
});

test('missing execution metadata leaves the loop without choosing a default', async (t) => {
  const f = await fixture(t, { messages: [defaultMessages[0],
    { info: { ...defaultMessages[1].info, providerID: undefined, modelID: undefined } }] });
  await f.emit();
  assert.equal(f.calls.prompts.length, 0);
  assert.equal(await f.exists(), true);
  assert.match(f.calls.logs[0].message, /without the initiating model/);
  assert.equal(JSON.parse(await readFile(f.loopFile, 'utf8')).session, undefined);
});

test('legacy ledger configuration still binds and resumes', async (t) => {
  const f = await fixture(t, { legacy: true, loop: 'ledger: ledger.md\nmax_rounds: 3\n' });
  await f.emit();
  const loop = JSON.parse(await readFile(f.loopFile, 'utf8'));
  assert.equal(loop.max_rounds, 3);
  assert.equal(loop.session, 'root');
  assert.equal(f.calls.prompts.length, 1);
});

test('new mission state takes precedence over a legacy loop', async (t) => {
  const f = await fixture(t);
  const legacy = JSON.stringify({ ledger: 'missing-ledger.md', session: 'old-owner' });
  await writeFile(path.join(f.directory, '.loop'), legacy);
  await f.emit();
  assert.equal(f.calls.prompts.length, 1);
  assert.equal(await readFile(path.join(f.directory, '.loop'), 'utf8'), legacy);
});

test('an inactive shared-state pointer does not reactivate a legacy loop', async (t) => {
  const f = await fixture(t, { external: true });
  await rm(f.loopFile);
  await writeFile(path.join(f.directory, '.loop'), JSON.stringify({ ledger: f.ledgerFile }));
  await f.emit();
  assert.equal(f.calls.gets.length, 0);
  assert.equal(f.calls.prompts.length, 0);
  assert.equal(f.calls.logs.length, 0);
});

test('verified completion removes the loop and notifies without prompting', async (t) => {
  const f = await fixture(t, { ledger: '- [x] First batch — evidence: test command → 12 passed\n' + verifiedAudit });
  await f.emit();
  assert.equal(await f.exists(), false);
  assert.equal(f.calls.prompts.length, 0);
  assert.equal(f.calls.notifications.length, 1);
  assert.match(JSON.stringify(f.calls.notifications), /mission done/);
});

test('an uppercase audit tick and checked nested task satisfy the completion gate', async (t) => {
  const f = await fixture(t, { ledger: '- [x] Export — evidence: report → pass\n' +
    '  - [X] Check CSV escaping — evidence: npm test → pass\n' + verifiedAudit.replace('[x]', '[X]') });
  await f.emit();
  assert.equal(await f.exists(), false);
  assert.equal(f.calls.prompts.length, 0);
  assert.match(JSON.stringify(f.calls.notifications), /mission done/);
});

test('unchecked evidence remains incomplete', async (t) => {
  const f = await fixture(t, { ledger: '- [x] First batch\n' + verifiedAudit });
  await f.emit();
  assert.equal(await f.exists(), true);
  assert.equal(f.calls.prompts.length, 1);
});

for (const [name, ledger] of [
  ['only headings', '# Ledger\n## Final outcome audit\n'],
  ['completed tasks with no audit', '- [x] First batch — evidence: test command → 12 passed\n'],
  ['a failed audit', '- [x] Final outcome audit — evidence: replay acceptance cases → FAIL\n'],
  ['an audit with a blank check', '- [x] Final outcome audit — evidence:    → verified\n'],
  ['an audit with the template placeholder', '- [x] Final outcome audit — evidence: <check> → verified\n'],
  ['an audit example in a code fence', '~~~markdown\n' + verifiedAudit + '~~~\n'],
  ['an open task alongside a verified audit', '- [ ] Run export check\n' + verifiedAudit],
  ['an open nested task alongside a verified audit', '- [x] Export — evidence: report → pass\n  - [ ] Check CSV escaping\n' + verifiedAudit],
  ['a failed task alongside a verified audit', '- [x] Run export check — evidence: npm test → FAIL\n' + verifiedAudit],
]) {
  test(`ledger with ${name} stays incomplete`, async (t) => {
    const f = await fixture(t, { external: true, ledger });
    await f.emit();
    assert.equal(await f.exists(), true);
    assert.equal(f.calls.prompts.length, 1);
    assert.equal(f.calls.notifications.length, 0);
  });
}

test('BLOCKED terminates the whole mission', async (t) => {
  const f = await fixture(t, { ledger: '- [ ] First batch\nBLOCKED: First batch — owner approval needed\n' });
  await f.emit();
  assert.equal(await f.exists(), false);
  assert.equal(f.calls.prompts.length, 0);
  assert.match(JSON.stringify(f.calls.notifications), /mission blocked/);
});

test('round cap still stops continuation', async (t) => {
  const f = await fixture(t, { loop: { max_rounds: 1 } });
  await f.emit();
  await f.emit();
  assert.equal(f.calls.prompts.length, 1);
  assert.equal(await f.exists(), false);
  assert.match(JSON.stringify(f.calls.notifications), /mission round cap/);
});

test('two unchanged rounds still stop for no progress', async (t) => {
  const f = await fixture(t);
  await f.emit();
  await f.emit();
  await f.emit();
  assert.equal(f.calls.prompts.length, 2);
  assert.equal(await f.exists(), false);
  assert.match(JSON.stringify(f.calls.notifications), /mission no progress/);
});

test('verified progress resets the stalled-round count', async (t) => {
  const f = await fixture(t);
  await f.emit();
  await f.emit();
  await writeFile(f.ledgerFile, '- [x] First batch — evidence: test → pass\n- [ ] Second batch\n');
  await f.emit();
  assert.equal(f.calls.prompts.length, 3);
  assert.equal(await f.exists(), true);
});

test('new evidence advances a legacy loop across reloads without a task tick and respects the cap', async (t) => {
  const pending = '- [ ] Diagnose export failure\n- [ ] Final outcome audit\n';
  const reproduction = 'reports/repro-at-abc123.md';
  const reducedCase = 'fixtures/minimal-export.csv';
  const f = await fixture(t, {
    ledger: pending,
    loop: { session: 'root', max_rounds: 4, state: { rounds: 2, previous: 0, stalled: 1 } },
  });
  await writeFile(f.ledgerFile, pending + `Progress: ${reproduction}\n`);
  await f.emit();
  assert.deepEqual(JSON.parse(await readFile(f.loopFile, 'utf8')).state,
    { rounds: 3, previous: 0, stalled: 0, evidence: [reproduction] });
  await f.restart();
  await writeFile(f.ledgerFile, pending + `Progress: ${reducedCase}\n`);
  await f.emit();
  assert.deepEqual(JSON.parse(await readFile(f.loopFile, 'utf8')).state,
    { rounds: 4, previous: 0, stalled: 0, evidence: [reproduction, reducedCase] });
  await writeFile(f.ledgerFile, pending + 'Progress: reports/fix-at-def456.md\n');
  await f.emit();
  assert.equal(f.calls.prompts.length, 2);
  assert.equal(await f.exists(), false);
  assert.match(JSON.stringify(f.calls.notifications), /mission round cap/);
});

test('timestamps, prose, fenced examples and repeated evidence do not keep a stalled loop alive', async (t) => {
  const pending = '- [ ] Diagnose export failure\n- [ ] Final outcome audit\n';
  const evidence = 'Progress: reports/repro-at-abc123.md';
  const f = await fixture(t, { ledger: pending + evidence + '\n' });
  await f.emit();
  await writeFile(f.ledgerFile, pending + 'Updated: 07:00\nCheckpoint: checking logs\n');
  await f.emit();
  await f.restart();
  await writeFile(f.ledgerFile, pending + 'Updated: 08:00\nCheckpoint: still looking\n' +
    evidence + '  \n' + evidence + '\n```text\nProgress: example.md\n```\n');
  await f.emit();
  assert.equal(f.calls.prompts.length, 2);
  assert.equal(await f.exists(), false);
  assert.match(JSON.stringify(f.calls.notifications), /mission no progress/);
});

test('overlapping idle events schedule only one continuation', async (t) => {
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  const f = await fixture(t, { holdPrompt: held, autoComplete: false });
  const first = f.emit();
  while (!f.calls.prompts.length) await new Promise((resolve) => setImmediate(resolve));
  await f.emit();
  release();
  await first;
  assert.equal(f.calls.prompts.length, 1);
});

for (const throwPromptError of [false, true]) {
  test(`a ${throwPromptError ? 'thrown' : 'returned'} admission error is surfaced once and pauses without consuming a round`, async (t) => {
    const state = { rounds: 1, previous: 0, stalled: 0 };
    const f = await fixture(t, {
      external: true, loop: { max_rounds: 2, state },
      promptError: new Error('response lost after submission'), throwPromptError,
    });
    await f.emit();
    await f.emit();
    await f.restart();
    await f.emit();
    const persisted = JSON.parse(await readFile(f.loopFile, 'utf8'));
    assert.deepEqual(persisted.state, state);
    assert.equal(persisted.admissionFailed, true);
    assert.equal(persisted.session, 'root');
    assert.equal(await readlink(f.pointerFile), f.loopFile);
    assert.equal(f.calls.prompts.length, 1);
    assert.equal(f.calls.logs.length, 1);
    assert.match(f.calls.logs[0].message, /response lost after submission/);
    assert.match(f.calls.logs[0].message, /--resume-reconciled/);
    assert.equal(f.calls.notifications.length, 1);
    assert.match(JSON.stringify(f.calls.notifications), /mission admission failed/);
  });
}


test('unrelated root cannot claim an unbound loop and logs once', async (t) => {
  const f = await fixture(t, { invoke: false });
  const initial = await readFile(f.loopFile, 'utf8');
  await f.emit();
  await f.emit();
  assert.equal(await readFile(f.loopFile, 'utf8'), initial);
  assert.equal(f.calls.prompts.length, 0);
  assert.equal(f.calls.notifications.length, 0);
  assert.equal(f.calls.logs.length, 1);
  assert.equal(f.calls.logs[0].level, 'warn');
  assert.match(f.calls.logs[0].message, /requires an explicit \/mission command/);
});

test('unrelated root cannot remove a completed unbound loop', async (t) => {
  const f = await fixture(t, { ledger: verifiedAudit, invoke: false });
  const initial = await readFile(f.loopFile, 'utf8');
  await f.emit();
  assert.equal(await readFile(f.loopFile, 'utf8'), initial);
  assert.equal(f.calls.prompts.length, 0);
  assert.equal(f.calls.notifications.length, 0);
});

test('bound legacy loop resumes even when the last assistant used build', async (t) => {
  const f = await fixture(t, { loop: { session: 'root' }, messages: [defaultMessages[0],
    { info: { ...defaultMessages[1].info, agent: 'build', providerID: 'legacy', modelID: 'custom', variant: 'medium' } }] });
  await f.emit();
  assert.equal(f.calls.prompts.length, 1);
  assert.equal(f.calls.prompts[0].body.agent, 'mission');
  assert.deepEqual(f.calls.prompts[0].body.model, { providerID: 'legacy', modelID: 'custom' });
  assert.equal(f.calls.prompts[0].body.variant, 'medium');
});


test('round cap persists across plugin reloads', async (t) => {
  const f = await fixture(t, { loop: { max_rounds: 1 } });
  await f.emit();
  assert.deepEqual(JSON.parse(await readFile(f.loopFile, 'utf8')).state, { rounds: 1, previous: 0, stalled: 0 });
  await f.restart();
  await f.emit();
  assert.equal(f.calls.prompts.length, 1);
  assert.equal(await f.exists(), false);
  assert.match(JSON.stringify(f.calls.notifications), /mission round cap/);
});

test('no-progress state persists across plugin reloads', async (t) => {
  const f = await fixture(t);
  await f.emit();
  await f.restart();
  await f.emit();
  assert.deepEqual(JSON.parse(await readFile(f.loopFile, 'utf8')).state, { rounds: 2, previous: 0, stalled: 1 });
  await f.restart();
  await f.emit();
  assert.equal(f.calls.prompts.length, 2);
  assert.equal(await f.exists(), false);
  assert.match(JSON.stringify(f.calls.notifications), /mission no progress/);
});

test('different root sessions cannot schedule the same loop concurrently', async (t) => {
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  const f = await fixture(t, { holdPrompt: held });
  const first = f.emit();
  while (!f.calls.prompts.length) await new Promise((resolve) => setImmediate(resolve));
  await f.emit('other-root');
  assert.equal(f.calls.gets.length, 1);
  release();
  await first;
  assert.equal(f.calls.prompts.length, 1);
  assert.equal(JSON.parse(await readFile(f.loopFile, 'utf8')).session, 'root');
});

for (const [name, ledger] of [['pending', '- [ ] First batch\n'], ['completed', verifiedAudit]]) {
  test(`replacement loop is preserved while checking ownership of an old ${name} loop`, async (t) => {
    let release;
    const held = new Promise((resolve) => { release = resolve; });
    const f = await fixture(t, { ledger, holdMessages: held });
    const first = f.emit();
    while (!f.calls.messages) await new Promise((resolve) => setImmediate(resolve));
    const replacement = JSON.stringify({ ledger: 'other-ledger.md', session: 'new-owner', max_rounds: 8 });
    await writeFile(f.loopFile, replacement);
    release();
    await first;
    assert.equal(await readFile(f.loopFile, 'utf8'), replacement);
    assert.equal(f.calls.prompts.length, 0);
    assert.equal(f.calls.notifications.length, 0);
  });
}

for (const promptError of [undefined, new Error('response lost')]) {
  test(`replacement loop is preserved after ${promptError ? 'failed' : 'successful'} asynchronous prompt admission`, async (t) => {
    let release;
    const held = new Promise((resolve) => { release = resolve; });
    const f = await fixture(t, { holdPrompt: held, promptError });
    const first = f.emit();
    while (!f.calls.prompts.length) await new Promise((resolve) => setImmediate(resolve));
    const replacement = JSON.stringify({ ledger: 'new-ledger.md', session: 'replacement', max_rounds: 4 });
    await writeFile(f.loopFile, replacement);
    release();
    await first;
    assert.equal(await readFile(f.loopFile, 'utf8'), replacement);
    assert.equal(f.calls.notifications.length, 0);
  });
}

test('invalid persisted counters cannot bypass the round cap', async (t) => {
  const f = await fixture(t, { loop: { session: 'root', state: { rounds: -1, previous: null, stalled: 0 } } });
  await f.emit();
  assert.equal(f.calls.prompts.length, 0);
  assert.equal(await f.exists(), true);
  assert.match(f.calls.logs[0].message, /invalid round or progress counters/);
});


test('BLOCKED none placeholder does not stop pending work', async (t) => {
  const f = await fixture(t, { ledger: '- [ ] Final audit\n\nBLOCKED: none.\n' });
  await f.emit();
  assert.equal(await f.exists(), true);
  assert.equal(f.calls.prompts.length, 1);
  assert.equal(f.calls.notifications.length, 0);
});

for (const argument of ['help', '--help', '-h']) {
  test(`mission ${argument} leaves an active loop untouched and does not resume it`, async (t) => {
    const f = await fixture(t, { loop: { session: 'root' } });
    const before = await readFile(f.loopFile, 'utf8');
    const output = { parts: [] };
    const parts = output.parts;
    await f.plugin['command.execute.before']({ command: 'mission', sessionID: 'root', arguments: argument }, output);
    assert.equal(output.parts, parts);
    await f.emit();
    assert.equal(await readFile(f.loopFile, 'utf8'), before);
    assert.equal(f.calls.prompts.length, 0);
    assert.equal(f.calls.notifications.length, 0);
    assert.ok(output.parts.some((part) => part.text.includes('HELP.md')));
  });
}

test('a later mission command clears the help-only idle suppression', async (t) => {
  const f = await fixture(t, { loop: { session: 'root' } });
  await f.plugin['command.execute.before']({ command: 'mission', sessionID: 'root', arguments: 'help' }, { parts: [] });
  f.complete(await f.runCommand());
  await f.emit();
  assert.equal(f.calls.prompts.length, 1);
});

test('a repeated idle after reload leaves the completed turn and counters untouched', async (t) => {
  const f = await fixture(t, { autoComplete: false });
  await f.emit();
  const snapshot = await readFile(f.loopFile, 'utf8');
  await f.emit();
  await f.restart();
  f.history.get('root').push({ info: { ...defaultMessages[1].info, id: 'msg_another_assistant',
    time: { created: 4, completed: 5 } }, parts: [] });
  await f.emit();
  assert.equal(f.calls.prompts.length, 1);
  assert.equal(await readFile(f.loopFile, 'utf8'), snapshot);
  assert.deepEqual(JSON.parse(snapshot).state, { rounds: 1, previous: 0, stalled: 0 });
  assert.equal(f.calls.logs.length, 0);
});

test('a duplicate idle waits to warn about an unfinished dispatch until the owner is idle', async (t) => {
  const f = await fixture(t, { autoComplete: false });
  await f.emit();
  f.complete(f.calls.prompts[0].body.parts, 'root', { answer: false });
  f.statuses.root = { type: 'busy' };
  await f.emit();
  assert.equal(f.calls.logs.length, 0);
  delete f.statuses.root;
  await f.emit();
  await f.emit();
  assert.equal(f.calls.prompts.length, 1);
  assert.equal(f.calls.logs.length, 1);
  assert.match(f.calls.logs[0].message, /needs confirmation/);
});

test('an idle from a completed continuation is drained after the admission response', async (t) => {
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  const f = await fixture(t, { holdPrompt: held, autoComplete: false });
  const first = f.emit();
  try {
    while (!f.calls.prompts.length) await new Promise((resolve) => setImmediate(resolve));
    const reservation = JSON.parse(await readFile(f.loopFile, 'utf8'));
    assert.equal(reservation.dispatch.token, f.calls.prompts[0].body.parts[0].metadata.missionDispatch);
    assert.equal(reservation.dispatch.nextState.rounds, 1);
    assert.equal(reservation.state, undefined);
    f.complete(f.calls.prompts[0].body.parts);
    await f.emit();
    await f.emit();
    assert.equal(f.calls.prompts.length, 1);
  } finally {
    release();
    await first;
  }
  assert.equal(f.calls.prompts.length, 2);
  const state = JSON.parse(await readFile(f.loopFile, 'utf8'));
  assert.equal(state.state.rounds, 2);
  assert.notEqual(state.dispatch.token, f.calls.prompts[0].body.parts[0].metadata.missionDispatch);
});

for (const historyType of ['missing', 'unanswered', 'tool calls', 'foreign completion']) {
  test(`an interrupted reservation with ${historyType} history is never retried on idle or /mission`, async (t) => {
    const state = { rounds: 1, previous: 0, stalled: 0 };
    const dispatch = { token: 'reserved-token', nextState: { ...state, rounds: 2 } };
    const f = await fixture(t, { loop: { session: 'root', state, dispatch, lastTurn: 'msg_user_1' } });
    if (historyType !== 'missing') {
      const token = historyType === 'foreign completion' ? 'other-token' : dispatch.token;
      f.complete([{ type: 'text', synthetic: true, metadata: { missionDispatch: token } }], 'root',
        { answer: historyType !== 'unanswered', finish: historyType === 'tool calls' ? 'tool-calls' : 'stop' });
    }
    const snapshot = await readFile(f.loopFile, 'utf8');
    await f.restart();
    await f.emit();
    await f.emit();
    await assert.rejects(f.runCommand(), /reconcile its workers/);
    assert.equal(f.calls.prompts.length, 0);
    assert.equal(f.calls.logs.length, 1);
    assert.equal(await readFile(f.loopFile, 'utf8'), snapshot);
  });
}

test('a matching completed prompt recovers a reserved round after reload, including a long tool turn', async (t) => {
  const state = { rounds: 1, previous: 0, stalled: 0 };
  const dispatch = { token: 'reserved-token', nextState: { ...state, rounds: 2 } };
  const f = await fixture(t, { loop: { session: 'root', state, dispatch, lastTurn: 'msg_user_1' }, autoComplete: false });
  const history = f.complete([{ type: 'text', synthetic: true, metadata: { missionDispatch: dispatch.token } }]);
  const initialAssistant = history.pop();
  for (let step = 0; step < 22; step++) {
    const created = 120 + step * 2;
    history.push({ info: { ...initialAssistant.info, id: `msg_tool_step_${step}`, finish: 'tool-calls',
      time: { created, completed: created + 1 } }, parts: [] });
  }
  await f.restart();
  await f.emit();
  assert.equal(f.calls.prompts.length, 0);
  history.push({ ...initialAssistant, info: { ...initialAssistant.info, time: { created: 200, completed: 201 } } });
  await f.emit();
  const persisted = JSON.parse(await readFile(f.loopFile, 'utf8'));
  assert.equal(f.calls.prompts.length, 1);
  assert.equal(persisted.state.rounds, 3);
  assert.equal(persisted.lastTurn, initialAssistant.info.parentID);
  assert.ok(f.calls.message.some(({ messageID }) => messageID === initialAssistant.info.parentID));
});

test('an owner command can finish after the confirmed dispatch has fallen out of the recent history', async (t) => {
  const f = await fixture(t, { autoComplete: false });
  await f.emit();
  const prior = JSON.parse(await readFile(f.loopFile, 'utf8')).dispatch;
  assert.equal(prior.nextState, undefined);
  f.complete(f.calls.prompts[0].body.parts);
  await f.restart();
  const history = f.complete(await f.runCommand());
  const final = history.pop();
  for (let step = 0; step < 22; step++) {
    history.push({ info: { ...final.info, id: `msg_command_step_${step}`, finish: 'tool-calls',
      time: { created: 300 + step, completed: 301 + step } }, parts: [] });
  }
  history.push({ ...final, info: { ...final.info, time: { created: 400, completed: 401 } } });
  assert.ok(!history.slice(-20).some((message) => message.parts.some((part) => part.metadata?.missionDispatch === prior.token)));
  await f.emit();
  assert.equal(f.calls.prompts.length, 2);
  assert.equal(f.calls.logs.length, 0);
  const state = JSON.parse(await readFile(f.loopFile, 'utf8'));
  assert.equal(state.state.rounds, 2);
  assert.equal(state.lastTurn, final.info.parentID);
});

for (const kind of ['aborted', 'compacted']) {
  test(`the owner can explicitly recover from ${kind} dispatch history without editing state`, async (t) => {
    const f = await fixture(t, { loop: { mode: 'afk' }, autoComplete: false });
    await f.emit();
    const history = f.complete(f.calls.prompts[0].body.parts, 'root', { finish: 'tool-calls' });
    if (kind === 'aborted') {
      history.at(-1).info.error = { name: 'MessageAbortedError', data: { message: 'aborted' } };
    } else {
      f.complete([{ type: 'text', synthetic: true, metadata: { compaction_continue: true }, text: 'Continue after compaction' }]);
    }
    const snapshot = await readFile(f.loopFile, 'utf8');
    await f.restart();
    await f.emit();
    await assert.rejects(f.runCommand(), /--afk --resume-reconciled/);
    const args = `--afk --resume-reconciled "${f.ledgerFile}"`;
    f.statuses.root = { type: 'busy' };
    await assert.rejects(f.runCommand('root', args), /still running/);
    f.statuses.root = { type: 'retry', attempt: 2, message: 'retrying', next: 300 };
    await assert.rejects(f.runCommand('root', args), /still running/);
    delete f.statuses.root;
    await assert.rejects(f.runCommand('root', `--resume-reconciled "${f.ledgerFile}"`), /--afk --resume-reconciled/);
    await assert.rejects(f.runCommand('root', '--afk --resume-reconciled "/different/ledger.md"'), /--afk --resume-reconciled/);
    await assert.rejects(f.runCommand('fresh-root', args), /belongs to session root/);
    assert.equal(f.calls.prompts.length, 1);
    assert.equal(await readFile(f.loopFile, 'utf8'), snapshot);
    const parts = await f.runCommand('root', args);
    assert.match(parts[0].text, /outstanding work/);
    f.complete(parts);
    await f.emit();
    assert.equal(f.calls.prompts.length, 2);
    assert.equal(JSON.parse(await readFile(f.loopFile, 'utf8')).state.rounds, 2);
  });
}

test('only the current explicit command turn can bind an unowned ledger', async (t) => {
  const f = await fixture(t, { external: true, invoke: false });
  const old = await f.runCommand('old-root');
  f.complete(old, 'old-root');
  const current = await f.runCommand();
  await f.emit('old-root');
  await f.emit();
  assert.equal(f.calls.prompts.length, 0);
  assert.equal(JSON.parse(await readFile(f.loopFile, 'utf8')).session, undefined);
  f.complete(current);
  await f.emit();
  assert.equal(f.calls.prompts.length, 1);
  assert.equal(JSON.parse(await readFile(f.loopFile, 'utf8')).session, 'root');
});

test('a fresh owner gets recovery guidance and cannot take over by naming the ledger', async (t) => {
  const f = await fixture(t, { external: true });
  await f.emit();
  const snapshot = await readFile(f.loopFile, 'utf8');
  await f.restart();
  await f.emit('fresh-root');
  await f.emit('fresh-root');
  await assert.rejects(f.runCommand('fresh-root'), /belongs to session root/);
  assert.equal(f.calls.logs.length, 1);
  assert.match(f.calls.logs[0].message, /Reopen that session.*reconcile its work and stop its loop/);
  assert.equal(await readFile(f.loopFile, 'utf8'), snapshot);
  assert.equal(f.calls.prompts.length, 1);
});

test('recovery of an unbound ledger points to the working initial command in its recorded mode', async (t) => {
  const f = await fixture(t, { invoke: false, loop: { mode: 'afk' } });
  const snapshot = await readFile(f.loopFile, 'utf8');
  await assert.rejects(f.runCommand('root', `--afk --resume-reconciled "${f.ledgerFile}"`), (error) => {
    assert.ok(error.message.includes(`Run /mission --afk "${f.ledgerFile}"`));
    assert.doesNotMatch(error.message, /--resume-reconciled/);
    return true;
  });
  assert.equal(await readFile(f.loopFile, 'utf8'), snapshot);
  f.complete(await f.runCommand('root', `--afk "${f.ledgerFile}"`));
  await f.emit();
  assert.equal(JSON.parse(await readFile(f.loopFile, 'utf8')).session, 'root');
  assert.equal(f.calls.prompts.length, 1);
});

test('explicit recovery counts a verified dispatch despite its admission error and enforces the round cap', async (t) => {
  const f = await fixture(t, { loop: { max_rounds: 1 }, promptError: new Error('response lost') });
  await f.emit();
  f.complete(f.calls.prompts[0].body.parts);
  await f.restart();
  await f.emit();
  assert.equal(f.calls.prompts.length, 1);
  f.complete(await f.runCommand('root', `--resume-reconciled "${f.ledgerFile}"`));
  await f.emit();
  assert.equal(f.calls.prompts.length, 1);
  assert.equal(await f.exists(), false);
  assert.match(JSON.stringify(f.calls.notifications), /mission round cap/);
});

test('manual recovery in the owner keeps the last turn deduplicated and clears the failed dispatch only after a new explicit turn', async (t) => {
  const loop = { session: 'root', admissionFailed: true, lastTurn: 'msg_user_1',
    state: { rounds: 1, previous: 0, stalled: 0 },
    dispatch: { token: 'uncertain', nextState: { rounds: 2, previous: 0, stalled: 0 } } };
  const f = await fixture(t, { loop });
  f.complete([{ type: 'text', synthetic: true, metadata: { missionDispatch: loop.dispatch.token } }], 'root', { finish: 'tool-calls' });
  await assert.rejects(f.runCommand(), /reconcile its workers/);
  const snapshot = await readFile(f.loopFile, 'utf8');
  const parts = await f.runCommand('root', `--resume-reconciled "${f.ledgerFile}"`);
  await f.emit();
  assert.equal(f.calls.prompts.length, 0);
  assert.equal(await readFile(f.loopFile, 'utf8'), snapshot);
  f.complete(parts);
  await f.emit();
  assert.equal(f.calls.prompts.length, 1);
  const state = JSON.parse(await readFile(f.loopFile, 'utf8'));
  assert.equal(state.state.rounds, 2);
  assert.equal(state.admissionFailed, undefined);
  assert.notEqual(state.dispatch.token, loop.dispatch.token);
});

test('a synthetic compaction turn during explicit recovery cannot clear the pause', async (t) => {
  const loop = { session: 'root', admissionFailed: true, lastTurn: 'msg_user_1', dispatch: { token: 'uncertain' } };
  const f = await fixture(t, { loop });
  const args = `--resume-reconciled "${f.ledgerFile}"`;
  const snapshot = await readFile(f.loopFile, 'utf8');
  f.complete(await f.runCommand('root', args), 'root', { finish: 'tool-calls' });
  f.complete([{ type: 'text', synthetic: true, metadata: { compaction_continue: true } }]);
  await f.emit();
  await f.emit();
  assert.equal(f.calls.prompts.length, 0);
  assert.equal(await readFile(f.loopFile, 'utf8'), snapshot);
  assert.equal(f.calls.logs.length, 1);
  assert.match(f.calls.logs[0].message, /--resume-reconciled/);
  f.complete(await f.runCommand('root', args));
  await f.emit();
  assert.equal(f.calls.prompts.length, 1);
});

test('a reload during recovery keeps the pause and the owner can issue a new recovery command', async (t) => {
  const loop = { session: 'root', admissionFailed: true, lastTurn: 'msg_user_1', dispatch: { token: 'uncertain' } };
  const f = await fixture(t, { loop });
  const args = `--resume-reconciled "${f.ledgerFile}"`;
  const snapshot = await readFile(f.loopFile, 'utf8');
  const abandoned = await f.runCommand('root', args);
  await f.restart();
  f.complete(abandoned);
  await f.emit();
  assert.equal(f.calls.prompts.length, 0);
  assert.equal(await readFile(f.loopFile, 'utf8'), snapshot);
  f.complete(await f.runCommand('root', args));
  await f.emit();
  assert.equal(f.calls.prompts.length, 1);
});

test('replayed help idle keeps a bound mission untouched', async (t) => {
  const f = await fixture(t, { loop: { session: 'root' } });
  const before = await readFile(f.loopFile, 'utf8');
  f.complete(await f.runCommand('root', 'help'));
  await f.emit();
  await f.restart();
  await f.emit();
  assert.equal(await readFile(f.loopFile, 'utf8'), before);
  assert.equal(f.calls.prompts.length, 0);
});

test('atomic replacement publishes only complete state and preserves the checkout link and file mode', async (t) => {
  const writes = [];
  const f = await fixture(t, { external: true, beforeRename: async (temp, dest) => {
    writes.push({ temp, dest, before: JSON.parse(await readFile(dest, 'utf8')), next: JSON.parse(await readFile(temp, 'utf8')) });
  } });
  await chmod(f.loopFile, 0o640);
  await f.emit();
  assert.equal(writes.length, 2);
  assert.equal(writes[0].before.session, undefined);
  assert.equal(writes[0].next.dispatch.nextState.rounds, 1);
  assert.deepEqual(writes[1].before, writes[0].next);
  assert.equal(writes[1].next.state.rounds, 1);
  assert.ok(writes.every(({ temp, dest }) => path.dirname(temp) === path.dirname(dest) && dest === f.loopFile));
  assert.equal((await stat(f.loopFile)).mode & 0o777, 0o640);
  assert.equal(await readlink(f.pointerFile), f.loopFile);
  assert.equal((await readdir(path.dirname(f.loopFile))).some((name) => name.endsWith('.tmp')), false);
});

test('a failed atomic replacement leaves old state readable and sends no prompt', async (t) => {
  const f = await fixture(t, { beforeRename: async () => { throw new Error('rename unavailable'); } });
  const before = await readFile(f.loopFile, 'utf8');
  await f.emit();
  assert.equal(await readFile(f.loopFile, 'utf8'), before);
  assert.equal(f.calls.prompts.length, 0);
  assert.match(f.calls.logs[0].message, /rename unavailable/);
  assert.equal((await readdir(f.directory)).some((name) => name.endsWith('.tmp')), false);
});
