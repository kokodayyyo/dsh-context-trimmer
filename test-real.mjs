/**
 * Regression against the REAL harness modules.
 *
 * `test-synthetic.mjs` proves the plugin's own logic is self-consistent; it
 * cannot prove that what the plugin writes is legal for the installed DSH. This
 * file closes that gap the only honest way: it drives the plugin against a real
 * `@deepseek-ai/dsh-session` Session and then asks the real format decoder and
 * `restoreReleasedV4Artifact` whether the session would open again.
 *
 * The DSH packages are not vendored in this repo, so the test is opt-in:
 *
 *   DSH_MODULES=C:\path\to\node_modules node test-real.mjs
 *
 * (any directory that contains `@deepseek-ai/dsh-session` and
 * `@deepseek-ai/dsh-session-format-v3-to-v4` will do). Without it the test
 * prints SKIP and exits 0 so `npm test` stays green on a bare checkout.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const HERE = path.dirname(fileURLToPath(import.meta.url));
// Keep real-module tests away from the user's actual notes folder/state file.
const TEST_HOME_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'ctr-real-'));
process.env.DSH_HOME = TEST_HOME_ROOT;

function candidates() {
  const list = [];
  if (process.env.DSH_MODULES) list.push(process.env.DSH_MODULES);
  list.push(path.join(HERE, 'node_modules'));
  // The reviewer/extractor runtime, when this checkout is being verified locally.
  list.push(path.join(process.env.TEMP || '/tmp', 'dsh-review2', 'rt', 'node_modules'));
  return list;
}

function findModules() {
  for (const root of candidates()) {
    const session = path.join(root, '@deepseek-ai', 'dsh-session', 'lib', 'index.js');
    const format = path.join(root, '@deepseek-ai', 'dsh-session-format-v3-to-v4', 'lib', 'index.js');
    if (!fs.existsSync(session) || !fs.existsSync(format)) continue;
    // 0.3 moved `Session` out of `dsh-session` into the store; the store's
    // `Session.fromData` needs an in-memory data object from `dsh-session-data`.
    const store = path.join(root, '@deepseek-ai', 'dsh-session-store', 'lib', 'index.js');
    const data = path.join(root, '@deepseek-ai', 'dsh-session-data', 'lib', 'index.js');
    return {
      root,
      session,
      format,
      store: fs.existsSync(store) ? store : null,
      data: fs.existsSync(data) ? data : null,
    };
  }
  return null;
}

const found = findModules();
if (!found) {
  console.log('SKIP  real-harness regression: DSH modules not found.');
  console.log('      set DSH_MODULES to a node_modules directory that contains');
  console.log('      @deepseek-ai/dsh-session and @deepseek-ai/dsh-session-format-v3-to-v4');
  process.exit(0);
}

const dsh = await import(pathToFileURL(found.session).href);
const format = await import(pathToFileURL(found.format).href);
const store = found.store === null ? null : await import(pathToFileURL(found.store).href);
const sessionData = found.data === null ? null : await import(pathToFileURL(found.data).href);
const Session = (store && store.Session) || dsh.Session;
if (typeof Session !== 'function') {
  console.log('SKIP  real-harness regression: no Session export in this install.');
  process.exit(0);
}
console.log(`driver: ${typeof Session.create === 'function' ? '0.2 Session.create' : '0.3 Session.fromData'}`);
const { releasedV4SessionFormatCodec, restoreReleasedV4Artifact } = format;

// The real registry validates what a definition declares. Imported directly by
// path because a profile bundle cannot resolve `@deepseek-ai/dsh-tools`.
const toolsPath = path.join(found.root, '@deepseek-ai', 'dsh-tools', 'lib', 'index.js');
const tools = fs.existsSync(toolsPath) ? await import(pathToFileURL(toolsPath).href) : null;

const pluginMod = await import(pathToFileURL(path.join(HERE, 'index.js')).href);

const HEADER = {
  version: 4, id: 'real-test', createdAt: 1, isSeeded: false, delegationDepth: 0,
};

/** Would the harness open this log again? Returns null on success. */
function restoreError(events) {
  try {
    const rows = events.map((ev) => releasedV4SessionFormatCodec.encodeEvent(JSON.parse(JSON.stringify(ev))));
    restoreReleasedV4Artifact({ header: HEADER, inheritedEventCount: 0, events: rows }, dsh.KNOWN_SESSION_EVENT_TYPES);
    return null;
  } catch (error) {
    return error && error.message ? error.message : String(error);
  }
}

let n = 0;
const userId = () => `u${(n += 1)}`;
const asstId = () => `a${(n += 1)}`;

/**
 * A detached session for a chosen install.
 *
 * 0.2 built one with `Session.create(id, events)`. 0.3 removed that static and
 * split the parts: the store owns `Session.fromData`, and `dsh-session-data`
 * owns the writable in-memory data it replays.
 */
function makeSession(id, events = []) {
  if (typeof Session.create === 'function') return Session.create(id, events);
  if (sessionData === null) {
    throw new Error('0.3 install without @deepseek-ai/dsh-session-data: cannot build a session');
  }
  const data = new sessionData.ArraySessionData(
    { header: { ...HEADER, id }, events: [...events], inheritedEventCount: 0 },
    // `Session.requestHeader()` reads a projection state off the data service and
    // throws without one; `headerRoute` would then swallow it and write
    // provider/model "unknown". This stub keeps the ROUTED path under test.
    {
      getState: (...args) => {
        const key = args[args.length - 1];
        return key === 'requestHeader'
          ? { value: { config: { provider: 'deepseek', model: 'deepseek-v3' } }, meta: {} }
          : undefined;
      },
      getStates: () => new Map(),
    },
  );
  return Session.fromData(data, { mode: 'create' });
}

function buildSession() {
  const session = makeSession('real-test');
  session.append('turn/start', { turn: 1 });
  session.append('step/start', { turn: 1, step: 1 });
  session.append('system/message', {
    turn: 1, step: 1,
    message: { id: 'sys', role: 'system', content: [{ type: 'text', text: 'S' }], source: { kind: 'system-prompt' } },
  }, { surfaceOp: 'append' });
  session.append('user/message', {
    id: userId(), role: 'user', content: [{ type: 'text', text: 'Q1 question with enough context to summarize' }], source: { kind: 'user' },
  }, { surfaceOp: 'append' });
  session.append('assistant/message', {
    turn: 1, step: 1, stream: [],
    message: {
      id: asstId(), role: 'assistant',
      content: [{ type: 'text', text: 'reading the target file and its neighbours' }, { type: 'tool-call', id: 'c1', name: 'read', arguments: '{}' }],
      source: { kind: 'model', provider: 'p', model: 'm' },
    },
  }, { surfaceOp: 'append' });
  session.append('tool/call', { turn: 1, step: 1, callId: 'c1', name: 'read', arguments: '{}' });
  session.append('tool/result', {
    turn: 1, step: 1,
    message: { id: 'r1', role: 'tool', toolCallId: 'c1', content: [{ type: 'text', text: 'FILE CONTENTS WITH ENOUGH DETAIL' }], source: { kind: 'tool', callId: 'c1' } },
  }, { surfaceOp: 'append' });
  session.append('assistant/message', {
    turn: 1, step: 1, stream: [],
    message: { id: asstId(), role: 'assistant', content: [{ type: 'text', text: 'A1 detailed answer' }], source: { kind: 'model', provider: 'p', model: 'm' } },
  }, { surfaceOp: 'append' });
  session.append('step/end', { turn: 1, step: 1 });
  session.append('turn/end', { turn: 1, reason: { kind: 'completed' } });
  session.append('turn/start', { turn: 2 });
  session.append('step/start', { turn: 2, step: 1 });
  session.append('user/message', {
    id: userId(), role: 'user', content: [{ type: 'text', text: 'Q2 follow-up question with enough detail' }], source: { kind: 'user' },
  }, { surfaceOp: 'append' });
  session.append('assistant/message', {
    turn: 2, step: 1, stream: [],
    message: { id: asstId(), role: 'assistant', content: [{ type: 'text', text: 'A2 detailed follow-up answer' }], source: { kind: 'model', provider: 'p', model: 'm' } },
  }, { surfaceOp: 'append' });
  session.append('step/end', { turn: 2, step: 1 });
  session.append('turn/end', { turn: 2, reason: { kind: 'completed' } });
  return session;
}

function harness(session, opts = {}) {
  let handler = null;
  const registered = [];
  const routes = new Map();
  const promptContexts = [];
  const scope = (extra) => ({
    ...extra,
    effect: (fn) => { const d = fn(); return typeof d === 'function' ? d : () => {}; },
  });
  const ctx = {
    get: (name) => {
      if (name === 'userQuestions') return opts.questions;
      if (name === 'tokenMeter') return opts.meter;
      return undefined;
    },
    effect: (fn) => { const d = fn(); return typeof d === 'function' ? d : () => {}; },
    sessions: { get: () => session },
    commands: { register: (def) => { handler = def.handler; return () => {}; } },
    inject: (deps, cb) => {
      if (!Array.isArray(deps)) return;
      if (deps.includes('tools')) {
        cb(scope({
          tools: {
            register: (def, options) => {
              registered.push({ def, options });
              return () => {};
            },
          },
        }));
      }
      if (deps.includes('connection')) {
        cb(scope({
          connection: {
            fetch: {
              register: (definition) => {
                routes.set(definition.path, definition);
                return () => { routes.delete(definition.path); };
              },
            },
          },
        }));
      }
      if (deps.includes('systemPrompt')) {
        cb(scope({
          systemPrompt: {
            context: (definition) => {
              promptContexts.push(definition);
              return () => {
                const index = promptContexts.indexOf(definition);
                if (index !== -1) promptContexts.splice(index, 1);
              };
            },
          },
        }));
      }
    },
  };
  pluginMod.apply(ctx);
  assert.ok(handler, 'the plugin must register a command handler');
  const invoke = (payload, commandId = 'cmd-real') => handler({
    agent: { id: session.id },
    commandId,
    rawInput: JSON.stringify(payload),
    attachments: [],
    signal: new AbortController().signal,
  });
  // The real command service appends `command/run` (with `args`) BEFORE the
  // handler; the switch is derived from exactly that row.
  const command = (payload) => {
    session.append('command/run', {
      commandId: `cmd-${session.seq}`,
      name: 'trim_context',
      args: JSON.stringify(payload),
      source: { kind: 'user' },
    });
    return invoke(payload);
  };
  return {
    invoke,
    command,
    registered,
    routes,
    promptContexts,
    tool: registered.find((t) => t.def.name === 'trim_context'),
    deleteTool: registered.find((t) => t.def.name === 'delete_turn'),
    compressTool: registered.find((t) => t.def.name === 'compress_turns'),
    noteTool: registered.find((t) => t.def.name === 'write_note'),
  };
}

/** Add one more finished turn so the model retention window leaves turn 1 usable. */
function appendClosedTurn(session, turn) {
  session.append('turn/start', { turn });
  session.append('step/start', { turn, step: 1 });
  session.append('user/message', {
    id: userId(), role: 'user', content: [{ type: 'text', text: `Q${turn} closed question` }], source: { kind: 'user' },
  }, { surfaceOp: 'append' });
  session.append('assistant/message', {
    turn, step: 1, stream: [],
    message: {
      id: asstId(), role: 'assistant', content: [{ type: 'text', text: `A${turn} closed answer` }],
      source: { kind: 'model', provider: 'p', model: 'm' },
    },
  }, { surfaceOp: 'append' });
  session.append('step/end', { turn, step: 1 });
  session.append('turn/end', { turn, reason: { kind: 'completed' } });
}

const results = [];
async function test(name, fn) {
  try {
    await fn();
    results.push(true);
    console.log(`ok   ${name}`);
  } catch (error) {
    results.push(false);
    console.error(`FAIL ${name}\n     ${error && error.message ? error.message : error}`);
  }
}

await test('the baseline session restores cleanly', () => {
  const session = buildSession();
  const err = restoreError([...session.snapshotEvents()]);
  assert.equal(err, null, err);
});

await test('trim writes a transaction the real restore accepts', () => {
  const session = buildSession();
  const { invoke } = harness(session);
  const rows = JSON.parse(invoke({ action: 'list_json' }).text).turns;
  const target = rows.find((r) => r.canTrim);
  assert.ok(target, 'a trimmable row must exist');
  const res = invoke({ action: 'trim_tools', userSeq: target.userSeq });
  assert.equal(res.kind, 'success', res.text);
  const err = restoreError([...session.snapshotEvents()]);
  assert.equal(err, null, err);

  // The written shape keeps the structured identity and prices the span.
  const summary = [...session.snapshotEvents()].find((e) => e.type === 'compaction/summary');
  assert.equal(summary.data.trimmer.mode, 'trim');
  assert.equal(summary.data.trimmer.label, target.label);
  assert.equal(summary.data.shadowedSeqs.length > 0, true);
  assert.equal(Number.isSafeInteger(summary.data.shadowedTokenCount), true);
  assert.equal(summary.data.provider, 'deepseek');
  assert.equal(summary.data.model, 'deepseek-v3');
});

await test('delete writes a transaction the real restore accepts', () => {
  const session = buildSession();
  const { invoke } = harness(session);
  const rows = JSON.parse(invoke({ action: 'list_json' }).text).turns;
  const target = rows.find((r) => r.canDelete);
  const res = invoke({ action: 'delete_turn', userSeq: target.userSeq });
  assert.equal(res.kind, 'success', res.text);
  assert.equal(restoreError([...session.snapshotEvents()]), null);
});

await test('compress writes a transaction the real restore accepts', () => {
  const session = buildSession();
  const { invoke } = harness(session);
  const rows = JSON.parse(invoke({ action: 'list_json' }).text).turns;
  const res = invoke({ action: 'compress_turns', from: 1, to: 2, summary: 'concise summary' });
  assert.equal(res.kind, 'success', res.text);
  const err = restoreError([...session.snapshotEvents()]);
  assert.equal(err, null, err);

  const events = [...session.snapshotEvents()];
  const summary = events.find((e) => e.type === 'compaction/summary');
  assert.equal(summary.data.trimmer.mode, 'compress');
  assert.equal(summary.data.trimmer.label, 1);
  assert.equal(summary.data.trimmer.labelEnd, 2);
  assert.equal(summary.data.trimmer.userSeq, rows[0].userSeq);
  assert.equal(summary.data.trimmer.endUserSeq, rows[1].userSeq);
  assert.equal(summary.data.provider, 'deepseek');
  assert.equal(summary.data.model, 'deepseek-v3');

  const checkpoint = events.find(
    (e) => e.type === 'user/message' && (e.data.source || {}).kind === 'compact-checkpoint',
  );
  assert.match(checkpoint.data.content[0].text, /第 1–2 轮问答已压缩为以下摘要/);
  const after = JSON.parse(invoke({ action: 'list_json' }).text).turns;
  assert.equal(after.length, 1);
  assert.equal(after[0].compressed, true);
  assert.equal(after[0].label, 1);
  assert.equal(after[0].labelEnd, 2);
  assert.ok(Number.isSafeInteger(after[0].checkpointSeq));
  assert.equal(after[0].checkpointSeq, checkpoint.seq);
  const seqBefore = session.seq;
  const reply = JSON.parse(invoke({
    action: 'compressed_summary', checkpointSeq: after[0].checkpointSeq,
  }).text);
  assert.equal(reply.action, 'compressed_summary');
  assert.equal(reply.checkpointSeq, checkpoint.seq);
  assert.equal(reply.text, checkpoint.data.content[0].text);
  assert.equal(session.seq, seqBefore, 'reading the summary is read-only');
});

await test('a rejected batch member leaves the plugin usable and the log untouched', () => {
  const session = buildSession();
  const { invoke } = harness(session);
  const rows = JSON.parse(invoke({ action: 'list_json' }).text).turns;
  const target = rows.find((r) => r.canTrim);

  const seqBefore = session.seq;
  const nodesBefore = [...session.surface.nodes];
  const realAppend = session.append.bind(session);
  session.append = (input, ...rest) => {
    if (Array.isArray(input)) throw new Error('synthetic batch rejection');
    return realAppend(input, ...rest);
  };
  const res = invoke({ action: 'trim_tools', userSeq: target.userSeq });
  session.append = realAppend;

  assert.equal(res.kind, 'error');
  assert.match(res.text, /synthetic batch rejection/);
  assert.equal(session.seq, seqBefore, 'a refused batch must not advance the log');
  assert.deepEqual([...session.surface.nodes], nodesBefore, 'the surface must be unchanged');
  assert.equal([...session.snapshotEvents()].some((e) => e.type === 'compaction/start'), false,
    'no half-written bracket');

  // The session is not poisoned: the next attempt works and restores.
  const again = invoke({ action: 'trim_tools', userSeq: target.userSeq });
  assert.equal(again.kind, 'success', again.text);
  assert.equal(restoreError([...session.snapshotEvents()]), null);
});

await test('the plugin submits exactly one four-event batch', () => {
  const session = buildSession();
  const { invoke } = harness(session);
  const rows = JSON.parse(invoke({ action: 'list_json' }).text).turns;
  const target = rows.find((r) => r.canTrim);

  const calls = [];
  const realAppend = session.append.bind(session);
  session.append = (input, ...rest) => {
    calls.push(Array.isArray(input) ? { batch: input.map(([type]) => type) } : { single: input });
    return realAppend(input, ...rest);
  };
  const res = invoke({ action: 'trim_tools', userSeq: target.userSeq });
  session.append = realAppend;
  assert.equal(res.kind, 'success', res.text);
  assert.deepEqual(calls.map((c) => c.batch || c.single), [[
    'compaction/start', 'compaction/summary', 'user/message', 'compaction/end',
  ]], 'one atomic batch, no separate lifecycle appends');
});

await test('a rejected batch member leaves the log and the surface untouched', () => {
  // The property the plugin depends on: `Session.append([...])` validates the
  // whole batch against an isolated fold before committing anything.
  const session = buildSession();
  const nodes = [...session.surface.nodes];
  const seq = session.seq;
  const shadowed = nodes.slice(2, 4); // assistant tool-call + its result
  let error = null;
  try {
    session.append([
      ['compaction/start', { compactionId: 'atomic-1', turn: null }],
      ['compaction/summary', {
        compactionId: 'atomic-1',
        summary: [{ type: 'text', text: 'x' }],
        shadowedRange: { start: shadowed[0], end: shadowed[1] },
        shadowedSeqs: shadowed,
        shadowedTokenCount: 1,
        provider: 'p', model: 'm',
      }],
      // Deliberately incomplete citation: the checkpoint must be refused.
      ['user/message', {
        id: 'atomic-cp', role: 'user', content: [{ type: 'text', text: 'x' }],
        source: { kind: 'compact-checkpoint', compactionId: 'atomic-1' },
      }, {
        surfaceOp: { op: 'replace', startSeq: shadowed[0], endSeq: shadowed[1] },
        sourceEventSeqs: [shadowed[0]],
      }],
      ['compaction/end', { compactionId: 'atomic-1', turn: null }],
    ]);
  } catch (err) {
    error = err;
  }
  assert.ok(error, 'the batch must be refused');
  assert.match(String(error.message), /sourceEventSeqs must include every shadowed surface node/);
  assert.equal(session.seq, seq, 'seq must not advance');
  assert.deepEqual([...session.surface.nodes], nodes, 'the surface must not change');
  assert.equal([...session.snapshotEvents()].some((e) => e.type === 'compaction/start'), false,
    'no orphan bracket may be left behind');
});

await test('a nested bracket is accepted live but refused at restore (documents the real gap)', () => {
  const session = buildSession();
  let liveError = null;
  try {
    session.append([
      ['compaction/start', { compactionId: 'nested-1', turn: null }],
      ['compaction/start', { compactionId: 'nested-2', turn: null }],
      ['compaction/end', { compactionId: 'nested-2', turn: null }],
      ['compaction/end', { compactionId: 'nested-1', turn: null }],
    ]);
  } catch (error) {
    liveError = error;
  }
  assert.equal(liveError, null, 'live append does not police brackets in 0.2.x');
  const err = restoreError([...session.snapshotEvents()]);
  assert.match(String(err), /overlaps an open compaction/);
});

await test('a model trim written inside an open step still restores', async () => {
  // The one thing a UI-only trim never had to prove: the checkpoint is appended
  // BETWEEN a tool/call and its tool/result, while a step is open. The bracket
  // owner is that open turn.
  const session = buildSession();
  appendClosedTurn(session, 3);
  const { command, tool, registered } = harness(session);
  assert.ok(tool, 'the plugin must register the model-facing tool');

  session.append('turn/start', { turn: 4 });
  session.append('step/start', { turn: 4, step: 1 });
  session.append('assistant/message', {
    turn: 4, step: 1, stream: [],
    message: {
      id: asstId(), role: 'assistant',
      content: [{ type: 'tool-call', id: 'c-trim', name: 'trim_context', arguments: '{"action":"trim","turn":1}' }],
      source: { kind: 'model', provider: 'p', model: 'm' },
    },
  }, { surfaceOp: 'append' });
  session.append('tool/call', { turn: 4, step: 1, callId: 'c-trim', name: 'trim_context', arguments: '{"action":"trim","turn":1}' });

  // 0.3 has no registration-time predicate: visibility is a per-agent deny mask
  // (`agent.ctx.tools.restrict`) applied by `apply`. This file owns the write
  // path, so it only checks that both tools reached the real registry.
  assert.equal(registered.length, 4, 'all four tools must reach the real registry');
  assert.deepEqual(registered.map((entry) => entry.def.name).sort(), ['compress_turns', 'delete_turn', 'trim_context', 'write_note']);
  command({ action: 'set_tool', mode: 'direct' });

  const before = [...session.surface.nodes];
  const result = await tool.def.execute({ action: 'trim', turn: 1 }, {
    agent: { session },
    signal: new AbortController().signal,
    callId: 'c-trim',
  });
  assert.match(result.text, /已修剪第 1 轮/);
  assert.equal([...session.surface.nodes].length < before.length, true, 'the tool span left the surface');

  // The call this trim interrupted still settles, and the turn closes normally.
  session.append('tool/result', {
    turn: 4, step: 1,
    message: {
      id: 'r-trim', role: 'tool', toolCallId: 'c-trim',
      content: [{ type: 'text', text: result.text }], source: { kind: 'tool', callId: 'c-trim' },
    },
  }, { surfaceOp: 'append' });
  session.append('assistant/message', {
    turn: 4, step: 1, stream: [],
    message: { id: asstId(), role: 'assistant', content: [{ type: 'text', text: 'done' }], source: { kind: 'model', provider: 'p', model: 'm' } },
  }, { surfaceOp: 'append' });
  session.append('step/end', { turn: 4, step: 1 });
  session.append('turn/end', { turn: 4, reason: { kind: 'completed' } });

  const err = restoreError([...session.snapshotEvents()]);
  assert.equal(err, null, err);

  const summary = [...session.snapshotEvents()].find((e) => e.type === 'compaction/summary');
  assert.equal(summary.data.trimmer.by, 'model');
  assert.equal(summary.data.trimmer.label, 1);
  assert.equal(summary.data.compactionId !== undefined, true);
  // The bracket owner is the turn that was open when the tool ran, not the one trimmed.
  const start = [...session.snapshotEvents()].find((e) => e.type === 'compaction/start');
  assert.equal(start.data.turn, 4);
});

await test('a model delete written inside an open step still restores', async () => {
  // Same hazard as the trim above, but the replacement spans a whole turn
  // (question included), so the surface loses a `user/message` node while a
  // step is open. The restore path must still accept the bracket.
  const session = buildSession();
  appendClosedTurn(session, 3);
  const { command, deleteTool, registered } = harness(session);
  assert.ok(deleteTool, 'the plugin must register the delete tool');

  session.append('turn/start', { turn: 4 });
  session.append('step/start', { turn: 4, step: 1 });
  session.append('assistant/message', {
    turn: 4, step: 1, stream: [],
    message: {
      id: asstId(), role: 'assistant',
      content: [{ type: 'tool-call', id: 'c-del', name: 'delete_turn', arguments: '{"action":"delete","turn":1}' }],
      source: { kind: 'model', provider: 'p', model: 'm' },
    },
  }, { surfaceOp: 'append' });
  session.append('tool/call', { turn: 4, step: 1, callId: 'c-del', name: 'delete_turn', arguments: '{"action":"delete","turn":1}' });

  assert.equal(registered.length, 4, 'all four tools must reach the real registry');
  command({ action: 'set_tool', tool: 'delete', mode: 'direct' });

  const before = [...session.surface.nodes];
  const result = await deleteTool.def.execute({ action: 'delete', turn: 1 }, {
    agent: { session },
    signal: new AbortController().signal,
    callId: 'c-del',
  });
  assert.match(result.text, /移除第 1 轮问答/);
  assert.equal([...session.surface.nodes].length < before.length, true);

  session.append('tool/result', {
    turn: 4, step: 1,
    message: {
      id: 'r-del', role: 'tool', toolCallId: 'c-del',
      content: [{ type: 'text', text: result.text }], source: { kind: 'tool', callId: 'c-del' },
    },
  }, { surfaceOp: 'append' });
  session.append('assistant/message', {
    turn: 4, step: 1, stream: [],
    message: { id: asstId(), role: 'assistant', content: [{ type: 'text', text: 'done' }], source: { kind: 'model', provider: 'p', model: 'm' } },
  }, { surfaceOp: 'append' });
  session.append('step/end', { turn: 4, step: 1 });
  session.append('turn/end', { turn: 4, reason: { kind: 'completed' } });

  const err = restoreError([...session.snapshotEvents()]);
  assert.equal(err, null, err);

  const summary = [...session.snapshotEvents()].find((e) => e.type === 'compaction/summary');
  assert.equal(summary.data.trimmer.by, 'model');
  assert.equal(summary.data.trimmer.mode, 'remove');
});

await test('a model compress written inside an open step still restores', async () => {
  const session = buildSession();
  appendClosedTurn(session, 3);
  const { command, compressTool, registered } = harness(session);
  assert.ok(compressTool, 'the plugin must register the compress tool');

  session.append('turn/start', { turn: 4 });
  session.append('step/start', { turn: 4, step: 1 });
  session.append('assistant/message', {
    turn: 4, step: 1, stream: [],
    message: {
      id: asstId(), role: 'assistant',
      content: [{ type: 'tool-call', id: 'c-compress', name: 'compress_turns', arguments: '{"action":"compress","from":1,"to":1,"summary":"short"}' }],
      source: { kind: 'model', provider: 'p', model: 'm' },
    },
  }, { surfaceOp: 'append' });
  session.append('tool/call', { turn: 4, step: 1, callId: 'c-compress', name: 'compress_turns', arguments: '{"action":"compress","from":1,"to":1,"summary":"short"}' });

  assert.equal(registered.length, 4, 'all four tools must reach the real registry');
  command({ action: 'set_tool', tool: 'compress', mode: 'direct' });

  const before = [...session.surface.nodes];
  const result = await compressTool.def.execute({ action: 'compress', from: 1, to: 1, summary: 'short' }, {
    agent: { session },
    signal: new AbortController().signal,
    callId: 'c-compress',
  });
  assert.match(result.text, /已将第 1 轮压缩为摘要/);
  assert.equal([...session.surface.nodes].length < before.length, true, 'the range left the surface');

  session.append('tool/result', {
    turn: 4, step: 1,
    message: {
      id: 'r-compress', role: 'tool', toolCallId: 'c-compress',
      content: [{ type: 'text', text: result.text }], source: { kind: 'tool', callId: 'c-compress' },
    },
  }, { surfaceOp: 'append' });
  session.append('assistant/message', {
    turn: 4, step: 1, stream: [],
    message: { id: asstId(), role: 'assistant', content: [{ type: 'text', text: 'done' }], source: { kind: 'model', provider: 'p', model: 'm' } },
  }, { surfaceOp: 'append' });
  session.append('step/end', { turn: 4, step: 1 });
  session.append('turn/end', { turn: 4, reason: { kind: 'completed' } });

  const err = restoreError([...session.snapshotEvents()]);
  assert.equal(err, null, err);
  const events = [...session.snapshotEvents()];
  const summary = events.find((e) => e.type === 'compaction/summary');
  assert.equal(summary.data.trimmer.mode, 'compress');
  assert.equal(summary.data.trimmer.by, 'model');
  assert.equal(summary.data.trimmer.label, 1);
  assert.equal(summary.data.trimmer.labelEnd, 1);
  const start = events.find((e) => e.type === 'compaction/start');
  assert.equal(start.data.turn, 4);
});

await test('the model tool definition is registry-ready for the real tool service', () => {
  // `ToolsService.register` validates only `output`; `parameters` goes straight
  // to the wire. A definition shaped like the `defineTool` DSL (per-property
  // entries with `required: true`) would therefore be accepted and then sent as
  // a malformed schema — the model would see garbage. Check the real projectors.
  const session = buildSession();
  const { tool, deleteTool, compressTool, noteTool } = harness(session);
  assert.ok(tool, 'the plugin must register the model-facing tool');
  assert.ok(deleteTool, 'the plugin must register the delete tool');
  assert.ok(compressTool, 'the plugin must register the compress tool');
  assert.ok(noteTool, 'the plugin must register the notes writing tool');
  assert.equal(tool.def.parameters.type, 'object');
  assert.deepEqual(tool.def.parameters.required, ['action']);
  assert.deepEqual(tool.def.parameters.properties.action.enum, ['list', 'trim']);
  assert.deepEqual(deleteTool.def.parameters.properties.action.enum, ['list', 'delete']);
  assert.deepEqual(compressTool.def.parameters.properties.action.enum, ['list', 'compress']);
  assert.deepEqual(noteTool.def.parameters.required, ['content']);
  assert.equal(noteTool.def.parameters.properties.action, undefined);
  assert.equal(noteTool.def.parameters.properties.trashed, undefined);

  if (tools === null) {
    console.log('     (dsh-tools not found: skipped the registry projection check)');
    return;
  }
  for (const def of [tool.def, deleteTool.def, compressTool.def, noteTool.def]) {
    tools.assertSupportedJsonSchema(def.parameters);
    tools.assertSupportedJsonSchema(def.output.schema);
    const projected = tools.projectToolSchema(def, true);
    assert.deepEqual(projected.parameters, def.parameters, `parameters must survive schema projection (${def.name})`);
    assert.equal(typeof def.output.render, 'function');
  }
  assert.equal(tool.def.name, 'trim_context');
  assert.equal(deleteTool.def.name, 'delete_turn');
  assert.equal(compressTool.def.name, 'compress_turns');
  assert.equal(noteTool.def.name, 'write_note');
});

await test('notes: real Session selection feeds runtime context and write_note writes a Markdown file', async () => {
  const workspace = fs.mkdtempSync(path.join(TEST_HOME_ROOT, 'notes-'));
  process.env.DSH_HOME = path.join(workspace, 'home');
  const folder = path.join(workspace, 'notes');
  fs.mkdirSync(folder, { recursive: true });
  const session = buildSession();
  const h = harness(session);
  assert.ok(h.noteTool, 'write_note must be registered');

  const post = async (name, body = {}) => {
    const definition = h.routes.get('/api/context-trimmer/notes/' + name);
    assert.ok(definition, `missing notes route ${name}`);
    const response = await definition.fetch(new Request('http://notes.test' + definition.path, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    }));
    const payload = await response.json();
    return { status: response.status, ...payload };
  };

  const assigned = await post('folder', { path: folder });
  assert.equal(assigned.ok, true, assigned.error && assigned.error.message);
  const saved = await post('save', { note: { title: '真实会话便签', kind: 'text', body: '模型需要记住的事实。' } });
  assert.equal(saved.ok, true, saved.error && saved.error.message);
  assert.equal(fs.readdirSync(folder).filter((name) => name.endsWith('.md')).length, 1);

  const provider = h.promptContexts.find((entry) => entry.name === 'context-trimmer:notes');
  assert.ok(provider, 'the notes runtime context must be registered');
  assert.equal(provider.required, true);
  assert.equal(provider.interpolate, false);
  assert.equal(provider.text({ agent: { session } }), '', 'no selection yet');
  const selected = h.command({ action: 'set_notes', ids: [saved.note.id] });
  assert.equal(selected.kind, 'success', selected.text);
  const injected = provider.text({ agent: { session } });
  assert.match(injected, /真实会话便签/);
  assert.match(injected, /模型需要记住的事实/);
  assert.equal(JSON.parse(h.invoke({ action: 'list_json' }).text).noteInjection.ids[0], saved.note.id);

  // The selection event is a normal command/run row; the real restore path accepts it.
  assert.equal(restoreError([...session.snapshotEvents()]), null);

  h.command({ action: 'set_tool', tool: 'note', mode: 'direct' });
  const created = await h.noteTool.def.execute({ title: '代理写下的便签', content: '由 write_note 写入。', tags: ['agent'] }, {
    agent: { session }, signal: new AbortController().signal, callId: 'call-real-note',
  });
  assert.match(created.text, /已新建便签/);
  assert.equal(fs.readdirSync(folder).filter((name) => name.endsWith('.md')).length, 2);
  assert.match(provider.text({ agent: { session } }), /真实会话便签/, 'write_note must not replace the selected note');
  assert.doesNotMatch(provider.text({ agent: { session } }), /由 write_note 写入/);
});

try {
  fs.rmSync(TEST_HOME_ROOT, { recursive: true, force: true });
} catch { /* Windows may briefly hold a file from a watcher */ }

console.log(`\n${results.filter(Boolean).length}/${results.length} passed`);
process.exit(results.some((ok) => !ok) ? 1 : 0);
