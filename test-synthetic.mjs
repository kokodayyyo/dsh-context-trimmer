/**
 * Self-contained test bench for both halves of the plugin.
 *
 * The older benches replay one machine's real session logs, so they only ran on
 * the author's box. This one builds its own session and validates every append
 * against a replica of `@deepseek-ai/dsh-session`'s surface fold, which is what
 * actually decides whether a trim is legal:
 *
 *   - a replacement's `startSeq`/`endSeq` must be CURRENT surface nodes,
 *   - in start-before-end POSITION order (their seq values need not be ordered),
 *   - `sourceEventSeqs` must cover every shadowed surface node, and citing a
 *     non-surface event is not enough to satisfy that,
 *   - a message event must carry `id`, `role`, `source.kind` and a content array.
 *
 * Run: node test-synthetic.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { replaceFileSafely } from './notes/store.js';

// Never let synthetic benches read or write the real DSH home. Individual notes
// tests may point DSH_HOME at a fresh subdirectory before calling apply().
const TEST_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'ctr-synthetic-'));
const DEFAULT_TEST_HOME = path.join(TEST_ROOT, 'home');
process.env.DSH_HOME = DEFAULT_TEST_HOME;

const SURFACE_TYPES = new Set([
  'system/message',
  'developer/message',
  'user/message',
  'assistant/message',
  'tool/result',
]);
const ROLE_BY_TYPE = {
  'system/message': 'system',
  'developer/message': 'developer',
  'user/message': 'user',
  'assistant/message': 'assistant',
  'tool/result': 'tool',
};

/** A faithful stand-in for the harness Session surface. */
class FakeSession {
  constructor(events, inherited = 0) {
    this.inherited = inherited;
    this.log = events.slice();
    this.rebuild();
    this.openTurn = null;
    this.compaction = null;
    for (const ev of this.log) this.track(ev);
  }

  /** Fold the log exactly like `surface.js`: a replace splices IN PLACE. */
  rebuild() {
    const nodes = [];
    for (const ev of this.log) {
      const op = ev.surfaceOp;
      if (op && typeof op === 'object' && op.op === 'replace') {
        const start = nodes.indexOf(op.startSeq);
        const end = nodes.indexOf(op.endSeq);
        if (start === -1) throw new Error(`surface replace: start seq ${op.startSeq} not found in surface`);
        if (end === -1) throw new Error(`surface replace: end seq ${op.endSeq} not found in surface`);
        if (start > end) throw new Error(`surface replace: start ${op.startSeq} is after end ${op.endSeq} on the surface`);
        nodes.splice(start, end - start + 1, ev.seq);
      } else if (op === 'append') {
        nodes.push(ev.seq);
      }
    }
    this.nodes = nodes;
  }

  get surface() { return { nodes: this.nodes.slice() }; }
  get seq() { return this.log.length; }
  eventAt(seq) { return this.log[seq]; }
  ownEvents() { return this.log.slice(this.inherited); }
  snapshotEvents(from = 0, toExclusive = this.seq) { return this.log.slice(from, toExclusive); }

  /**
   * Track the turn / compaction cursors this bench asserts on.
   *
   * The harness does NOT derive these from the log at append time any more —
   * bracket rules live in the restore path (see `assertRestorable`). The bench
   * still needs them so a test can assert "the bracket is closed".
   */
  track(ev) {
    if (ev.type === 'turn/start') this.openTurn = ev.data.turn;
    else if (ev.type === 'turn/end') this.openTurn = null;
    else if (ev.type === 'compaction/start') {
      this.compaction = {
        id: ev.data.compactionId,
        sourceCommandId: ev.data.sourceCommandId,
        turn: ev.data.turn,
        summarized: false,
      };
    } else if (ev.type === 'compaction/summary' && this.compaction) {
      this.compaction.summarized = true;
    } else if (ev.type === 'compaction/end' || ev.type === 'session/end-seed') {
      this.compaction = null;
    }
  }

  /**
   * Validate one append the way the harness does AT WRITE TIME (DSH 0.2.x).
   *
   * Live validation is deliberately shallow: the surface metadata must be
   * structurally usable (replace endpoints already exist and are earlier,
   * `sourceEventSeqs` cites every shadowed node) and the message envelope must be
   * well formed. Compaction bracket rules — overlap, owner turn, summary
   * uniqueness, checkpoint ownership — are NOT checked here; they run when a
   * session is restored (`assertRestorable` below). Building them into append
   * would hide exactly the "live accepts, restore rejects" class of bug.
   */
  prepare(type, data, opts) {
    const op = opts && opts.surfaceOp;
    const raw = opts && opts.sourceEventSeqs;
    if (SURFACE_TYPES.has(type) && op === undefined) {
      throw new Error(`${type} is surface-eligible and requires a surfaceOp marker`);
    }
    const seq = this.log.length;

    if (op !== undefined && op !== 'append') {
      if (op.startSeq >= seq || op.endSeq >= seq) {
        throw new Error(`surface replace at seq ${seq}: endpoints must reference earlier events`);
      }
      const start = this.nodes.indexOf(op.startSeq);
      const end = this.nodes.indexOf(op.endSeq);
      if (start === -1) throw new Error(`surface replace: start seq ${op.startSeq} not found in surface`);
      if (end === -1) throw new Error(`surface replace: end seq ${op.endSeq} not found in surface`);
      if (start > end) throw new Error(`surface replace: start seq ${op.startSeq} (index ${start}) is after end seq ${op.endSeq} (index ${end})`);
      if (raw === undefined) throw new Error('surface replace: sourceEventSeqs must include every shadowed surface node');
      if (!Array.isArray(raw) || raw.length === 0) throw new Error('sourceEventSeqs must not be empty');
      if (new Set(raw).size !== raw.length) throw new Error('sourceEventSeqs must not contain duplicates');
      for (const v of raw) {
        if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < 0) throw new Error('sourceEventSeqs must contain non-negative safe integers');
        if (v >= seq) throw new Error(`sourceEventSeqs must reference earlier events: ${v} >= ${seq}`);
      }
      // The real check: the SHADOWED SURFACE NODES, not the log range.
      const shadowed = this.nodes.slice(start, end + 1);
      const cited = new Set(raw);
      const missing = shadowed.filter((s) => !cited.has(s));
      if (missing.length > 0) {
        throw new Error(`surface replace: sourceEventSeqs must include every shadowed surface node; missing ${missing.join(', ')}`);
      }
    }

    if (SURFACE_TYPES.has(type)) {
      const message = type === 'user/message' ? data : data && data.message;
      if (!message || typeof message.id !== 'string' || message.id === '') {
        throw new Error(`${type} at seq ${seq} lacks an identified message`);
      }
      if (message.role !== ROLE_BY_TYPE[type]) {
        throw new Error(`${type} message must have role "${ROLE_BY_TYPE[type]}"`);
      }
      if (!message.source || typeof message.source.kind !== 'string' || message.source.kind === '') {
        throw new Error(`${type} message has invalid source`);
      }
      if (!Array.isArray(message.content)) throw new Error(`${type} message has invalid content`);
    }

    return {
      type,
      seq,
      time: Date.now(),
      data,
      ...(op === undefined ? {} : { surfaceOp: op }),
      ...(raw === undefined ? {} : { sourceEventSeqs: raw }),
    };
  }

  /** Commit one prepared event and fold it into the surface. */
  commit(ev) {
    this.log.push(ev);
    this.rebuild();
    this.track(ev);
    return ev;
  }

  /**
   * Append one event, or a whole batch.
   *
   * The batch form is atomic, like `Session.append([...])`: every member is
   * prepared against the running state and any rejection rolls the log, the
   * surface and the cursors back to where they were.
   */
  append(type, data, opts) {
    if (typeof type !== 'string') return this.appendBatch(type);
    return this.commit(this.prepare(type, data, opts));
  }

  appendBatch(inputs) {
    const savedLog = this.log.slice();
    const savedNodes = this.nodes.slice();
    const savedTurn = this.openTurn;
    const savedCompaction = this.compaction;
    const created = [];
    try {
      for (const item of inputs) {
        if (!Array.isArray(item)) throw new Error('session batch member must be [type, data, opts?]');
        const [type, data, opts] = item;
        created.push(this.commit(this.prepare(type, data, opts)));
      }
    } catch (error) {
      this.log = savedLog;
      this.nodes = savedNodes;
      this.openTurn = savedTurn;
      this.compaction = savedCompaction;
      throw error;
    }
    return created;
  }
}

/**
 * Restore-time rules, mirrored from `@deepseek-ai/dsh-session-format-v3-to-v4`.
 *
 * These are NOT append-time rules: in DSH 0.2.x a session accepts a nested
 * bracket, a crossing `turn/start` or a checkpoint without its bracket live, and
 * only refuses them when the log is restored. Tests that care about "would this
 * session open again" must call this; tests that care about "would this write be
 * accepted now" must not.
 */
function assertRestorable(events) {
  let open = null;
  let turn = null;
  const surface = [];
  const orphanCompactions = new Set();
  for (const ev of events) {
    const data = ev.data || {};
    if (ev.type === 'turn/start') {
      if (open !== null && !orphanCompactions.has(open.seq)) {
        throw new Error('turn/start crosses an open compaction');
      }
      turn = data.turn;
    } else if (ev.type === 'turn/end') {
      if (open !== null && !orphanCompactions.has(open.seq)) {
        throw new Error('turn/end crosses an open compaction');
      }
      turn = null;
    } else if (ev.type === 'session/end-seed') {
      if (open !== null) orphanCompactions.add(open.seq);
    } else if (ev.type === 'compaction/start') {
      if (open !== null) throw new Error('compaction/start overlaps an open compaction');
      const owner = data.turn === undefined || data.turn === null ? null : data.turn;
      if (owner !== turn) throw new Error('compaction/start does not match the open turn');
      open = { id: data.compactionId, command: data.sourceCommandId, turn: owner, seq: ev.seq, summarized: false };
      continue;
    } else if (ev.type === 'compaction/summary' || ev.type === 'compaction/end') {
      if (open === null || open.id !== data.compactionId || open.command !== data.sourceCommandId) {
        throw new Error(`${ev.type} has no matching compaction/start`);
      }
      if (open.turn !== turn) throw new Error(`${ev.type} does not match the open turn`);
      if (ev.type === 'compaction/summary') {
        if (open.summarized) throw new Error('compaction/summary repeats');
        open.summarized = true;
      } else {
        if (data.turn !== open.turn) throw new Error('compaction/end changes its owner turn');
        if (data.error === undefined && !open.summarized) throw new Error('successful compaction/end requires one summary');
        open = null;
      }
    }

    // Surface fold, with the restore-time span rules.
    if (ev.surfaceOp === 'append' || ev.surfaceOp === undefined) {
      if (SURFACE_TYPES.has(ev.type)) surface.push(ev.seq);
    } else if (ev.surfaceOp && ev.surfaceOp.op === 'replace') {
      const start = surface.indexOf(ev.surfaceOp.startSeq);
      const end = surface.indexOf(ev.surfaceOp.endSeq);
      if (start < 0 || end < start) throw new Error(`${ev.type} shadowedRange is not a current surface span`);
      const shadowed = surface.slice(start, end + 1);
      const cited = Array.isArray(ev.sourceEventSeqs) ? ev.sourceEventSeqs : [];
      for (const seq of shadowed) {
        if (!cited.includes(seq)) throw new Error(`${ev.type} shadowedSeqs do not name the exact current surface span`);
      }
      surface.splice(start, end - start + 1, ev.seq);
    }
  }
  return surface;
}

/**
 * A conversation with three questions, one tool call in each of the first two.
 * `opts.injectedMidTurn` adds a second injected burst AFTER the tool result —
 * the shape that used to make the next trim cite a range that missed the strip
 * marker. `opts.leaveLastTurnOpen` ends the log inside question three, with its
 * tool call still unanswered.
 */
function buildConversation(opts = {}) {
  const events = [];
  let seq = 0;
  let turn = 0;
  const push = (ev) => { ev.seq = seq++; events.push(ev); return ev; };

  const system = () => push({
    type: 'system/message',
    data: { message: { id: 's1', role: 'system', content: [{ type: 'text', text: 'SYSTEM' }], source: { kind: 'system-prompt' } } },
    surfaceOp: 'append',
  });
  const injected = (text, kind) => push({
    type: 'user/message',
    data: { id: `i${seq}`, role: 'user', content: [{ type: 'text', text }], source: { kind } },
    surfaceOp: 'append',
  });
  const user = (text) => push({
    type: 'user/message',
    data: { id: `u${seq}`, role: 'user', content: [{ type: 'text', text }], source: { kind: 'user' } },
    surfaceOp: 'append',
  });
  const assistantText = (text) => push({
    type: 'assistant/message',
    data: { turn, step: 1, stream: [], message: { id: `a${seq}`, role: 'assistant', content: [{ type: 'text', text }], source: { kind: 'model', provider: 'p', model: 'm' } } },
    surfaceOp: 'append',
  });
  const assistantCall = (text, callId, tool = { name: 'read', args: '{"path":"x"}' }) => push({
    type: 'assistant/message',
    data: {
      turn, step: 1, stream: [],
      message: {
        id: `a${seq}`,
        role: 'assistant',
        content: [{ type: 'text', text }, { type: 'tool-call', id: callId, name: tool.name, arguments: tool.args }],
        source: { kind: 'model', provider: 'p', model: 'm' },
      },
    },
    surfaceOp: 'append',
  });
  const toolCall = (callId, tool = { name: 'read', args: '{"path":"x"}' }) => push({
    type: 'tool/call',
    data: { turn, step: 1, callId, name: tool.name, arguments: tool.args },
  });
  const toolResult = (callId, text) => push({
    type: 'tool/result',
    data: { message: { id: `r${seq}`, role: 'tool', toolCallId: callId, content: [{ type: 'text', text }], source: { kind: 'tool', callId } } },
    surfaceOp: 'append',
  });
  const turnStart = () => { turn += 1; push({ type: 'turn/start', data: { turn } }); };
  const turnEnd = () => push({ type: 'turn/end', data: { turn, reason: { kind: 'stop' } } });

  system();
  // The route the transaction copies into `compaction/summary`.
  push({ type: 'request/header', data: { header: { config: { provider: 'deepseek', model: 'deepseek-v3' } } } });
  injected('runtime snapshot', 'runtime-context');

  turnStart();
  user('Q1 问题一');
  if (Array.isArray(opts.writes)) {
    for (let i = 0; i < opts.writes.length; i += 1) {
      const tool = { name: 'write', args: JSON.stringify({ file_path: opts.writes[i], content: '…' }) };
      assistantCall(`写文件 ${i}`, `cw${i}`, tool);
      toolCall(`cw${i}`, tool);
      toolResult(`cw${i}`, 'ok');
    }
  } else {
    const firstTool = opts.writes === true
      ? { name: 'write', args: '{"file_path":"src/app.js","content":"…"}' }
      : undefined;
    assistantCall('先看看文件', 'c1', firstTool);
    toolCall('c1', firstTool);
    toolResult('c1', 'FILE CONTENTS');
  }
  if (opts.injectedMidTurn) injected('mid-turn snapshot', 'time-context');
  assistantText('A1 回答一');
  turnEnd();

  turnStart();
  user('Q2 问题二');
  assistantCall('再算一下', 'c2');
  toolCall('c2');
  toolResult('c2', 'MATH RESULT');
  assistantText('A2 回答二');
  turnEnd();

  turnStart();
  user('Q3 问题三');
  if (opts.leaveLastTurnOpen) {
    assistantCall('running a command', 'c3');
    toolCall('c3');
  } else {
    assistantText('A3 回答三');
    turnEnd();
  }

  return events;
}

/** Strict-provider check over the CURRENT surface. */
function pairingProblems(session) {
  const problems = [];
  let open = [];
  for (const seq of session.surface.nodes) {
    const ev = session.eventAt(seq);
    if (!ev) continue;
    if (ev.type === 'assistant/message') {
      if (open.length) {
        problems.push(`seq ${seq}: ${open.length} unanswered call(s) before this assistant`);
        open = [];
      }
      for (const b of ev.data.message.content) {
        if (b && b.type === 'tool-call' && b.id) open.push(b.id);
      }
    } else if (ev.type === 'tool/result') {
      const id = ev.data.message.toolCallId;
      const at = open.indexOf(id);
      if (at === -1) problems.push(`seq ${seq}: tool/result ${id} has no declared call`);
      else open.splice(at, 1);
    } else if (ev.type === 'user/message' || ev.type === 'system/message') {
      if (open.length) {
        problems.push(`seq ${seq}: ${open.length} unanswered call(s) dropped`);
        open = [];
      }
    }
  }
  if (open.length) problems.push(`tail: ${open.length} unanswered call(s)`);
  return problems;
}

const HOST = new URL('./index.js', import.meta.url).href;
const CLIENT = new URL('./frontend/client.js', import.meta.url).href;
const mod = await import(HOST);

/**
 * `ctx.inject` stub for the fakes that only exercise the command half.
 *
 * Real Cordis resolves the `tools` dependency and hands back a child context;
 * the stand-in accepts the registration and disposes nothing, so `apply` runs
 * against these benches unchanged. The tool's own behaviour is covered by
 * tests that pass a collector instead (see `bench`).
 */
const INJECT = (deps, cb) => {
  if (!Array.isArray(deps) || !deps.includes('tools')) return;
  cb({
    tools: { register: () => () => {} },
    effect: (fn) => { const d = fn(); return typeof d === 'function' ? d : () => {}; },
  });
};

function bench(opts = {}) {
  const session = opts.session || new FakeSession(buildConversation(opts));
  let handler = null;
  /** Every tool registration `apply` made, so tests can drive it directly. */
  const registered = [];
  /**
   * The harness registry takes ONE argument (`register(tool)`); a second one is
   * silently ignored. Asserting the arity here is what makes this fake catch a
   * resurrected `{ when }` — the 0.3 removal went unnoticed precisely because
   * the old fake stored the options object instead of rejecting it.
   */
  const register = function registerTool(def) {
    assert.equal(arguments.length, 1, 'register(tool) receives exactly one argument');
    registered.push({ def });
    return () => {};
  };
  /** Every deny mask this agent currently carries, in application order. */
  const masks = [];
  const lifted = [];
  const agent = {
    session,
    ctx: {
      tools: {
        restrict: (filter) => {
          masks.push(filter);
          return () => {
            const index = masks.indexOf(filter);
            if (index !== -1) masks.splice(index, 1);
            lifted.push(filter);
          };
        },
      },
    },
  };
  /** Handlers `apply` registered on the plugin context: name -> { fn, options }. */
  const handlers = new Map();
  /** Notes services captured from optional `ctx.inject` callbacks. */
  const routes = new Map();
  const promptContexts = [];
  const injectedPending = [];
  const makeScope = (extra) => ({
    ...extra,
    effect: (fn) => { const d = fn(); return typeof d === 'function' ? d : () => {}; },
  });
  const ctx = {
    commands: { register: (def) => { handler = def.handler; return () => {}; } },
    sessions: { get: () => session },
    on: (name, fn, options) => {
      handlers.set(name, { fn, options });
      return () => { handlers.delete(name); };
    },
    inject: (deps, cb) => {
      if (!Array.isArray(deps)) return;
      try {
        if (deps.includes('tools')) cb(makeScope({ tools: { register } }));
        if (deps.includes('connection')) {
          cb(makeScope({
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
          cb(makeScope({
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
        if (deps.includes('sessionProjections') && opts.withProjection !== false) {
          injectedPending.push((async () => {
            await cb(makeScope({
              sessionProjections: {
                register: (definition) => Promise.resolve({
                  stateOf: (subject) => {
                    let state = definition.init(subject.header || {}, subject.inherited || 0);
                    const events = typeof subject.snapshotEvents === 'function' ? subject.snapshotEvents(0) : [];
                    for (const ev of events) state = definition.apply(state, ev);
                    return definition.stateSchema ? definition.stateSchema.parse(state) : state;
                  },
                  dispose: async () => {},
                }),
              },
            }));
          })());
        }
      } catch (error) {
        injectedPending.push(Promise.reject(error));
      }
    },
    effect: (fn) => { const d = fn(); return typeof d === 'function' ? d : () => {}; },
    get: (name) => {
      if (name === 'tokenMeter') return opts.meter;
      if (name === 'userQuestions') return opts.questions;
      if (name === 'agents') return { list: () => [agent] };
      return undefined;
    },
  };
  mod.apply(ctx);
  const run = (payload, extra) => handler({
    agent: { id: 'session-test' },
    commandId: extra && extra.commandId,
    rawInput: JSON.stringify(payload),
  });
  const dump = () => JSON.parse(run({ action: 'list_json' }).text).turns;
  const row = (label) => dump().find((t) => t.label === label);
  const act = (action, label) => {
    const t = row(label);
    assert.ok(t, `no row for label ${label}`);
    return run({ action, userSeq: t.userSeq, startSeq: t.startSeq, endSeq: t.endSeq });
  };
  /**
   * Send one slash command the way the real command service does: `command/run`
   * first (that row is what `toolMode` reads), then the switch listener the real
   * service would emit, then the handler.
   *
   * `run` stays the raw handler call so the existing benches keep counting only
   * the events a handler writes.
   */
  const command = (payload) => {
    const ev = session.append('command/run', {
      commandId: `cmd-${session.seq}`,
      name: 'trim_context',
      args: JSON.stringify(payload),
      source: { kind: 'user' },
    });
    const entry = handlers.get('session/event');
    if (entry) entry.fn(session, ev);
    return run(payload);
  };
  /** Deliver one lifecycle event the way the harness would. */
  const emit = (name, payload) => {
    const entry = handlers.get(name);
    if (entry) entry.fn(payload);
  };
  return {
    session, run, command, dump, row, act, registered, agent, masks, lifted, handlers, emit,
    routes, promptContexts, readyServices: async () => { await Promise.allSettled(injectedPending); },
    tool: registered.find((entry) => entry.def.name === 'trim_context'),
    deleteTool: registered.find((entry) => entry.def.name === 'delete_turn'),
    compressTool: registered.find((entry) => entry.def.name === 'compress_turns'),
    noteTool: registered.find((entry) => entry.def.name === 'write_note'),
  };
}

const results = [];
async function test(name, fn) {
  try {
    await fn();
    results.push(true);
    process.stdout.write(`ok   ${name}\n`);
  } catch (err) {
    results.push(false);
    process.stdout.write(`FAIL ${name}\n     ${err && err.message ? err.message.split('\n').join('\n     ') : err}\n`);
  }
}

/* ------------------------------------------------------------------ tests */

await test('list_json reports every question with its own tool calls', () => {
  const { run, dump } = bench();
  const payload = JSON.parse(run({ action: 'list_json' }).text);
  assert.equal(typeof payload.build, 'string');
  const turns = dump();
  assert.equal(turns.length, 3);
  assert.deepEqual(turns.map((t) => t.toolCalls), [1, 1, 0]);
  assert.deepEqual(turns.map((t) => t.removed), [false, false, false]);
  assert.equal(turns[0].injectedCount, 1);
  assert.deepEqual(turns[0].injectedKinds, ['runtime-context']);
});

await test('trim_tools writes a complete compaction transaction over exactly the shadowed span', () => {
  const { session, act, dump } = bench();
  const before = session.surface.nodes.slice();
  const baseSeq = session.log.length;

  const res = act('trim_tools', 1);
  assert.equal(res.kind, 'success', res.text);

  const turns = dump();
  assert.equal(turns[0].trimmed, true);
  assert.equal(turns[0].toolCalls, 0);
  assert.equal(turns[1].trimmed, false, 'the next question must be untouched');
  assert.equal(turns[1].toolCalls, 1);

  // start → summary → checkpoint → end, one identity throughout.
  const written = session.log.slice(baseSeq);
  assert.deepEqual(written.map((e) => e.type), [
    'compaction/start', 'compaction/summary', 'user/message', 'compaction/end',
  ]);
  const [start, summary, checkpoint, end] = written;
  const id = start.data.compactionId;
  assert.equal(typeof id, 'string');
  assert.equal(summary.data.compactionId, id);
  assert.equal(checkpoint.data.source.compactionId, id);
  assert.equal(checkpoint.data.source.kind, 'compact-checkpoint');
  assert.equal(end.data.compactionId, id);
  assert.equal(end.data.error, undefined);
  assert.equal(start.data.turn, null, 'idle session → standalone bracket');

  // The summary must name the exact current surface span.
  const startIdx = before.indexOf(summary.data.shadowedRange.start);
  const endIdx = before.indexOf(summary.data.shadowedRange.end);
  assert.ok(startIdx >= 0 && endIdx >= startIdx, 'the span must name current surface nodes');
  const shadowed = before.slice(startIdx, endIdx + 1);
  assert.deepEqual(summary.data.shadowedSeqs, shadowed);
  assert.ok(Number.isSafeInteger(summary.data.shadowedTokenCount) && summary.data.shadowedTokenCount >= 0);
  assert.deepEqual(summary.data.trimmer.mode, 'trim');

  // The checkpoint cites the shadowed nodes plus its two lifecycle seqs.
  assert.deepEqual(checkpoint.sourceEventSeqs, [start.seq, summary.seq, ...shadowed]);

  assert.equal(checkpoint.data.role, 'user');
  assert.equal(typeof checkpoint.data.id, 'string');
  assert.ok(checkpoint.data.id.length > 0);
  // The real final answer stays an assistant node; the checkpoint only carries
  // the note, so the model never sees its own answer relabelled as user input.
  assert.match(checkpoint.data.content[0].text, /原始回答保留在下一则消息中/);
  const cpPos = session.surface.nodes.indexOf(checkpoint.seq);
  const afterCp = session.surface.nodes.slice(cpPos + 1).map((s) => session.eventAt(s));
  const keptAnswer = afterCp.find(
    (e) => e && e.type === 'assistant/message'
      && e.data.message.content.some((b) => b.type === 'text' && b.text === 'A1 回答一'),
  );
  assert.ok(keptAnswer, 'the final answer must remain an assistant node after the checkpoint');

  for (const seq of shadowed) {
    assert.ok(SURFACE_TYPES.has(session.eventAt(seq).type), `shadowed seq ${seq} is not a surface node`);
  }
  assert.deepEqual(pairingProblems(session), []);
});

await test('a failed transaction writes nothing and leaves no open bracket', () => {
  const { session, act } = bench();
  // Make the checkpoint member itself fail. Because the four events ship as ONE
  // atomic batch, the log and the surface must be exactly as they were — no
  // half-written bracket for `repair` to clean up later.
  const original = session.append.bind(session);
  session.append = (type, data, opts) => {
    if (typeof type !== 'string') {
      // Simulate a batch member that the harness rejects after the earlier
      // members would have been prepared: the batch must still be all-or-nothing.
      const members = type.map(([t, d, o]) => [t, d, o]);
      const badIndex = members.findIndex(([t, d]) => t === 'user/message' && d && d.source && d.source.kind === 'compact-checkpoint');
      if (badIndex >= 0) throw new Error('synthetic checkpoint failure');
      return original(members);
    }
    return original(type, data, opts);
  };
  const seqBefore = session.seq;
  const nodesBefore = session.surface.nodes.join(',');
  const res = act('trim_tools', 1);
  assert.equal(res.kind, 'error');
  assert.match(res.text, /synthetic checkpoint failure/);
  assert.equal(session.seq, seqBefore, 'no event may land');
  assert.equal(session.surface.nodes.join(','), nodesBefore, 'the surface must be unchanged');
  assert.equal(session.log.some((e) => e.type === 'compaction/start'), false, 'no orphan bracket');
  assert.equal(session.compaction, null);

  // And the next attempt still works: a failed write is not a poisoned session.
  session.append = original;
  assert.equal(act('trim_tools', 1).kind, 'success');
  assertRestorable(session.log);
});


await test('a trimmed turn can still be deleted (never refused because of a tail seq)', () => {
  const { session, act, dump, row } = bench();
  const q2 = row(2);
  assert.equal(act('trim_tools', 1).kind, 'success');
  const res = act('delete_turn', 1);
  assert.equal(res.kind, 'success', res.text);

  const turns = dump();
  assert.equal(turns.length, 3);
  assert.equal(turns[0].removed, true);
  assert.equal(turns[1].userSeq, q2.userSeq, 'the next question keeps its own row');
  assert.deepEqual(pairingProblems(session), []);
});

await test('deleting a turn marks THAT turn, never its neighbours', () => {
  const { session, act, dump, row } = bench();
  const q1 = row(1);
  const q3 = row(3);
  const res = act('delete_turn', 2);
  assert.equal(res.kind, 'success', res.text);

  const turns = dump();
  assert.equal(turns.length, 3);
  assert.deepEqual(turns.map((t) => t.removed), [false, true, false]);
  assert.equal(turns[0].userSeq, q1.userSeq, 'the preceding question is untouched');
  assert.equal(turns[2].userSeq, q3.userSeq, 'the following question keeps its number');
  assert.deepEqual(pairingProblems(session), []);
});

await test('deleting the first turn keeps the second turn intact and numbered 2', () => {
  const { act, dump, row } = bench();
  const q2 = row(2);
  const q3 = row(3);
  const res = act('delete_turn', 1);
  assert.equal(res.kind, 'success', res.text);

  const turns = dump();
  assert.deepEqual(turns.map((t) => t.label), [1, 2, 3]);
  assert.deepEqual(turns.map((t) => t.removed), [true, false, false]);
  assert.equal(turns[1].userSeq, q2.userSeq);
  assert.equal(turns[2].userSeq, q3.userSeq);
});

await test('a deletion does not poison the neighbouring turn', () => {
  const { session, act } = bench();
  assert.equal(act('delete_turn', 2).kind, 'success');
  const res = act('trim_tools', 1);
  assert.equal(res.kind, 'success', res.text);
  assert.deepEqual(pairingProblems(session), []);
});

await test('strip_injected clears only the ephemeral burst by default', () => {
  const { session, act, dump } = bench({ injectedMidTurn: true });
  const before = dump()[0];
  assert.equal(before.injectedEphemeral, 1);
  assert.equal(before.injectedDurable, 1);

  const strip = act('strip_injected', 1);
  assert.equal(strip.kind, 'success', strip.text);
  const after = dump()[0];
  assert.equal(after.injectedEphemeral, 0, 'the time-context burst is gone');
  assert.equal(after.injectedDurable, 1, 'the durable runtime snapshot stays');
  assert.equal(after.injectedStripped, true);

  const res = act('trim_tools', 1);
  assert.equal(res.kind, 'success', res.text);
  assert.doesNotMatch(res.text, /missing/);
  assert.deepEqual(pairingProblems(session), []);
});

await test('durable carriers need an explicit second step', () => {
  const { run, act, dump } = bench();
  const row = dump()[0];
  assert.equal(row.injectedDurable, 1);

  const refused = run({
    action: 'strip_injected', userSeq: row.userSeq, startSeq: row.startSeq, endSeq: row.endSeq,
  });
  assert.equal(refused.kind, 'error');
  assert.match(refused.text, /持久注入/);

  const forced = run({
    action: 'strip_injected', userSeq: row.userSeq, startSeq: row.startSeq, endSeq: row.endSeq, includeDurable: true,
  });
  assert.equal(forced.kind, 'success', forced.text);
  assert.equal(dump()[0].injectedCount, 0);
});

await test('an open compaction bracket blocks every write', () => {
  const { session, act } = bench();
  session.append('compaction/start', { compactionId: 'other', turn: null });
  assert.equal(session.compaction.id, 'other');

  const res = act('trim_tools', 1);
  assert.equal(res.kind, 'error');
  assert.match(res.text, /压缩事务/);
  assert.equal(session.log.filter((e) => e.type === 'compaction/start').length, 1);
});

await test('a foreign compaction checkpoint is a boundary, never part of a turn', () => {
  const { session, act } = bench();
  // A real harness checkpoint (no `trimmer`) lands as its own transaction and
  // replaces the turn-1 injected context.
  const target = session.surface.nodes[1];
  const start = session.append('compaction/start', { compactionId: 'real', turn: null });
  const summary = session.append('compaction/summary', {
    compactionId: 'real',
    summary: [{ type: 'text', text: 'real summary' }],
    shadowedRange: { start: target, end: target },
    shadowedSeqs: [target],
    shadowedTokenCount: 1,
  });
  const checkpoint = session.append('user/message', {
    id: 'real-cp', role: 'user', content: [{ type: 'text', text: 'real summary' }],
    source: { kind: 'compact-checkpoint', compactionId: 'real' },
  }, {
    surfaceOp: { op: 'replace', startSeq: target, endSeq: target },
    sourceEventSeqs: [start.seq, summary.seq, target],
  });
  session.append('compaction/end', { compactionId: 'real', turn: null });

  // The checkpoint is a boundary: it does not belong to the next question, so
  // that question can still be deleted — and the checkpoint must survive.
  const res = act('delete_turn', 1);
  assert.equal(res.kind, 'success', res.text);
  assert.ok(session.surface.nodes.includes(checkpoint.seq), 'the foreign checkpoint must not be shadowed');
});

await test('a running turn refuses trim and delete, and the late result stays paired', () => {
  const { session, act } = bench({ leaveLastTurnOpen: true });
  assert.equal(act('trim_tools', 3).kind, 'error');
  assert.equal(act('delete_turn', 3).kind, 'error');

  // The harness finishes the tool call: its result must never land orphaned.
  session.append('tool/result', {
    turn: 3,
    step: 1,
    message: {
      id: 'r-late',
      role: 'tool',
      toolCallId: 'c3',
      content: [{ type: 'text', text: 'LATE OUTPUT' }],
      source: { kind: 'tool', callId: 'c3' },
    },
  }, { surfaceOp: 'append' });
  assert.deepEqual(pairingProblems(session), []);
});

await test('a finished turn with no unanswered call becomes actionable again', () => {
  const { session, act } = bench({ leaveLastTurnOpen: true });
  session.append('tool/result', {
    turn: 3,
    step: 1,
    message: { id: 'r-late', role: 'tool', toolCallId: 'c3', content: [{ type: 'text', text: 'LATE OUTPUT' }], source: { kind: 'tool', callId: 'c3' } },
  }, { surfaceOp: 'append' });
  session.append('turn/end', { turn: 3, reason: { kind: 'stop' } });

  const res = act('trim_tools', 3);
  assert.equal(res.kind, 'success', res.text);
  assert.deepEqual(pairingProblems(session), []);
});

await test('injected kinds that are not harness snapshots are never "strippable"', () => {
  // A compaction checkpoint / user answer / goal travels as user/message but is
  // not context this action may clear. A skill invocation notice IS.
  const session = new FakeSession([
    { type: 'system/message', seq: 0, data: { message: { id: 's', role: 'system', content: [{ type: 'text', text: 'S' }], source: { kind: 'system-prompt' } } }, surfaceOp: 'append' },
    { type: 'user/message', seq: 1, data: { id: 'u1', role: 'user', content: [{ type: 'text', text: 'Q' }], source: { kind: 'compact-checkpoint' } }, surfaceOp: 'append' },
    { type: 'user/message', seq: 2, data: { id: 'u2', role: 'user', content: [{ type: 'text', text: 'reply' }], source: { kind: 'user-question-reply' } }, surfaceOp: 'append' },
    { type: 'user/message', seq: 3, data: { id: 'u3', role: 'user', content: [{ type: 'text', text: 'skill body' }], source: { kind: 'skill-invocation' } }, surfaceOp: 'append' },
    { type: 'user/message', seq: 4, data: { id: 'u4', role: 'user', content: [{ type: 'text', text: 'the real one' }], source: { kind: 'user' } }, surfaceOp: 'append' },
  ]);
  let handler = null;
  mod.apply({
    commands: { register: (def) => { handler = def.handler; return () => {}; } },
    sessions: { get: () => session },
    inject: INJECT,
    effect: (fn) => { const d = fn(); return typeof d === 'function' ? d : () => {}; },
  });
  const turns = JSON.parse(handler({ agent: { id: 's' }, rawInput: JSON.stringify({ action: 'list_json' }) }).text).turns;
  assert.equal(turns.length, 1);
  assert.equal(turns[0].injectedCount, 1, 'only the injected notice counts');
  assert.deepEqual(turns[0].injectedKinds, ['skill-invocation']);
  assert.equal(turns[0].userSeq, 4);
});

await test('a garbage payload is rejected without writing anything', () => {
  const { session, run } = bench();
  const before = session.log.length;
  assert.equal(run({ action: 'trim_tools', userSeq: 9999 }).kind, 'error');
  assert.equal(run({ action: 'nope' }).kind, 'error');
  assert.equal(session.log.length, before);
});

await test('a question typed mid-run never drags the previous call into its span', () => {
  // Q1's tool call is still in flight when Q2 is typed, so Q1's result lands
  // INSIDE Q2's turn. Folding that result would erase Q1's declaration, so the
  // action must refuse instead of corrupting the pairing.
  const session = new FakeSession([
    { type: 'system/message', seq: 0, data: { message: { id: 's', role: 'system', content: [{ type: 'text', text: 'S' }], source: { kind: 'system-prompt' } } }, surfaceOp: 'append' },
    { type: 'turn/start', seq: 1, data: { turn: 1 } },
    { type: 'user/message', seq: 2, data: { id: 'u2', role: 'user', content: [{ type: 'text', text: 'Q1' }], source: { kind: 'user' } }, surfaceOp: 'append' },
    { type: 'assistant/message', seq: 3, data: { turn: 1, step: 1, stream: [], message: { id: 'a3', role: 'assistant', content: [{ type: 'tool-call', id: 'c1', name: 'read', arguments: '{}' }], source: { kind: 'model', provider: 'p', model: 'm' } } }, surfaceOp: 'append' },
    { type: 'tool/call', seq: 4, data: { turn: 1, step: 1, callId: 'c1', name: 'read', arguments: '{}' } },
    { type: 'user/message', seq: 5, data: { id: 'u5', role: 'user', content: [{ type: 'text', text: 'Q2 typed while running' }], source: { kind: 'user' } }, surfaceOp: 'append' },
    { type: 'tool/result', seq: 6, data: { message: { id: 'r6', role: 'tool', toolCallId: 'c1', content: [{ type: 'text', text: 'R1' }], source: { kind: 'tool', callId: 'c1' } } }, surfaceOp: 'append' },
    { type: 'assistant/message', seq: 7, data: { turn: 1, step: 2, stream: [], message: { id: 'a7', role: 'assistant', content: [{ type: 'tool-call', id: 'c2', name: 'read', arguments: '{}' }], source: { kind: 'model', provider: 'p', model: 'm' } } }, surfaceOp: 'append' },
    { type: 'tool/call', seq: 8, data: { turn: 1, step: 2, callId: 'c2', name: 'read', arguments: '{}' } },
    { type: 'tool/result', seq: 9, data: { message: { id: 'r9', role: 'tool', toolCallId: 'c2', content: [{ type: 'text', text: 'R2' }], source: { kind: 'tool', callId: 'c2' } } }, surfaceOp: 'append' },
    { type: 'assistant/message', seq: 10, data: { turn: 1, step: 2, stream: [], message: { id: 'a10', role: 'assistant', content: [{ type: 'text', text: 'A2' }], source: { kind: 'model', provider: 'p', model: 'm' } } }, surfaceOp: 'append' },
    { type: 'turn/end', seq: 11, data: { turn: 1, reason: { kind: 'stop' } } },
  ]);
  let handler = null;
  mod.apply({
    commands: { register: (def) => { handler = def.handler; return () => {}; } },
    sessions: { get: () => session },
    inject: INJECT,
    effect: (fn) => { const d = fn(); return typeof d === 'function' ? d : () => {}; },
  });
  const run = (payload) => handler({ agent: { id: 's' }, rawInput: JSON.stringify(payload) });
  const turns = JSON.parse(run({ action: 'list_json' }).text).turns;
  assert.equal(turns.length, 2);
  const q2 = turns[1];

  const before = session.surface.nodes.slice();
  const del = run({ action: 'delete_turn', userSeq: q2.userSeq, startSeq: q2.startSeq, endSeq: q2.endSeq });
  assert.equal(del.kind, 'error', 'deleting Q2 would swallow Q1\'s call declaration');
  assert.deepEqual(session.surface.nodes, before, 'a refused action must not touch the surface');

  const trim = run({ action: 'trim_tools', userSeq: q2.userSeq, startSeq: q2.startSeq, endSeq: q2.endSeq });
  assert.equal(trim.kind, 'success', trim.text);

  // No result may survive without its declaration: that is the shape a provider
  // rejects, and it is what a span reaching backwards would create.
  const declared = new Set();
  for (const seq of session.surface.nodes) {
    const ev = session.eventAt(seq);
    if (ev.type === 'assistant/message') {
      for (const b of ev.data.message.content) if (b && b.type === 'tool-call') declared.add(b.id);
    }
  }
  for (const seq of session.surface.nodes) {
    const ev = session.eventAt(seq);
    if (ev.type !== 'tool/result') continue;
    assert.ok(declared.has(ev.data.message.toolCallId), `seq ${seq}: orphan tool result`);
  }
});

await test('a fork keeps the tool tallies of the history it inherited', () => {
  // A fork copies the parent prefix, marks the inherited cut, then owns whatever
  // follows. `ownEvents()` skips that prefix, but the model still reads it — so
  // the log tally must not report zero tool calls for inherited questions.
  const parent = buildConversation();
  const forked = new FakeSession([
    ...parent,
    { type: 'session/end-seed', seq: parent.length, data: { inherited: true } },
  ], parent.length + 1);
  forked.append('turn/start', { turn: 4 });
  forked.append('user/message', {
    id: 'fork-q', role: 'user', content: [{ type: 'text', text: 'Q4 新问题' }], source: { kind: 'user' },
  }, { surfaceOp: 'append' });
  forked.append('assistant/message', {
    turn: 4, step: 1, stream: [],
    message: { id: 'fork-a', role: 'assistant', content: [{ type: 'text', text: 'A4 新回答' }], source: { kind: 'model', provider: 'p', model: 'm' } },
  }, { surfaceOp: 'append' });
  forked.append('turn/end', { turn: 4, reason: { kind: 'stop' } });

  let handler = null;
  mod.apply({
    commands: { register: (def) => { handler = def.handler; return () => {}; } },
    sessions: { get: () => forked },
    inject: INJECT,
    effect: (fn) => { const d = fn(); return typeof d === 'function' ? d : () => {}; },
  });
  const run = (payload) => handler({ agent: { id: 's' }, rawInput: JSON.stringify(payload) });
  const turns = JSON.parse(run({ action: 'list_json' }).text).turns;

  assert.equal(turns.length, 4);
  assert.deepEqual(turns.map((t) => t.toolCalls), [1, 1, 0, 0]);
  assert.deepEqual(turns.map((t) => t.logToolCalls), [1, 1, 0, 0], 'inherited questions keep their tally');
  assert.deepEqual(turns.map((t) => t.trimmed), [false, false, false, false]);

  // An inherited question is still trimmable: its nodes are current surface.
  const q1 = turns[0];
  const res = run({ action: 'trim_tools', userSeq: q1.userSeq, startSeq: q1.startSeq, endSeq: q1.endSeq });
  assert.equal(res.kind, 'success', res.text);
  assert.equal(JSON.parse(run({ action: 'list_json' }).text).turns[0].trimmed, true);
});

/* --------------------------------------------------- client half smoke test */

let clientPlugin = null;

/** Load the panel bundle once and build its plugin object. */
async function loadClientPlugin() {
  if (clientPlugin) return clientPlugin;
  const ENTRY_KEY = 'entry:@local/dsh-context-trimmer';
  const registrations = new Map();
  globalThis.window = {
    __CONTEXT_TRIMMER_TEST__: true,
    __ModuleLoader__: {
      load(def) {
        const key = def.chunk === undefined ? `entry:${def.id}` : def.chunk;
        assert.equal(registrations.has(key), false, `duplicate client factory registration: ${key}`);
        registrations.set(key, def);
      },
    },
  };
  const hookState = { values: [], index: 0 };
  const React = {
    createElement: (...args) => ({ args }),
    Fragment: 'Fragment',
    useState: (value) => {
      const index = hookState.index++;
      if (!(index in hookState.values)) {
        hookState.values[index] = typeof value === 'function' ? value() : value;
      }
      return [hookState.values[index], (next) => {
        hookState.values[index] = typeof next === 'function' ? next(hookState.values[index]) : next;
      }];
    },
    useEffect: () => {},
    useMemo: (fn) => fn(),
    useCallback: (fn) => fn,
    useRef: (value) => ({ current: value }),
        useSyncExternalStore: (_subscribe, getSnapshot) => getSnapshot(),
    __resetHooks: () => { hookState.values = []; hookState.index = 0; },
    __beginRender: () => { hookState.index = 0; },
  };
  const MarkdownText = (props) => ({ type: 'markdown-text', props });
  const MarkdownDelegateProvider = (props) => ({ type: 'markdown-delegate-provider', props });
  await import(CLIENT);
  const main = registrations.get(ENTRY_KEY);
  assert.ok(main, 'frontend/client.js must register the entry module with the module loader');
  assert.equal(main.id, '@local/dsh-context-trimmer');
  assert.deepEqual(main.deps, ['./client.notes.js'], 'the entry must declare its package-local notes chunk');

  // Mirror DSH 0.3 ClientModuleSystem: deps are `./client.<name>.js`; every
  // chunk file sits beside the entry and registers `{ id, chunk, deps, factory }`.
  // Arrival loads declared deps transitively before materializing a factory.
  const frontendDir = new URL('./frontend/', import.meta.url);
  const arrived = new Set();
  async function arriveChunk(fileName) {
    if (arrived.has(fileName)) return;
    assert.match(fileName, /^client\.[A-Za-z0-9][A-Za-z0-9._-]*\.js$/, `invalid package-local chunk ${fileName}`);
    assert.notEqual(fileName, 'client.node.js');
    assert.equal(fileName.startsWith('client.node.'), false);
    if (!registrations.has(fileName)) await import(new URL(fileName, frontendDir).href);
    const reg = registrations.get(fileName);
    assert.ok(reg, `${fileName} must register itself through __ModuleLoader__.load`);
    assert.equal(reg.id, '@local/dsh-context-trimmer');
    for (const dep of reg.deps || []) {
      assert.match(dep, /^\.\/client\.[A-Za-z0-9][A-Za-z0-9._-]*\.js$/, `chunk ${fileName} has invalid dep ${dep}`);
      await arriveChunk(dep.slice(2));
    }
    arrived.add(fileName);
  }
  for (const dep of main.deps) await arriveChunk(dep.slice(2));
  assert.ok(arrived.has('client.notes.js'));
  for (const name of ['client.notes.styles.js', 'client.notes.shared.js', 'client.notes.ui.js', 'client.notes.data.js', 'client.notes.cards.js', 'client.notes.modals.js', 'client.notes.page.js', 'client.notes.inject.js']) {
    assert.equal(arrived.has(name), true, `${name} must be reachable from the notes chunk dependency graph`);
  }

  const materialized = new Map();
  function materialize(fileName) {
    if (materialized.has(fileName)) return materialized.get(fileName);
    const reg = registrations.get(fileName);
    assert.ok(reg, `missing registered factory for ${fileName}`);
    const requireChunk = (name) => {
      if (name === 'react') return React;
      if (name === '@deepseek-ai/dsh-client-ui-primitives/client') return { MarkdownText, MarkdownDelegateProvider };
      if (name.startsWith('./')) return materialize(name.slice(2));
      throw new Error(`unexpected chunk require: ${name}`);
    };
    const exports = reg.factory(requireChunk);
    materialized.set(fileName, exports);
    return exports;
  }
  const notesExports = materialize('client.notes.js');
  clientPlugin = main.factory((name) => {
    if (name === 'react') return React;
    if (name === './client.notes.js') return notesExports;
    throw new Error('unexpected require: ' + name);
  });
  clientPlugin.__notes = notesExports;
  clientPlugin.__react = React;
  clientPlugin.__chunkFiles = [...arrived].sort();
  return clientPlugin;
}

await test('the client half loads, declares its services and registers its slots', async () => {
  const plugin = await loadClientPlugin();
  assert.deepEqual(plugin.inject, ['slots', 'remote']);
  assert.ok(plugin.__test, 'the test hook must be exposed when explicitly enabled');

  const registered = [];
  const ctx = {
    inject: (_deps, callback) => { callback({}); return () => {}; },
    slots: {
      inject: (name, register) => { registered.push(name); register(); return () => {}; },
      register: (options) => { registered.push(options.name); return () => {}; },
    },
    effect: (fn) => { const d = fn(); return typeof d === 'function' ? d : () => {}; },
    get: () => undefined,
  };
  const cleanup = plugin.apply(ctx);
  assert.equal(typeof cleanup, 'function');
  assert.ok(registered.includes('conversation.input.right'));
  assert.ok(registered.includes('conversation.composer.dock'));
  assert.ok(registered.includes('sidebar.panellist'), 'the notes chunk registers its own global sidebar entry');
  assert.ok(registered.includes('main'), 'the notes chunk registers its own main page');
  assert.equal(typeof plugin.__notes.registerNotesUi, 'function');
  assert.equal(typeof plugin.__notes.NotesInjectSection, 'function');
  cleanup();
});

await test('the panel folds the same surface as the Host, row for row', async () => {
  const plugin = await loadClientPlugin();
  const shape = (r) => ({
    label: r.label,
    labelEnd: r.labelEnd,
    userSeq: r.userSeq,
    endUserSeq: r.endUserSeq,
    startSeq: r.startSeq,
    endSeq: r.endSeq,
    checkpointSeq: r.checkpointSeq,
    nodeCount: r.nodeCount,
    removed: r.removed,
    compressed: r.compressed,
    running: r.running,
    trimmed: r.trimmed,
    toolCalls: r.toolCalls,
    logToolCalls: r.logToolCalls,
    removedChars: r.removedChars,
    injectedCount: r.injectedCount,
    injectedEphemeral: r.injectedEphemeral,
    injectedDurable: r.injectedDurable,
    injectedStripped: r.injectedStripped,
    // Text is intentionally absent from the Host dump; previews are the panel's
    // job, assembled from its own window. Compare structure only.
  });

  for (const scenario of ['fresh', 'trim', 'delete', 'strip', 'compress']) {
    const { session, run, act } = bench({ injectedMidTurn: scenario === 'strip' });
    if (scenario === 'trim') assert.equal(act('trim_tools', 1).kind, 'success');
    if (scenario === 'delete') assert.equal(act('delete_turn', 2).kind, 'success');
    if (scenario === 'strip') assert.equal(act('strip_injected', 1).kind, 'success');
    if (scenario === 'compress') {
      assert.equal(run({ action: 'compress_turns', from: 1, to: 2, summary: '压缩摘要' }).kind, 'success');
    }

    const hostRows = JSON.parse(run({ action: 'list_json' }).text).turns;
    const entries = session.log.map((event) => ({ type: 'event', event }));
    const clientRows = plugin.__test.buildTurns(entries).turns;
    assert.deepEqual(clientRows.map(shape), hostRows.map(shape), `rows diverged in the ${scenario} case`);
  }
});

await test('compressed rows keep full text locally and fetch it only on demand for old rows', async () => {
  const plugin = await loadClientPlugin();
  const { buildTurns, mergeHostTurns, readHostSummary, summarySeqOf } = plugin.__test;
  const b = deleteBench();
  const summary = '第一段摘要\n\n第二段细节';
  assert.equal(b.run({ action: 'compress_turns', from: 1, to: 2, summary }).kind, 'success');

  const entries = b.session.log.map((event) => ({ type: 'event', event }));
  const local = buildTurns(entries).turns;
  const localRow = local.find((t) => t.compressed);
  assert.ok(localRow);
  assert.ok(Number.isSafeInteger(localRow.checkpointSeq));
  assert.equal(localRow.summaryText,
    `（第 1–2 轮问答已压缩为以下摘要；原文已从上下文中移除）\n${summary}`);
  assert.equal(localRow.assistant.includes('\n'), false, 'collapsed preview stays compact');
  assert.equal(summarySeqOf(localRow), localRow.checkpointSeq);

  const hostRows = JSON.parse(b.run({ action: 'list_json' }).text).turns;
  const hostRow = hostRows.find((t) => t.compressed);
  assert.equal(hostRow.checkpointSeq, localRow.checkpointSeq);
  assert.equal(Object.hasOwn(hostRow, 'summaryText'), false);
  const merged = mergeHostTurns(hostRows, local).find((t) => t.compressed);
  assert.equal(merged.summaryText, localRow.summaryText);
  const oldOnly = mergeHostTurns(hostRows, []).find((t) => t.compressed);
  assert.equal(oldOnly.summaryText, '', 'a row outside the window starts without local text');
  assert.equal(oldOnly.checkpointSeq, localRow.checkpointSeq, 'the Host still identifies the checkpoint');

  const reply = JSON.parse(b.run({
    action: 'compressed_summary', checkpointSeq: hostRow.checkpointSeq,
  }).text);
  const snapshot = {
    entries: [
      { type: 'event', event: { type: 'command/done', seq: 500, data: { kind: 'success', text: JSON.stringify(reply) } } },
    ],
  };
  assert.equal(readHostSummary(snapshot, 500, hostRow.checkpointSeq), null, 'replies at or before the captured tail are ignored');
  assert.equal(readHostSummary(snapshot, 499, hostRow.checkpointSeq + 1), null, 'exact checkpoint only');
  const fresh = {
    entries: [
      ...snapshot.entries,
      { type: 'event', event: { type: 'command/done', seq: 503, data: { kind: 'success', text: JSON.stringify(reply) } } },
    ],
  };
  assert.equal(readHostSummary(fresh, 500, hostRow.checkpointSeq).text, localRow.summaryText);
});

await test('the settle rule recognises a landed action and ignores an unchanged surface', async () => {
  const plugin = await loadClientPlugin();
  const { settledFeedback } = plugin.__test;

  const pendingStrip = {
    id: 1, label: 2, userSeq: 7, action: 'strip_injected',
    beforeTrimmed: false, beforeInjected: 2, beforeTools: 0,
  };
  // Unchanged count → still pending; the durable second step lands as a drop.
  assert.equal(settledFeedback(pendingStrip, [{ userSeq: 7, injectedCount: 2, trimmed: false }]), null);
  // The ephemeral step: 2 → 1.
  assert.equal(settledFeedback(pendingStrip, [{ userSeq: 7, injectedCount: 1, trimmed: false }]).kind, 'ok');
  // The durable step: 1 → 0.
  assert.equal(settledFeedback(pendingStrip, [{ userSeq: 7, injectedCount: 0, trimmed: false }]).kind, 'ok');

  const pendingDelete = {
    id: 2, label: 2, userSeq: 7, action: 'delete_turn',
    beforeTrimmed: false, beforeStripped: false, beforeInjected: 0, beforeTools: 1,
  };
  assert.equal(settledFeedback(pendingDelete, [{ label: 1, userSeq: 2 }, { label: 2, userSeq: 7 }]), null);
  assert.equal(
    settledFeedback(pendingDelete, [{ label: 1, userSeq: 2 }, { label: 2, userSeq: null, removed: true }]).kind,
    'ok',
  );
  assert.equal(settledFeedback(pendingDelete, [{ label: 1, userSeq: 2 }]).kind, 'ok');
});

await test('buttons disappear exactly when the action has nothing left to do', async () => {
  const plugin = await loadClientPlugin();
  const { rowActions } = plugin.__test;

  // The bug this locks: the log still holds 122 tool calls after a trim, so a
  // log-based gate kept offering "trim" on an already-trimmed row.
  const trimmed = rowActions({ trimmed: true, toolCalls: 0, logToolCalls: 122, injectedEphemeral: 0, injectedDurable: 0 });
  assert.equal(trimmed.canTrim, false);
  assert.equal(trimmed.canStrip, false);

  const fresh = rowActions({ trimmed: false, toolCalls: 3, logToolCalls: 3, injectedEphemeral: 2, injectedDurable: 1 });
  assert.equal(fresh.canTrim, true);
  assert.equal(fresh.canStrip, true);
  assert.equal(fresh.includeDurable, false, 'the ephemeral step comes first');

  const durableOnly = rowActions({ trimmed: true, toolCalls: 0, injectedEphemeral: 0, injectedDurable: 1 });
  assert.equal(durableOnly.canTrim, false);
  assert.equal(durableOnly.canStrip, false, 'no ephemeral carrier left');
  assert.equal(durableOnly.canStripDurable, true);
  assert.equal(durableOnly.includeDurable, true);

  const running = rowActions({ running: true, toolCalls: 3, injectedEphemeral: 1 });
  assert.equal(running.canTrim, false);
  assert.equal(running.canStrip, false);

  const removed = rowActions({ removed: true, toolCalls: 3, injectedEphemeral: 1 });
  assert.equal(removed.canTrim, false);
  assert.equal(removed.canStrip, false);
});

await test('the settle rule recognises a landed trim', async () => {
  const plugin = await loadClientPlugin();
  const { settledFeedback } = plugin.__test;
  const pendingTrim = {
    id: 3, label: 1, userSeq: 8, action: 'trim_tools',
    beforeTrimmed: false, beforeInjected: 0, beforeTools: 12,
  };
  assert.equal(settledFeedback(pendingTrim, [{ userSeq: 8, trimmed: false }]), null);
  const ok = settledFeedback(pendingTrim, [{ userSeq: 8, trimmed: true, toolCalls: 0, removedChars: 9 }]);
  assert.equal(ok.kind, 'ok');
  assert.match(ok.text, /已修剪第 1 轮/);
});

await test('the settle rule recognises a landed compression and compressed rows are inert', async () => {
  const plugin = await loadClientPlugin();
  const { settledFeedback, rowActions } = plugin.__test;
  const pending = { id: 4, action: 'compress_turns', label: 1, labelEnd: 2, fromLabel: 1, toLabel: 2 };
  assert.equal(settledFeedback(pending, [{ label: 1, labelEnd: 1, compressed: false }]), null);
  const landed = settledFeedback(pending, [{ label: 1, labelEnd: 2, compressed: true }]);
  assert.equal(landed.kind, 'ok');
  assert.match(landed.text, /第 1–2 轮/);

  const inert = rowActions({ compressed: true, removed: false, running: false, toolCalls: 3, injectedDurable: 1 });
  assert.equal(inert.canTrim, false);
  assert.equal(inert.canDelete, false);
  assert.equal(inert.canStrip, false);
  assert.equal(inert.canStripDurable, false);
});

await test('the panel parses x-y and sends a compression-suggestion request to the model', async () => {
  const plugin = await loadClientPlugin();
  const { parseTurnRange, compressionPrompt, sendPromptToModel } = plugin.__test;

  assert.deepEqual(parseTurnRange('3-7'), { from: 3, to: 7 });
  assert.deepEqual(parseTurnRange(' 2 '), { from: 2, to: 2 });
  assert.ok(parseTurnRange('7-3').error, 'reversed range is refused');
  assert.ok(parseTurnRange('abc').error, 'garbage is refused');
  assert.ok(parseTurnRange('0-2').error, 'zero is refused');

  const prompt = compressionPrompt(3, 7);
  assert.match(prompt, /第 3–7 轮/);
  assert.match(prompt, /不要调用 compress_turns 写入/);

  const calls = [];
  const session = {
    async prompt(content, mode) {
      calls.push({ content, mode });
      return { ok: true };
    },
  };
  const ctx = {
    get(name) {
      return name === 'sessions'
        ? { binding: () => ({ session }) }
        : undefined;
    },
  };
  await sendPromptToModel(ctx, 's1', prompt);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].mode, 'queue');
  assert.equal(calls[0].content[0].type, 'text');
  assert.match(calls[0].content[0].text, /压缩建议/);

  const used = [];
  const fallbackSessions = {
    async using(id, options, fn) {
      used.push({ id, options });
      return fn({ binding: { session } });
    },
  };
  await sendPromptToModel(
    { get: (name) => (name === 'sessions' ? fallbackSessions : undefined) },
    's1',
    'hello',
  );
  assert.equal(used[0].id, 's1');
  assert.equal(used[0].options.source, 'gateway');

  const badCtx = {
    get: (name) => (name === 'sessions'
      ? { binding: () => ({ session: { async prompt() { return { ok: false, error: { message: 'denied' } }; } } }) }
      : undefined),
  };
  await assert.rejects(() => sendPromptToModel(badCtx, 's1', 'hello'), /denied/);
});

await test('the panel folds a stock checkpoint the same way the Host does', async () => {
  const plugin = await loadClientPlugin();
  const { session, run } = bench();
  // A real checkpoint from another writer, before the first question.
  const target = session.surface.nodes[1];
  const start = session.append('compaction/start', { compactionId: 'real', turn: null });
  const summary = session.append('compaction/summary', {
    compactionId: 'real',
    summary: [{ type: 'text', text: 'real summary' }],
    shadowedRange: { start: target, end: target },
    shadowedSeqs: [target],
    shadowedTokenCount: 1,
  });
  session.append('user/message', {
    id: 'real-cp', role: 'user', content: [{ type: 'text', text: 'real summary' }],
    source: { kind: 'compact-checkpoint', compactionId: 'real' },
  }, {
    surfaceOp: { op: 'replace', startSeq: target, endSeq: target },
    sourceEventSeqs: [start.seq, summary.seq, target],
  });
  session.append('compaction/end', { compactionId: 'real', turn: null });

  const hostRows = JSON.parse(run({ action: 'list_json' }).text).turns;
  const entries = session.log.map((event) => ({ type: 'event', event }));
  const clientRows = plugin.__test.buildTurns(entries).turns;
  // The Host dump omits conversation text on purpose (it is persisted in the
  // log); the panel supplies previews from its own window. Compare the shared
  // structural fields, then assert the omission explicitly.
  const shape = (r) => JSON.stringify({
    label: r.label, userSeq: r.userSeq, startSeq: r.startSeq, endSeq: r.endSeq,
    nodeCount: r.nodeCount, removed: r.removed, running: r.running, trimmed: r.trimmed,
    toolCalls: r.toolCalls, logToolCalls: r.logToolCalls, removedChars: r.removedChars,
    injectedCount: r.injectedCount, injectedEphemeral: r.injectedEphemeral,
    injectedDurable: r.injectedDurable, injectedStripped: r.injectedStripped,
  });
  for (const row of hostRows) {
    assert.equal(row.user, undefined, 'the Host dump must not carry question text');
    assert.equal(row.assistant, undefined, 'the Host dump must not carry answer text');
  }
  assert.equal(clientRows.length, hostRows.length);
  for (let i = 0; i < hostRows.length; i += 1) {
    assert.equal(shape(clientRows[i]), shape(hostRows[i]), `row ${i} diverged`);
  }
});

await test('two separate ephemeral bursts become two transactions, both valid', () => {
  const session = new FakeSession([
    { type: 'system/message', seq: 0, data: { message: { id: 's', role: 'system', content: [{ type: 'text', text: 'S' }], source: { kind: 'system-prompt' } } }, surfaceOp: 'append' },
    { type: 'user/message', seq: 1, data: { id: 'i1', role: 'user', content: [{ type: 'text', text: 't1' }], source: { kind: 'time-context' } }, surfaceOp: 'append' },
    { type: 'user/message', seq: 2, data: { id: 'u2', role: 'user', content: [{ type: 'text', text: 'Q' }], source: { kind: 'user' } }, surfaceOp: 'append' },
    { type: 'assistant/message', seq: 3, data: { turn: 1, step: 1, stream: [], message: { id: 'a3', role: 'assistant', content: [{ type: 'text', text: 'A' }], source: { kind: 'model', provider: 'p', model: 'm' } } }, surfaceOp: 'append' },
    { type: 'user/message', seq: 4, data: { id: 'i4', role: 'user', content: [{ type: 'text', text: 't2' }], source: { kind: 'time-context' } }, surfaceOp: 'append' },
    { type: 'assistant/message', seq: 5, data: { turn: 1, step: 1, stream: [], message: { id: 'a5', role: 'assistant', content: [{ type: 'text', text: 'B' }], source: { kind: 'model', provider: 'p', model: 'm' } } }, surfaceOp: 'append' },
    { type: 'user/message', seq: 6, data: { id: 'u6', role: 'user', content: [{ type: 'text', text: 'Q2' }], source: { kind: 'user' } }, surfaceOp: 'append' },
  ]);
  let handler = null;
  mod.apply({
    commands: { register: (def) => { handler = def.handler; return () => {}; } },
    sessions: { get: () => session },
    inject: INJECT,
    effect: (fn) => { const d = fn(); return typeof d === 'function' ? d : () => {}; },
  });
  const run = (payload) => handler({ agent: { id: 's' }, rawInput: JSON.stringify(payload) });
  const before = JSON.parse(run({ action: 'list_json' }).text).turns[0];
  assert.equal(before.injectedEphemeral, 2);

  const beforeSeq = session.log.length;
  const res = run({ action: 'strip_injected', userSeq: 2, startSeq: 1, endSeq: 5 });
  assert.equal(res.kind, 'success', res.text);
  const written = session.log.slice(beforeSeq).map((e) => e.type);
  assert.deepEqual(written, [
    'compaction/start', 'compaction/summary', 'user/message', 'compaction/end',
    'compaction/start', 'compaction/summary', 'user/message', 'compaction/end',
  ]);
  assert.equal(session.compaction, null);
  const after = JSON.parse(run({ action: 'list_json' }).text).turns[0];
  assert.equal(after.injectedCount, 0);
  assert.equal(after.injectedStripped, true);
});

await test('a stock compaction before the first surviving question stays a boundary', () => {
  // Real shape after an auto/manual compaction: the checkpoint lands where the
  // compacted region started, which can be BEFORE every surviving question, and
  // the retained tail may end with an assistant that declares a call. Neither
  // may become part of the next turn, or its delete/trim is refused forever.
  const ev = [];
  let s = 0;
  const push = (e) => { e.seq = s++; ev.push(e); return e; };
  push({ type: 'system/message', data: { message: { id: 'sys', role: 'system', content: [{ type: 'text', text: 'S' }], source: { kind: 'system-prompt' } } }, surfaceOp: 'append' });
  push({ type: 'user/message', data: { id: 'u1', role: 'user', content: [{ type: 'text', text: 'Q1 (compacted away)' }], source: { kind: 'user' } }, surfaceOp: 'append' });
  push({ type: 'assistant/message', data: { turn: 1, step: 1, stream: [], message: { id: 'a2', role: 'assistant', content: [{ type: 'tool-call', id: 'c1', name: 'read', arguments: '{}' }], source: { kind: 'model', provider: 'p', model: 'm' } } }, surfaceOp: 'append' });
  push({ type: 'tool/result', data: { message: { id: 'r3', role: 'tool', toolCallId: 'c1', content: [{ type: 'text', text: 'R1' }], source: { kind: 'tool', callId: 'c1' } } }, surfaceOp: 'append' });
  const cpStart = push({ type: 'compaction/start', data: { compactionId: 'stock', sourceCommandId: 'cmd-x', turn: null } });
  const cpSummary = push({ type: 'compaction/summary', data: {
    compactionId: 'stock', sourceCommandId: 'cmd-x',
    summary: [{ type: 'text', text: 'stock summary' }],
    shadowedRange: { start: 1, end: 3 }, shadowedSeqs: [1, 2, 3], shadowedTokenCount: 42,
    provider: 'p', model: 'm',
  } });
  const cp = push({ type: 'user/message', data: { id: 'cp', role: 'user', content: [{ type: 'text', text: 'stock summary' }], source: { kind: 'compact-checkpoint', compactionId: 'stock', sourceCommandId: 'cmd-x' } }, surfaceOp: { op: 'replace', startSeq: 1, endSeq: 3 }, sourceEventSeqs: [cpStart.seq, cpSummary.seq, 1, 2, 3] });
  push({ type: 'compaction/end', data: { compactionId: 'stock', sourceCommandId: 'cmd-x', turn: null } });
  // Retained tail: an assistant that declares a call, its result, then the next question.
  const retained = push({ type: 'assistant/message', data: { turn: 2, step: 1, stream: [], message: { id: 'a6', role: 'assistant', content: [{ type: 'text', text: 'retained step' }, { type: 'tool-call', id: 'c2', name: 'read', arguments: '{}' }], source: { kind: 'model', provider: 'p', model: 'm' } } }, surfaceOp: 'append' });
  const retainedResult = push({ type: 'tool/result', data: { message: { id: 'r7', role: 'tool', toolCallId: 'c2', content: [{ type: 'text', text: 'R2' }], source: { kind: 'tool', callId: 'c2' } } }, surfaceOp: 'append' });
  const q = push({ type: 'user/message', data: { id: 'u8', role: 'user', content: [{ type: 'text', text: 'Q2 (first surviving question)' }], source: { kind: 'user' } }, surfaceOp: 'append' });
  push({ type: 'assistant/message', data: { turn: 3, step: 1, stream: [], message: { id: 'a9', role: 'assistant', content: [{ type: 'text', text: 'A2' }, { type: 'tool-call', id: 'c3', name: 'read', arguments: '{}' }], source: { kind: 'model', provider: 'p', model: 'm' } } }, surfaceOp: 'append' });
  push({ type: 'tool/result', data: { message: { id: 'r10', role: 'tool', toolCallId: 'c3', content: [{ type: 'text', text: 'R3' }], source: { kind: 'tool', callId: 'c3' } } }, surfaceOp: 'append' });
  push({ type: 'assistant/message', data: { turn: 3, step: 1, stream: [], message: { id: 'a11', role: 'assistant', content: [{ type: 'text', text: 'A2 final' }], source: { kind: 'model', provider: 'p', model: 'm' } } }, surfaceOp: 'append' });

  const session = new FakeSession(ev);
  let handler = null;
  mod.apply({
    commands: { register: (def) => { handler = def.handler; return () => {}; } },
    sessions: { get: () => session },
    inject: INJECT,
    effect: (fn) => { const d = fn(); return typeof d === 'function' ? d : () => {}; },
    get: () => undefined,
  });
  const run = (payload) => handler({ agent: { id: 's' }, rawInput: JSON.stringify(payload) });
  const turns = JSON.parse(run({ action: 'list_json' }).text).turns;
  assert.equal(turns.length, 1);
  const row = turns[0];
  assert.equal(row.userSeq, q.seq, 'the row starts at its own question');
  assert.notEqual(row.startSeq, cp.seq, 'the foreign checkpoint must not be the row start');
  assert.equal(row.canDelete, true, 'the first surviving question must stay deletable');
  assert.equal(row.canTrim, true);

  const trimmed = run({ action: 'trim_tools', userSeq: row.userSeq, startSeq: row.startSeq, endSeq: row.endSeq });
  assert.equal(trimmed.kind, 'success', trimmed.text);
  assert.ok(session.surface.nodes.includes(cp.seq), 'the compaction checkpoint must survive');
  assert.ok(session.surface.nodes.includes(retained.seq), 'the retained tail must survive');
  assert.ok(session.surface.nodes.includes(retainedResult.seq));
  assert.deepEqual(pairingProblems(session), []);
});

await test('a CLOSED turn with an unanswered call is refused by the unsettled guard', () => {
  // No open turn here: only `hasUnsettledToolCall` can refuse, which is exactly
  // what the "running" fast path used to hide.
  const session = new FakeSession([
    { type: 'system/message', seq: 0, data: { message: { id: 's', role: 'system', content: [{ type: 'text', text: 'S' }], source: { kind: 'system-prompt' } } }, surfaceOp: 'append' },
    { type: 'turn/start', seq: 1, data: { turn: 1 } },
    { type: 'user/message', seq: 2, data: { id: 'u2', role: 'user', content: [{ type: 'text', text: 'Q' }], source: { kind: 'user' } }, surfaceOp: 'append' },
    { type: 'assistant/message', seq: 3, data: { turn: 1, step: 1, stream: [], message: { id: 'a3', role: 'assistant', content: [{ type: 'text', text: 'calling' }, { type: 'tool-call', id: 'c9', name: 'bash', arguments: '{}' }], source: { kind: 'model', provider: 'p', model: 'm' } } }, surfaceOp: 'append' },
    { type: 'tool/call', seq: 4, data: { turn: 1, step: 1, callId: 'c9', name: 'bash', arguments: '{}' } },
    { type: 'turn/end', seq: 5, data: { turn: 1, reason: { kind: 'aborted' } } },
  ]);
  let handler = null;
  mod.apply({
    commands: { register: (def) => { handler = def.handler; return () => {}; } },
    sessions: { get: () => session },
    inject: INJECT,
    effect: (fn) => { const d = fn(); return typeof d === 'function' ? d : () => {}; },
    get: () => undefined,
  });
  const run = (payload) => handler({ agent: { id: 's' }, rawInput: JSON.stringify(payload) });
  const row = JSON.parse(run({ action: 'list_json' }).text).turns[0];
  assert.equal(row.running, false);
  assert.equal(row.canTrim, false);
  assert.match(row.trimReason, /未返回结果/);
  assert.equal(row.canDelete, false);
  assert.match(row.deleteReason, /未返回结果/);

  const before = session.log.length;
  const res = run({ action: 'trim_tools', userSeq: 2, startSeq: 2, endSeq: 3 });
  assert.equal(res.kind, 'error');
  assert.match(res.text, /未返回结果/);
  assert.equal(session.log.length, before);
});

await test('a running turn with nothing to trim still refuses delete', () => {
  // Kills the "never running" mutation: without the running flag this delete
  // would be accepted (no tools, no unsettled call).
  const session = new FakeSession([
    { type: 'system/message', seq: 0, data: { message: { id: 's', role: 'system', content: [{ type: 'text', text: 'S' }], source: { kind: 'system-prompt' } } }, surfaceOp: 'append' },
    { type: 'turn/start', seq: 1, data: { turn: 1 } },
    { type: 'user/message', seq: 2, data: { id: 'u2', role: 'user', content: [{ type: 'text', text: 'Q1' }], source: { kind: 'user' } }, surfaceOp: 'append' },
    { type: 'assistant/message', seq: 3, data: { turn: 1, step: 1, stream: [], message: { id: 'a3', role: 'assistant', content: [{ type: 'text', text: 'A1' }], source: { kind: 'model', provider: 'p', model: 'm' } } }, surfaceOp: 'append' },
    { type: 'turn/end', seq: 4, data: { turn: 1, reason: { kind: 'stop' } } },
    { type: 'turn/start', seq: 5, data: { turn: 2 } },
    { type: 'user/message', seq: 6, data: { id: 'u6', role: 'user', content: [{ type: 'text', text: 'Q2 (being answered)' }], source: { kind: 'user' } }, surfaceOp: 'append' },
  ]);
  let handler = null;
  mod.apply({
    commands: { register: (def) => { handler = def.handler; return () => {}; } },
    sessions: { get: () => session },
    inject: INJECT,
    effect: (fn) => { const d = fn(); return typeof d === 'function' ? d : () => {}; },
    get: () => undefined,
  });
  const run = (payload) => handler({ agent: { id: 's' }, rawInput: JSON.stringify(payload) });
  const row = JSON.parse(run({ action: 'list_json' }).text).turns.find((r) => r.userSeq === 6);
  assert.equal(row.running, true);
  assert.equal(row.canDelete, false);
  assert.match(row.deleteReason, /进行中/);
  const res = run({ action: 'delete_turn', userSeq: 6, startSeq: 6, endSeq: 6 });
  assert.equal(res.kind, 'error');
  assert.match(res.text, /进行中/);
});

await test('the transaction carries the command id and the request route', () => {
  const { session, run, row } = bench();
  const q1 = row(1);
  const before = session.log.length;
  const res = run({ action: 'trim_tools', userSeq: q1.userSeq, startSeq: q1.startSeq, endSeq: q1.endSeq }, { commandId: 'cmd-test-1' });
  assert.equal(res.kind, 'success', res.text);
  const written = session.log.slice(before);
  for (const ev of written) {
    const command = ev.type === 'user/message' ? (ev.data.source || {}).sourceCommandId : ev.data.sourceCommandId;
    assert.equal(command, 'cmd-test-1', `${ev.type} must carry the command id`);
  }
  const summary = written.find((e) => e.type === 'compaction/summary');
  assert.equal(summary.data.provider, 'deepseek');
  assert.equal(summary.data.model, 'deepseek-v3');
  assert.match(summary.data.summary[0].text, /用户手动修剪第 1 轮/);
});

await test('the harness token meter decides shadowedTokenCount when present', () => {
  const meter = {
    measure: () => ({ nodes: [], totalTokens: 0 }),
  };
  const benchMeter = {
    measure: (session) => ({
      nodes: session.surface.nodes.map((seq) => ({ seq, heuristicTokens: 11 })),
      totalTokens: 0,
    }),
  };
  const a = bench({ meter: benchMeter });
  const q1 = a.row(1);
  const before = a.session.log.length;
  const res = a.run({ action: 'trim_tools', userSeq: q1.userSeq, startSeq: q1.startSeq, endSeq: q1.endSeq });
  assert.equal(res.kind, 'success', res.text);
  const summary = a.session.log.slice(before).find((e) => e.type === 'compaction/summary');
  assert.equal(summary.data.shadowedTokenCount, summary.data.shadowedSeqs.length * 11);
  void meter;
});

await test('a foreign checkpoint ends the previous turn and drops stale pending context', () => {
  // Two shapes the barrier rule exists for:
  //  (A) injected context, then a checkpoint that compacted it away, then a
  //      question: the stale injection must not be adopted by that question.
  //  (B) a checkpoint AFTER a turn's answer, then another question: the earlier
  //      turn ends at its own last node, so it stays delete/trim-able.
  const ev = [];
  let s = 0;
  const push = (e) => { e.seq = s++; ev.push(e); return e; };
  const sys = push({ type: 'system/message', data: { message: { id: 'sys', role: 'system', content: [{ type: 'text', text: 'S' }], source: { kind: 'system-prompt' } } }, surfaceOp: 'append' });
  const injA = push({ type: 'user/message', data: { id: 'ia', role: 'user', content: [{ type: 'text', text: 'stale time' }], source: { kind: 'time-context' } }, surfaceOp: 'append' });
  // An older turn's tail that a later compaction will swallow, so the checkpoint
  // lands AFTER the injection but before the first surviving question.
  const aOld = push({ type: 'assistant/message', data: { turn: 1, step: 1, stream: [], message: { id: 'aOld', role: 'assistant', content: [{ type: 'text', text: 'old' }, { type: 'tool-call', id: 'c0', name: 'read', arguments: '{}' }], source: { kind: 'model', provider: 'p', model: 'm' } } }, surfaceOp: 'append' });
  const rOld = push({ type: 'tool/result', data: { message: { id: 'rOld', role: 'tool', toolCallId: 'c0', content: [{ type: 'text', text: 'R0' }], source: { kind: 'tool', callId: 'c0' } } }, surfaceOp: 'append' });
  const u1 = push({ type: 'user/message', data: { id: 'u1', role: 'user', content: [{ type: 'text', text: 'Q1' }], source: { kind: 'user' } }, surfaceOp: 'append' });
  const a1 = push({ type: 'assistant/message', data: { turn: 1, step: 1, stream: [], message: { id: 'a1', role: 'assistant', content: [{ type: 'text', text: 'A1' }, { type: 'tool-call', id: 'c1', name: 'read', arguments: '{}' }], source: { kind: 'model', provider: 'p', model: 'm' } } }, surfaceOp: 'append' });
  const r1 = push({ type: 'tool/result', data: { message: { id: 'r1', role: 'tool', toolCallId: 'c1', content: [{ type: 'text', text: 'R1' }], source: { kind: 'tool', callId: 'c1' } } }, surfaceOp: 'append' });
  const a1b = push({ type: 'assistant/message', data: { turn: 1, step: 1, stream: [], message: { id: 'a1b', role: 'assistant', content: [{ type: 'text', text: 'A1 final' }], source: { kind: 'model', provider: 'p', model: 'm' } } }, surfaceOp: 'append' });
  const u2 = push({ type: 'user/message', data: { id: 'u2', role: 'user', content: [{ type: 'text', text: 'Q2' }], source: { kind: 'user' } }, surfaceOp: 'append' });
  const a2 = push({ type: 'assistant/message', data: { turn: 2, step: 1, stream: [], message: { id: 'a2', role: 'assistant', content: [{ type: 'text', text: 'A2' }], source: { kind: 'model', provider: 'p', model: 'm' } } }, surfaceOp: 'append' });
  void sys; void u1; void a1; void r1; void a1b; void injA;

  const compact = (id, startSeq, endSeq, seqs) => {
    const st = push({ type: 'compaction/start', data: { compactionId: id, sourceCommandId: `cmd-${id}`, turn: null } });
    const sm = push({ type: 'compaction/summary', data: {
      compactionId: id, sourceCommandId: `cmd-${id}`,
      summary: [{ type: 'text', text: `${id} summary` }],
      shadowedRange: { start: startSeq, end: endSeq },
      shadowedSeqs: seqs, shadowedTokenCount: 1, provider: 'p', model: 'm',
    } });
    const cp = push({ type: 'user/message', data: { id: `${id}-cp`, role: 'user', content: [{ type: 'text', text: `${id} summary` }], source: { kind: 'compact-checkpoint', compactionId: id, sourceCommandId: `cmd-${id}` } }, surfaceOp: { op: 'replace', startSeq, endSeq }, sourceEventSeqs: [st.seq, sm.seq, ...seqs] });
    push({ type: 'compaction/end', data: { compactionId: id, sourceCommandId: `cmd-${id}`, turn: null } });
    return cp;
  };
  const cpA = compact('a', aOld.seq, rOld.seq, [aOld.seq, rOld.seq]); // checkpoint lands after the stale injection
  // (B) a second checkpoint after Q2's answer, then Q3.
  const u3 = push({ type: 'user/message', data: { id: 'u3', role: 'user', content: [{ type: 'text', text: 'Q3' }], source: { kind: 'user' } }, surfaceOp: 'append' });
  const cpB = compact('b', u3.seq, u3.seq, [u3.seq]); // replaces Q3's question, so Q1/Q2 rows end before it
  const u4 = push({ type: 'user/message', data: { id: 'u4', role: 'user', content: [{ type: 'text', text: 'Q4' }], source: { kind: 'user' } }, surfaceOp: 'append' });

  const session = new FakeSession(ev);
  let handler = null;
  mod.apply({
    commands: { register: (def) => { handler = def.handler; return () => {}; } },
    sessions: { get: () => session },
    inject: INJECT,
    effect: (fn) => { const d = fn(); return typeof d === 'function' ? d : () => {}; },
    get: () => undefined,
  });
  const run = (payload) => handler({ agent: { id: 's' }, rawInput: JSON.stringify(payload) });
  const turns = JSON.parse(run({ action: 'list_json' }).text).turns;
  const q1row = turns.find((r) => r.userSeq === u1.seq);
  assert.ok(q1row, 'Q1 keeps its row');
  assert.equal(q1row.injectedCount, 0, 'the compacted-away injection must not be adopted');
  assert.equal(q1row.startSeq, u1.seq);
  assert.equal(q1row.canDelete, true, 'Q1 ends before the later checkpoint');
  assert.equal(q1row.canTrim, true);

  const del = run({ action: 'delete_turn', userSeq: q1row.userSeq, startSeq: q1row.startSeq, endSeq: q1row.endSeq });
  assert.equal(del.kind, 'success', del.text);
  assert.ok(session.surface.nodes.includes(cpA.seq), 'checkpoint A survives');
  assert.ok(session.surface.nodes.includes(cpB.seq), 'checkpoint B survives');
  void u4;
});

await test('an assistant preview shows the answer, not the reasoning block', async () => {
  // Real shape: one assistant/message carries [reasoning, text]. `textOf` joins
  // both, so a preview built from it would show the model's private reasoning.
  const session = new FakeSession([
    { type: 'system/message', seq: 0, data: { message: { id: 's', role: 'system', content: [{ type: 'text', text: 'S' }], source: { kind: 'system-prompt' } } }, surfaceOp: 'append' },
    { type: 'user/message', seq: 1, data: { id: 'u1', role: 'user', content: [{ type: 'text', text: 'Q' }], source: { kind: 'user' } }, surfaceOp: 'append' },
    {
      type: 'assistant/message',
      seq: 2,
      data: {
        turn: 1, step: 1, stream: [],
        message: {
          id: 'a2', role: 'assistant',
          content: [
            { type: 'reasoning', text: 'THINKING INTERNALS' },
            { type: 'text', text: 'THE VISIBLE ANSWER' },
            { type: 'tool-call', id: 'c1', name: 'read', arguments: '{}' },
          ],
          source: { kind: 'model', provider: 'p', model: 'm' },
        },
      },
      surfaceOp: 'append',
    },
    { type: 'tool/call', seq: 3, data: { turn: 1, step: 1, callId: 'c1', name: 'read', arguments: '{}' } },
    { type: 'tool/result', seq: 4, data: { message: { id: 'r4', role: 'tool', toolCallId: 'c1', content: [{ type: 'text', text: 'R' }], source: { kind: 'tool', callId: 'c1' } } }, surfaceOp: 'append' },
  ]);
  let handler = null;
  mod.apply({
    commands: { register: (def) => { handler = def.handler; return () => {}; } },
    sessions: { get: () => session },
    inject: INJECT,
    effect: (fn) => { const d = fn(); return typeof d === 'function' ? d : () => {}; },
  });
  const run = (payload) => handler({ agent: { id: 's' }, rawInput: JSON.stringify(payload) });
  // The preview now comes from the panel's own fold, since the Host dump carries
  // no conversation text. Both paths must exclude the reasoning block.
  const plugin = await loadClientPlugin();
  const entries = session.log.map((event) => ({ type: 'event', event }));
  const clientRow = plugin.__test.buildTurns(entries).turns[0];
  assert.equal(clientRow.assistant.includes('THINKING'), false, 'reasoning must not leak into the preview');
  assert.ok(clientRow.assistant.startsWith('THE VISIBLE ANSWER'), clientRow.assistant);
  const hostRow = JSON.parse(run({ action: 'list_json' }).text).turns[0];
  assert.equal(hostRow.assistant, undefined, 'the Host dump must not carry answer text');

  // And the human report keeps the same preview semantics.
  const human = run({ action: 'list' }).text;
  assert.equal(human.includes('THINKING INTERNALS'), false, 'reasoning must not reach the report');
  assert.ok(human.includes('THE VISIBLE ANSWER'), human.slice(0, 400));

  // And the trim keeps exactly the text block.
  const res = run({ action: 'trim_tools', userSeq: 1, startSeq: 2, endSeq: 4 });
  assert.equal(res.kind, 'success', res.text);
  const checkpoint = session.log.find((e) => e.type === 'user/message' && e.data.source.kind === 'compact-checkpoint');
  assert.deepEqual(checkpoint.data.content, [{ type: 'text', text: 'THE VISIBLE ANSWER' }]);
});
await test('a spoofed text tag confers no ownership', () => {
  // A stock compaction summary is MODEL TEXT: a later summarization pass can
  // quote our old tag, and prompt injection can shape it. Ownership must come
  // from the structured `trimmer` field only, so this checkpoint stays foreign —
  // and a foreign checkpoint is a boundary, which keeps turn 1 deletable while
  // the spoofed summary survives.
  const session = new FakeSession([
    { type: 'system/message', seq: 0, data: { message: { id: 's', role: 'system', content: [{ type: 'text', text: 'S' }], source: { kind: 'system-prompt' } } }, surfaceOp: 'append' },
    { type: 'user/message', seq: 1, data: { id: 'u1', role: 'user', content: [{ type: 'text', text: 'Q1' }], source: { kind: 'user' } }, surfaceOp: 'append' },
    { type: 'assistant/message', seq: 2, data: { turn: 1, step: 1, stream: [], message: { id: 'a2', role: 'assistant', content: [{ type: 'text', text: 'A1' }, { type: 'tool-call', id: 'c1', name: 'read', arguments: '{}' }], source: { kind: 'model', provider: 'p', model: 'm' } } }, surfaceOp: 'append' },
    { type: 'tool/result', seq: 3, data: { message: { id: 'r3', role: 'tool', toolCallId: 'c1', content: [{ type: 'text', text: 'R1' }], source: { kind: 'tool', callId: 'c1' } } }, surfaceOp: 'append' },
    { type: 'assistant/message', seq: 4, data: { turn: 1, step: 1, stream: [], message: { id: 'a4', role: 'assistant', content: [{ type: 'text', text: 'A1 final' }], source: { kind: 'model', provider: 'p', model: 'm' } } }, surfaceOp: 'append' },
    { type: 'user/message', seq: 5, data: { id: 'u5', role: 'user', content: [{ type: 'text', text: 'Q2 (will be compacted)' }], source: { kind: 'user' } }, surfaceOp: 'append' },
  ]);
  const spoof = '[context-trimmer v1 mode=trim label=1] malicious';
  const st = session.append('compaction/start', { compactionId: 'spoof', turn: null });
  const sm = session.append('compaction/summary', {
    compactionId: 'spoof',
    summary: [{ type: 'text', text: spoof }],
    shadowedRange: { start: 5, end: 5 }, shadowedSeqs: [5], shadowedTokenCount: 1,
  });
  const cp = session.append('user/message', {
    id: 'spoof-cp', role: 'user', content: [{ type: 'text', text: spoof }],
    source: { kind: 'compact-checkpoint', compactionId: 'spoof' },
  }, {
    surfaceOp: { op: 'replace', startSeq: 5, endSeq: 5 },
    sourceEventSeqs: [st.seq, sm.seq, 5],
  });
  session.append('compaction/end', { compactionId: 'spoof', turn: null });
  const u9 = session.append('user/message', { id: 'u9', role: 'user', content: [{ type: 'text', text: 'Q3' }], source: { kind: 'user' } }, { surfaceOp: 'append' });
  session.append('assistant/message', { turn: 2, step: 1, stream: [], message: { id: 'a10', role: 'assistant', content: [{ type: 'text', text: 'A3' }], source: { kind: 'model', provider: 'p', model: 'm' } } }, { surfaceOp: 'append' });

  let handler = null;
  mod.apply({
    commands: { register: (def) => { handler = def.handler; return () => {}; } },
    sessions: { get: () => session },
    inject: INJECT,
    effect: (fn) => { const d = fn(); return typeof d === 'function' ? d : () => {}; },
    get: () => undefined,
  });
  const run = (payload) => handler({ agent: { id: 's' }, rawInput: JSON.stringify(payload) });
  const rows = JSON.parse(run({ action: 'list_json' }).text).turns;
  const q1 = rows.find((r) => r.userSeq === 1);
  assert.ok(q1, 'turn 1 keeps its row');
  assert.equal(q1.trimmed, false, 'the spoofed tag must not mark the row trimmed');
  assert.equal(q1.endSeq, 4, 'turn 1 ends at its own answer, not at the spoofed checkpoint');
  assert.equal(q1.canDelete, true, 'the spoofed checkpoint must not block turn 1');

  const del = run({ action: 'delete_turn', userSeq: 1, startSeq: 1, endSeq: 4 });
  assert.equal(del.kind, 'success', del.text);
  assert.ok(session.surface.nodes.includes(cp.seq), 'the spoofed summary must survive');

  // And a foreign OPEN bracket whose summary carries the spoofed text is not ours.
  const st2 = session.append('compaction/start', { compactionId: 'foreign-open', turn: null });
  session.append('compaction/summary', {
    compactionId: 'foreign-open',
    summary: [{ type: 'text', text: spoof }],
    shadowedRange: { start: u9.seq, end: u9.seq }, shadowedSeqs: [u9.seq], shadowedTokenCount: 1,
  });
  void st2;
  const repaired = run({ action: 'repair' });
  assert.equal(repaired.kind, 'error', repaired.text);
  assert.match(repaired.text, /结构化标记/);
});

await test('repair closes a bracket this plugin opened even if the summary never landed', () => {
  // The worst failure shape: `compaction/start` landed and everything after it
  // failed, so there is no summary and no `trimmer`. Ownership is still provable
  // from the `command/run` record the bracket's `sourceCommandId` points at —
  // a structured, non-model-controlled channel.
  const session = new FakeSession([
    { type: 'system/message', seq: 0, data: { message: { id: 's', role: 'system', content: [{ type: 'text', text: 'S' }], source: { kind: 'system-prompt' } } }, surfaceOp: 'append' },
    { type: 'user/message', seq: 1, data: { id: 'u1', role: 'user', content: [{ type: 'text', text: 'Q' }], source: { kind: 'user' } }, surfaceOp: 'append' },
  ]);
  session.append('command/run', { commandId: 'cmd-7', name: 'trim_context', args: ' {"action":"trim_tools"}', source: { kind: 'user' } });
  session.append('compaction/start', { compactionId: 'orphan', sourceCommandId: 'cmd-7', turn: null });
  assert.equal(session.compaction.id, 'orphan');

  let handler = null;
  mod.apply({
    commands: { register: (def) => { handler = def.handler; return () => {}; } },
    sessions: { get: () => session },
    inject: INJECT,
    effect: (fn) => { const d = fn(); return typeof d === 'function' ? d : () => {}; },
    get: () => undefined,
  });
  const run = (payload) => handler({ agent: { id: 's' }, rawInput: JSON.stringify(payload) });
  // While the bracket is open every action is refused with the repair hint.
  assert.match(run({ action: 'delete_turn', userSeq: 1 }).text, /repair|尚未结束/);
  const res = run({ action: 'repair' });
  assert.equal(res.kind, 'success', res.text);
  assert.equal(session.compaction, null);
  assert.equal(session.log.at(-1).type, 'compaction/end');
});

await test('a bracket opened by another writer is never closed by repair', () => {
  const session = new FakeSession([
    { type: 'system/message', seq: 0, data: { message: { id: 's', role: 'system', content: [{ type: 'text', text: 'S' }], source: { kind: 'system-prompt' } } }, surfaceOp: 'append' },
  ]);
  // No command/run record and no trimmer: a stock compaction in flight.
  session.append('compaction/start', { compactionId: 'stock-open', sourceCommandId: 'cmd-other', turn: null });
  let handler = null;
  mod.apply({
    commands: { register: (def) => { handler = def.handler; return () => {}; } },
    sessions: { get: () => session },
    inject: INJECT,
    effect: (fn) => { const d = fn(); return typeof d === 'function' ? d : () => {}; },
    get: () => undefined,
  });
  const res = handler({ agent: { id: 's' }, rawInput: JSON.stringify({ action: 'repair' }) });
  assert.equal(res.kind, 'error', res.text);
  assert.match(res.text, /拒绝代为关闭/);
  assert.equal(session.compaction.id, 'stock-open', 'the foreign bracket must stay open');
});

await test('every successful action leaves a session the restore path would accept', () => {
  // `assertRestorable` mirrors the 0.2.x restore validator, not the (vacuous)
  // append path. Every write this plugin makes must satisfy it.
  for (const action of ['trim_tools', 'delete_turn', 'strip_injected']) {
    const { session, act } = bench({ injectedMidTurn: action === 'strip_injected' });
    const res = act(action, 1);
    assert.equal(res.kind, 'success', `${action}: ${res.text}`);
    assertRestorable(session.log);
  }
});

await test('the four transaction events land adjacently, never interleaved', () => {
  const { session, act } = bench();
  const before = session.log.length;
  assert.equal(act('trim_tools', 1).kind, 'success');
  const tail = session.log.slice(before).map((e) => e.type);
  assert.deepEqual(tail, ['compaction/start', 'compaction/summary', 'user/message', 'compaction/end']);
  // The checkpoint cites the batch's own lifecycle seqs, which only works
  // because the batch reserves them.
  const start = session.log[before];
  const summary = session.log[before + 1];
  const cp = session.log[before + 2];
  assert.deepEqual(cp.sourceEventSeqs.slice(0, 2), [start.seq, summary.seq]);
  assertRestorable(session.log);
});

await test('the bracket owner is the OPEN turn; trimmer.label names the trimmed turn', () => {
  // These are two different things, and the harness enforces the first one: a
  // compaction/start whose `turn` differs from the open turn refuses to restore.
  // The stock auto-compaction compacts an older span mid-turn under exactly this
  // rule, so writing the open turn here is the platform-consistent behaviour.
  const { session, act, row } = bench({ leaveLastTurnOpen: true });
  const target = row(1);
  const before = session.log.length;
  assert.equal(act('trim_tools', 1).kind, 'success');
  const start = session.log[before];
  const summary = session.log[before + 1];
  assert.equal(start.data.turn, 3, 'the bracket belongs to the open turn');
  assert.equal(summary.data.trimmer.label, 1, 'the identity names the turn that was trimmed');
  assert.equal(summary.data.trimmer.userSeq, target.userSeq);
  assertRestorable(session.log);
});

await test('repair closes an owned bracket even when its checkpoint never landed', () => {
  const session = new FakeSession([
    { type: 'system/message', seq: 0, data: { message: { id: 's', role: 'system', content: [{ type: 'text', text: 'S' }], source: { kind: 'system-prompt' } } }, surfaceOp: 'append' },
    { type: 'user/message', seq: 1, data: { id: 'u1', role: 'user', content: [{ type: 'text', text: 'Q' }], source: { kind: 'user' } }, surfaceOp: 'append' },
  ]);
  session.append('compaction/start', { compactionId: 'mine', turn: null });
  session.append('compaction/summary', {
    compactionId: 'mine',
    summary: [{ type: 'text', text: '用户手动修剪…' }],
    shadowedRange: { start: 1, end: 1 }, shadowedSeqs: [1], shadowedTokenCount: 1,
    trimmer: { mode: 'trim', label: 1, userSeq: 1 },
  });
  // No checkpoint, no end: exactly the failure this action exists to recover.
  assert.equal(session.compaction.id, 'mine');

  let handler = null;
  mod.apply({
    commands: { register: (def) => { handler = def.handler; return () => {}; } },
    sessions: { get: () => session },
    inject: INJECT,
    effect: (fn) => { const d = fn(); return typeof d === 'function' ? d : () => {}; },
    get: () => undefined,
  });
  const res = handler({ agent: { id: 's' }, rawInput: JSON.stringify({ action: 'repair' }) });
  assert.equal(res.kind, 'success', res.text);
  assert.equal(session.compaction, null);
  const end = session.log.at(-1);
  assert.equal(end.type, 'compaction/end');
  assert.match(String(end.data.error), /repair/);
});

await test('the panel mirrors the Host when a checkpoint follows a live turn', async () => {
  const plugin = await loadClientPlugin();
  const { session, run, row } = bench();
  // Replace Q2's question with a foreign checkpoint: the client's barrier branch
  // only runs when a turn is already open, which the first-question fixtures miss.
  const q2 = row(2);
  const st = session.append('compaction/start', { compactionId: 'mid', turn: null });
  const sm = session.append('compaction/summary', {
    compactionId: 'mid',
    summary: [{ type: 'text', text: 'mid summary' }],
    shadowedRange: { start: q2.userSeq, end: q2.userSeq },
    shadowedSeqs: [q2.userSeq],
    shadowedTokenCount: 1,
  });
  session.append('user/message', {
    id: 'mid-cp', role: 'user', content: [{ type: 'text', text: 'mid summary' }],
    source: { kind: 'compact-checkpoint', compactionId: 'mid' },
  }, {
    surfaceOp: { op: 'replace', startSeq: q2.userSeq, endSeq: q2.userSeq },
    sourceEventSeqs: [st.seq, sm.seq, q2.userSeq],
  });
  session.append('compaction/end', { compactionId: 'mid', turn: null });

  const hostRows = JSON.parse(run({ action: 'list_json' }).text).turns;
  const entries = session.log.map((event) => ({ type: 'event', event }));
  const clientRows = plugin.__test.buildTurns(entries).turns;
  // The Host dump omits conversation text on purpose (it is persisted in the
  // log); the panel supplies previews from its own window. Compare the shared
  // structural fields, then assert the omission explicitly.
  const shape = (r) => JSON.stringify({
    label: r.label, userSeq: r.userSeq, startSeq: r.startSeq, endSeq: r.endSeq,
    nodeCount: r.nodeCount, removed: r.removed, running: r.running, trimmed: r.trimmed,
    toolCalls: r.toolCalls, logToolCalls: r.logToolCalls, removedChars: r.removedChars,
    injectedCount: r.injectedCount, injectedEphemeral: r.injectedEphemeral,
    injectedDurable: r.injectedDurable, injectedStripped: r.injectedStripped,
  });
  for (const row of hostRows) {
    assert.equal(row.user, undefined, 'the Host dump must not carry question text');
    assert.equal(row.assistant, undefined, 'the Host dump must not carry answer text');
  }
  assert.equal(clientRows.length, hostRows.length);
  for (let i = 0; i < hostRows.length; i += 1) {
    assert.equal(shape(clientRows[i]), shape(hostRows[i]), `row ${i} diverged`);
  }
});

await test('the command card folds the JSON dump but keeps the human list report', async () => {
  const plugin = await loadClientPlugin();
  let view = null;
  const registered = [];
  const ctx = {
    inject: (_deps, callback) => { callback({}); return () => {}; },
    slots: {
      inject: (name, register) => { register(); return () => {}; },
      register: (options, component) => {
        registered.push(options.name);
        if (options.name === 'conversation.chat.commandview') view = component;
        return () => {};
      },
    },
    effect: (fn) => { const d = fn(); return typeof d === 'function' ? d : () => {}; },
    get: () => undefined,
  };
  const cleanup = plugin.apply(ctx);
  assert.ok(view, 'a commandview must be registered');
  const render = (text) => {
    const el = view({ node: { outcome: { kind: 'success', text } } });
    return el.args[2];
  };
  const human = render('共 3 轮真实提问（表面节点 12 个）\n\n第 1 轮 · 无工具调用\n  问：Q');
  assert.match(human, /第 1 轮/);
  assert.match(human, /\n/);
  const json = render(JSON.stringify({ build: 'b16', turns: [1, 2, 3] }));
  assert.match(json, /已更新上下文视图（3 轮 · b16）/);
  assert.equal(json.includes('{'), false);
  cleanup();
});

/* ------------------------------------------------- real-session regression */
// Opt-in: TRIMMER_LOG=<path to session.v4.jsonl.zstd> replays one real session
// through the real Host half, performs a trim, and asserts the result still
// satisfies `assertRestorable`. (It does not use the real harness modules; see
// test-real.mjs for that.) Skipped in CI, where no such file exists.
const REAL_LOG = process.env.TRIMMER_LOG;
if (REAL_LOG) {
  await test('a real session survives a trim and still restores', async () => {
    const fs = await import('node:fs');
    const zlib = await import('node:zlib');
    const buf = fs.readFileSync(REAL_LOG);
    const starts = [];
    for (let i = 0; i + 4 <= buf.length; i += 1) {
      if (buf[i] === 0x28 && buf[i + 1] === 0xb5 && buf[i + 2] === 0x2f && buf[i + 3] === 0xfd) starts.push(i);
    }
    let text = '';
    for (let k = 0; k < starts.length; k += 1) {
      const s = starts[k];
      const e = k + 1 < starts.length ? starts[k + 1] : buf.length;
      try { text += zlib.zstdDecompressSync(buf.subarray(s, e)).toString('utf8'); } catch { /* torn frame */ }
    }
    const events = text.split('\n').filter(Boolean)
      .map((line) => { try { return JSON.parse(line); } catch { return null; } })
      .filter((row) => row && typeof row.seq === 'number');
    const seed = events.find((e) => e.type === 'session/end-seed' && e.data && e.data.inherited === true);
    const session = new FakeSession(events, seed ? seed.seq : 0);

    let handler = null;
    mod.apply({
      commands: { register: (def) => { handler = def.handler; return () => {}; } },
      sessions: { get: () => session },
      inject: INJECT,
      effect: (fn) => { const d = fn(); return typeof d === 'function' ? d : () => {}; },
    });
    const run = (payload) => handler({ agent: { id: 'real' }, rawInput: JSON.stringify(payload) });
    const rows = JSON.parse(run({ action: 'list_json' }).text).turns;
    assert.ok(rows.length > 0, 'the session must have at least one turn');

    const target = rows.find((row) => !row.removed && !row.running && !row.trimmed && row.toolCalls > 0);
    if (target === undefined) return;
    const before = session.log.length;
    const res = run({
      action: 'trim_tools',
      userSeq: target.userSeq,
      startSeq: target.startSeq,
      endSeq: target.endSeq,
    });
    assert.equal(res.kind, 'success', res.text);
    const written = session.log.slice(before).map((e) => e.type);
    assert.deepEqual(written, ['compaction/start', 'compaction/summary', 'user/message', 'compaction/end']);
    assert.equal(session.compaction, null);
    const after = JSON.parse(run({ action: 'list_json' }).text).turns
      .find((row) => row.userSeq === target.userSeq);
    assert.equal(after.trimmed, true);
    assert.equal(after.toolCalls, 0);
  });
}

/* ------------------------------------------------------- model-facing tool */

/** Run the tool the way the agent loop does: agent + signal on the exec. */
const callTool = (bench, args) => bench.tool.def.execute(args, {
  agent: { session: bench.session },
  signal: new AbortController().signal,
  callId: 'call-model-1',
});
const failure = async (promise) => {
  try {
    await promise;
    return null;
  } catch (error) {
    return error;
  }
};

/** A stand-in for `ctx.userQuestions`: records requests, answers on demand. */
function fakeQuestions(answer) {
  const calls = [];
  return {
    calls,
    async ask(request) {
      calls.push(request);
      return typeof answer === 'function' ? answer(request) : answer;
    },
  };
}

const CONFIRM = { answers: [{ id: 'q', selected: ['确认修剪'] }] };
const CANCEL = { answers: [{ id: 'q', selected: ['取消'] }] };

/** buildConversation's three turns plus two plain ones: labels 1..5. */
function longBench(opts = {}) {
  const b = bench(opts);
  for (const n of [4, 5]) {
    b.session.append('turn/start', { turn: n });
    b.session.append('user/message', {
      id: `u${n}`, role: 'user', content: [{ type: 'text', text: `Q${n} 问题` }], source: { kind: 'user' },
    }, { surfaceOp: 'append' });
    b.session.append('assistant/message', {
      turn: n, step: 1, stream: [],
      message: {
        id: `a${n}`, role: 'assistant', content: [{ type: 'text', text: `A${n} 回答` }],
        source: { kind: 'model', provider: 'p', model: 'm' },
      },
    }, { surfaceOp: 'append' });
    b.session.append('turn/end', { turn: n, reason: { kind: 'stop' } });
  }
  return b;
}

/** Apply the plugin against one session and return the deny masks it leaves on that agent. */
function masksFor(session) {
  const masks = [];
  const agent = {
    session,
    ctx: {
      tools: {
        restrict: (filter) => {
          masks.push(filter);
          return () => {
            const index = masks.indexOf(filter);
            if (index !== -1) masks.splice(index, 1);
          };
        },
      },
    },
  };
  mod.apply({
    commands: { register: () => () => {} },
    sessions: { get: () => session },
    on: () => () => {},
    inject: (deps, cb) => {
      if (!deps.includes('tools')) return;
      cb({ tools: { register: () => () => {} }, effect: (fn) => fn() });
    },
    effect: () => () => {},
    get: (name) => (name === 'agents' ? { list: () => [agent] } : undefined),
  });
  return masks;
}

await test('the model tools are registered the 0.3 way, and hidden by a per-agent mask', () => {
  const b = bench();
  // `register(tool)` takes ONE argument in 0.3; a second one is silently ignored,
  // so a `when` in it would be dead code that looks alive.
  assert.equal(b.registered.length, 4);
  for (const entry of b.registered) {
    assert.deepEqual(Object.keys(entry), ['def'], 'register must receive only the definition');
    assert.equal(typeof entry.def.execute, 'function');
  }
  assert.deepEqual(b.registered.map((entry) => entry.def.name).sort(), ['compress_turns', 'delete_turn', 'trim_context', 'write_note']);

  // Registry-ready shape: raw JSON Schema at the root, not the defineTool DSL.
  const trim = b.tool.def;
  assert.equal(trim.parameters.type, 'object');
  assert.deepEqual(trim.parameters.required, ['action']);
  assert.deepEqual(trim.parameters.properties.action.enum, ['list', 'trim']);

  // Off is expressed as a deny mask on the agent's scope, which is what removes
  // the tool from that agent's step schema.
  assert.deepEqual(b.masks, [{ deny: ['trim_context', 'delete_turn', 'compress_turns', 'write_note'] }]);

  b.command({ action: 'set_tool', tool: 'trim', mode: 'ask' });
  assert.deepEqual(b.masks, [{ deny: ['delete_turn', 'compress_turns', 'write_note'] }], 'enabling trim must not uncover delete');

  b.command({ action: 'set_tool', tool: 'delete', mode: 'direct' });
  assert.deepEqual(b.masks, [{ deny: ['compress_turns', 'write_note'] }], 'compress keeps its own switch off');

  b.command({ action: 'set_tool', tool: 'trim', mode: 'off' });
  assert.deepEqual(b.masks, [{ deny: ['trim_context', 'compress_turns', 'write_note'] }], 'the delete grant must survive a trim change');

  b.command({ action: 'set_tool', tool: 'trim', mode: 'direct' });
  assert.deepEqual(b.masks, [{ deny: ['compress_turns', 'write_note'] }], 'the last set_tool wins for trim only');
});

await test('the mask wiring listens globally and covers the agent lifecycle', () => {
  const b = bench();
  // The policy assertions elsewhere drive `masks`; this one guards the WIRING:
  // a typo in an event name, or a non-global listener, would leave every other
  // test green while the mask never reached a real agent.
  assert.deepEqual([...b.handlers.keys()].sort(), ['agent/created', 'agent/disposed', 'session/event']);
  for (const [name, entry] of b.handlers) {
    assert.deepEqual(entry.options, { global: true }, `${name} must be a global listener`);
  }

  const seen = [];
  const active = [];
  const lifted = [];
  const fresh = {
    session: b.session,
    ctx: {
      tools: {
        restrict: (filter) => {
          seen.push(filter);
          active.push(filter);
          return () => {
            const index = active.indexOf(filter);
            if (index !== -1) active.splice(index, 1);
            lifted.push(filter);
          };
        },
      },
    },
  };
  b.emit('agent/created', { agent: fresh });
  assert.deepEqual(active, [{ deny: ['trim_context', 'delete_turn', 'compress_turns', 'write_note'] }], 'a new agent is masked on creation');

  b.emit('agent/created', { agent: fresh });
  assert.equal(active.length, 1, 'a repeated creation replaces the mask instead of stacking it');

  b.emit('agent/disposed', { agent: fresh });
  assert.equal(active.length, 0, 'disposal lifts the mask');
});

await test('a legacy {enabled:true} grant becomes "ask", never "direct"', () => {
  // Sessions that flipped the switch before modes existed must not gain the
  // unreviewed write path by upgrading the plugin.
  const b = bench();
  b.command({ action: 'set_tool', enabled: true });
  assert.equal(JSON.parse(b.run({ action: 'list_json' }).text).tool.mode, 'ask');
  b.command({ action: 'set_tool', enabled: false });
  assert.equal(JSON.parse(b.run({ action: 'list_json' }).text).tool.mode, 'off');
});

await test('the panel switch reads the same answer the tool follows', () => {
  const b = bench();
  assert.deepEqual(JSON.parse(b.run({ action: 'list_json' }).text).tool, {
    name: 'trim_context', mode: 'off', enabled: false,
  });
  const res = b.command({ action: 'set_tool', mode: 'ask' });
  assert.equal(res.kind, 'success', res.text);
  assert.deepEqual(JSON.parse(b.run({ action: 'list_json' }).text).tool, {
    name: 'trim_context', mode: 'ask', enabled: true,
  });
});

await test('a fork does not inherit the switch from the session it copied', () => {
  // The switch lives in the session's OWN log. A fork copies the parent prefix,
  // so reading `snapshotEvents` would carry "the model may rewrite my context"
  // into a conversation whose user never granted it. The mask must follow the
  // same rule as the tool's execute path — one source of truth.
  const parentEvents = buildConversation();
  const flipped = parentEvents.concat([{
    type: 'command/run',
    time: Date.now(),
    data: {
      commandId: 'cmd-parent',
      name: 'trim_context',
      args: JSON.stringify({ action: 'set_tool', tool: 'trim', mode: 'direct' }),
      source: { kind: 'user' },
    },
  }]);
  const parent = new FakeSession(flipped);
  const forked = new FakeSession(
    flipped.concat([{ type: 'session/end-seed', seq: flipped.length, data: { inherited: true } }]),
    flipped.length + 1,
  );

  // The parent granted trim only: delete stays denied there.
  assert.deepEqual(masksFor(parent), [{ deny: ['delete_turn', 'compress_turns', 'write_note'] }]);
  // The fork granted nothing: every tool stays denied.
  assert.deepEqual(masksFor(forked), [{ deny: ['trim_context', 'delete_turn', 'compress_turns', 'write_note'] }]);
});

await test('the tool refuses to run once the switch is off', async () => {
  const b = bench();
  assert.ok(await failure(callTool(b, { action: 'list' })), 'off must refuse');
  b.command({ action: 'set_tool', mode: 'ask' });
  const out = await callTool(b, { action: 'list' });
  assert.ok(typeof out.text === 'string');
});

await test('the tool lists what the model needs to judge, and nothing it does not', async () => {
  const b = bench({ writes: true });
  b.command({ action: 'set_tool', mode: 'ask' });
  const parsed = JSON.parse((await callTool(b, { action: 'list' })).text);

  assert.equal(typeof parsed.turns, 'number', 'a count, not a full catalog');
  assert.equal(parsed.recentProtected, 1, 'the one trimmable turn inside the window is withheld');
  const row = parsed.trimmable.find((turn) => turn.turn === 1);
  assert.ok(row, 'turn 1 is old enough to be offered');
  assert.deepEqual(Object.keys(row).sort(), ['a', 'chars', 'profile', 'q', 'toolCalls', 'turn', 'userSeq', 'wrote']);
  assert.equal(row.q, 'Q1 问题一');
  assert.equal(row.a, 'A1 回答一');
  assert.ok(row.chars > 0);
  assert.deepEqual(row.profile, { write: 1 });
  assert.deepEqual(row.wrote, ['src/app.js']);
  assert.equal(row.user, undefined, 'the raw preview fields must not leak');
});

await test('the written-file list is capped and shortened, not an absolute dump', async () => {
  const paths = Array.from({ length: 8 }, (_, i) => `C:\\deep\\sub${i}\\file${i}.js`);
  const b = bench({ writes: paths });
  b.command({ action: 'set_tool', mode: 'ask' });
  const row = JSON.parse((await callTool(b, { action: 'list' })).text)
    .trimmable.find((turn) => turn.turn === 1);
  assert.equal(row.wrote.length, 6, 'the cap is global, not per tool call');
  for (const file of row.wrote) {
    assert.equal(file.split('/').length <= 2, true, `${file} should be at most two segments`);
  }
});

await test('the model cannot trim the turns it is still working with', async () => {
  const b = longBench();
  b.command({ action: 'set_tool', mode: 'direct' });
  const listed = JSON.parse((await callTool(b, { action: 'list' })).text);
  // Turn 3 has no tool chatter at all, so it is not a candidate either way.
  assert.deepEqual(listed.trimmable.map((row) => row.turn), [1, 2]);
  for (const turn of [4, 5]) {
    const error = await failure(callTool(b, { action: 'trim', turn }));
    assert.ok(error, `turn ${turn} must be refused`);
    assert.match(error.message, /最近 2 轮/);
  }
  assert.equal(b.session.log.some((e) => e.type === 'compaction/start'), false, 'nothing was written');
});

await test('a model trim is written, and attributed to the model', async () => {
  const b = bench();
  b.command({ action: 'set_tool', mode: 'direct' });
  const out = await callTool(b, { action: 'trim', turn: 1 });
  assert.match(out.text, /已修剪第 1 轮/);

  const summary = b.session.log.find((e) => e.type === 'compaction/summary');
  assert.equal(summary.data.trimmer.by, 'model');
  assert.match(summary.data.summary[0].text, /模型/);
  assert.doesNotMatch(summary.data.summary[0].text, /用户手动/);

  const checkpoint = b.session.log.find(
    (e) => e.type === 'user/message' && (e.data.source || {}).kind === 'compact-checkpoint',
  );
  assert.match(checkpoint.data.content[0].text, /模型/);
  assert.doesNotMatch(checkpoint.data.content[0].text, /用户/);

  const row = b.row(1);
  assert.equal(row.trimmed, true);
  assert.equal(row.toolCalls, 0);
});

await test('a user trim keeps saying the user did it', () => {
  const b = bench();
  b.act('trim_tools', 1);
  const summary = b.session.log.find((e) => e.type === 'compaction/summary');
  assert.equal(summary.data.trimmer.by, 'user');
  assert.match(summary.data.summary[0].text, /用户手动/);
});

await test('a confirmed proposal writes, and shows its reason and cost first', async () => {
  const questions = fakeQuestions(CONFIRM);
  const b = bench({ questions });
  b.command({ action: 'set_tool', mode: 'ask' });
  const out = await callTool(b, { action: 'trim', turn: 1, reason: '第 1 轮是探索，结论在仓库里' });

  assert.equal(questions.calls.length, 1, 'exactly one card');
  const card = questions.calls[0].questions[0];
  assert.match(card.question, /第 1 轮/);
  assert.match(card.detail, /第 1 轮是探索，结论在仓库里/, 'the model\'s reason is shown');
  assert.match(card.detail, /token/, 'the cost is shown');
  assert.match(card.detail, /不可撤销/, 'the irreversibility is stated');
  assert.deepEqual(card.options.map((option) => option.label), ['确认修剪', '取消']);

  assert.match(out.text, /已修剪第 1 轮/);
  assert.equal(b.row(1).trimmed, true);
  assert.equal(b.session.log.find((e) => e.type === 'compaction/summary').data.trimmer.by, 'model');
});

await test('a cancelled proposal writes nothing', async () => {
  const b = bench({ questions: fakeQuestions(CANCEL) });
  b.command({ action: 'set_tool', mode: 'ask' });
  const out = await callTool(b, { action: 'trim', turn: 1 });
  assert.match(out.text, /取消了/);
  assert.equal(b.session.log.some((e) => e.type === 'compaction/start'), false);
  assert.equal(b.row(1).trimmed, false);
});

await test('a skipped answer is a cancel, never a consent', async () => {
  // The platform's question card allows skipping: empty selection, no text.
  // Treating that as approval would trim on silence.
  const b = bench({ questions: fakeQuestions({ answers: [{ id: 'q', selected: [] }] }) });
  b.command({ action: 'set_tool', mode: 'ask' });
  const out = await callTool(b, { action: 'trim', turn: 1 });
  assert.match(out.text, /取消了/);
  assert.equal(b.session.log.some((e) => e.type === 'compaction/start'), false);
});

await test('typed feedback is handed back to the model, and nothing is written', async () => {
  const b = bench({
    questions: fakeQuestions({ answers: [{ id: 'q', selected: [], custom: '  别剪这轮，先看看第 2 轮  ' }] }),
  });
  b.command({ action: 'set_tool', mode: 'ask' });
  const out = await callTool(b, { action: 'trim', turn: 1 });
  assert.match(out.text, /别剪这轮，先看看第 2 轮/, 'the feedback is echoed verbatim, trimmed');
  assert.match(out.text, /未做任何修改/);
  assert.equal(b.session.log.some((e) => e.type === 'compaction/start'), false);
});

await test('a composition without a question service refuses instead of writing silently', async () => {
  const b = bench();
  b.command({ action: 'set_tool', mode: 'ask' });
  const error = await failure(callTool(b, { action: 'trim', turn: 1 }));
  assert.ok(error, 'no answerer must not degrade to an unconfirmed write');
  assert.match(error.message, /userQuestions/);
  assert.equal(b.session.log.some((e) => e.type === 'compaction/start'), false);
});

await test('a delegated caller gets a clear refusal, not a crash', async () => {
  const questions = fakeQuestions(() => {
    throw Object.assign(new Error('subagent'), { code: 'DELEGATED_CALLER' });
  });
  const b = bench({ questions });
  b.command({ action: 'set_tool', mode: 'ask' });
  const error = await failure(callTool(b, { action: 'trim', turn: 1 }));
  assert.ok(error);
  assert.match(error.message, /子代理/);
  assert.equal(b.session.log.some((e) => e.type === 'compaction/start'), false);
});

await test('a batch proposal writes one transaction per turn', async () => {
  const b = longBench({ questions: fakeQuestions(CONFIRM) });
  b.command({ action: 'set_tool', mode: 'ask' });
  const out = await callTool(b, { action: 'trim', turns: [1, 2] });
  assert.match(out.text, /已修剪第 1 轮/);
  assert.match(out.text, /已修剪第 2 轮/);
  assert.equal(b.session.log.filter((e) => e.type === 'compaction/summary').length, 2);
  assert.equal(b.row(1).trimmed, true);
  assert.equal(b.row(2).trimmed, true);
  assertRestorable(b.session.log);
  assert.equal(b.session.compaction, null);
});

await test('dryRun prices the plan and writes nothing', async () => {
  const b = bench({ questions: fakeQuestions(CONFIRM) });
  b.command({ action: 'set_tool', mode: 'ask' });
  const out = await callTool(b, { action: 'trim', turn: 1, dryRun: true });
  assert.match(out.text, /未写入/);
  assert.match(out.text, /token/);
  assert.equal(b.session.log.some((e) => e.type === 'compaction/start'), false);
});

await test('the tool can list and trim, but never delete or strip', async () => {
  const b = bench();
  b.command({ action: 'set_tool', mode: 'direct' });
  for (const action of ['delete_turn', 'strip_injected', 'repair']) {
    const error = await failure(callTool(b, { action, turn: 1 }));
    assert.ok(error, `${action} must stay UI-only`);
    assert.match(error.message, /未知 action/);
  }
  const before = b.session.surface.nodes.slice();
  await failure(callTool(b, { action: 'delete_turn', turn: 1 }));
  assert.deepEqual(b.session.surface.nodes, before, 'a refused action must not touch the surface');
});

await test('a model trim leaves a session the restore path would accept', async () => {
  const b = bench();
  b.command({ action: 'set_tool', mode: 'direct' });
  await callTool(b, { action: 'trim', turn: 1 });
  assertRestorable(b.session.log);
  assert.equal(b.session.compaction, null);
});

/* ------------------------------------------------------ model delete tool */

const DELETE_CONFIRM = { answers: [{ id: 'q', selected: ['确认删除'] }] };
const callDeleteTool = (bench, args) => bench.deleteTool.def.execute(args, {
  agent: { session: bench.session },
  signal: new AbortController().signal,
  callId: 'call-model-delete',
});

/** buildConversation plus two more closed turns, so the retention window leaves room. */
function deleteBench(opts = {}) {
  const b = bench(opts.leaveLastTurnOpen === true ? { ...opts, leaveLastTurnOpen: false } : opts);
  for (const n of [4, 5]) {
    b.session.append('turn/start', { turn: n });
    b.session.append('user/message', {
      id: `u${n}`, role: 'user', content: [{ type: 'text', text: `Q${n} 问题` }], source: { kind: 'user' },
    }, { surfaceOp: 'append' });
    b.session.append('assistant/message', {
      turn: n, step: 1, stream: [],
      message: {
        id: `a${n}`, role: 'assistant', content: [{ type: 'text', text: `A${n} 回答` }],
        source: { kind: 'model', provider: 'p', model: 'm' },
      },
    }, { surfaceOp: 'append' });
    b.session.append('turn/end', { turn: n, reason: { kind: 'stop' } });
  }
  if (opts.leaveLastTurnOpen === true) {
    // A question whose turn never ended: the last group, so `running` is true.
    b.session.append('turn/start', { turn: 6 });
    b.session.append('user/message', {
      id: 'u6', role: 'user', content: [{ type: 'text', text: 'Q6 问题' }], source: { kind: 'user' },
    }, { surfaceOp: 'append' });
    b.session.append('assistant/message', {
      turn: 6, step: 1, stream: [],
      message: {
        id: 'a6', role: 'assistant',
        content: [{ type: 'tool-call', id: 'c6', name: 'read', arguments: '{"path":"x"}' }],
        source: { kind: 'model', provider: 'p', model: 'm' },
      },
    }, { surfaceOp: 'append' });
    b.session.append('tool/call', { turn: 6, step: 1, callId: 'c6', name: 'read', arguments: '{"path":"x"}' });
  }
  return b;
}

await test('the delete tool is a separate tool, hidden until its OWN switch is on', async () => {
  const b = bench();
  assert.equal(b.tool.def.name, 'trim_context');
  assert.equal(b.deleteTool.def.name, 'delete_turn');
  assert.deepEqual(b.deleteTool.def.parameters.properties.action.enum, ['list', 'delete']);

  assert.deepEqual(b.masks, [{ deny: ['trim_context', 'delete_turn', 'compress_turns', 'write_note'] }], 'all three start off');

  b.command({ action: 'set_tool', tool: 'trim', mode: 'ask' });
  assert.deepEqual(b.masks, [{ deny: ['delete_turn', 'compress_turns', 'write_note'] }], 'the trim switch must not enable delete');

  b.command({ action: 'set_tool', tool: 'delete', mode: 'direct' });
  assert.deepEqual(b.masks, [{ deny: ['compress_turns', 'write_note'] }], 'delete on still leaves compress off');

  b.command({ action: 'set_tool', tool: 'trim', mode: 'off' });
  assert.deepEqual(b.masks, [{ deny: ['trim_context', 'compress_turns', 'write_note'] }], 'the delete switch must not depend on trim');
});

await test('a legacy {enabled:true} grants trim only, never delete', async () => {
  const b = bench();
  b.command({ action: 'set_tool', enabled: true });
  const json = JSON.parse(b.run({ action: 'list_json' }).text);
  assert.equal(json.tool.mode, 'ask');
  assert.equal(json.deleteTool.mode, 'off');
  assert.equal(json.deleteTool.name, 'delete_turn');
  assert.equal(json.compressTool.mode, 'off');
  assert.equal(json.compressTool.name, 'compress_turns');
});

await test('the delete tool refuses to run once its switch is off', async () => {
  // The mask keeps the tool out of the next step's schema, but a call accepted
  // before the user flipped the switch still reaches `execute`. Both layers must
  // agree, or the panel's "关" would be a lie for one step.
  const b = bench();
  assert.ok(await failure(callDeleteTool(b, { action: 'list' })), 'off must refuse');
  b.command({ action: 'set_tool', tool: 'delete', mode: 'ask' });
  const out = await callDeleteTool(b, { action: 'list' });
  assert.ok(typeof out.text === 'string');

  // A trim grant must not open the delete tool's execute path either.
  const other = bench();
  other.command({ action: 'set_tool', tool: 'trim', mode: 'direct' });
  assert.deepEqual(other.masks, [{ deny: ['delete_turn', 'compress_turns', 'write_note'] }], 'the mask still hides delete');
  const error = await failure(callDeleteTool(other, { action: 'list' }));
  assert.ok(error);
  assert.match(error.message, /已关闭/);
});

await test('the delete tool lists only what it may delete, and never the protected tail', async () => {
  const b = deleteBench();
  b.command({ action: 'set_tool', tool: 'delete', mode: 'direct' });
  const parsed = JSON.parse((await callDeleteTool(b, { action: 'list' })).text);
  assert.deepEqual(parsed.deletable.map((row) => row.turn), [1, 2, 3]);
  assert.equal(parsed.trimmable, undefined, 'each tool lists its own capability only');
  const first = parsed.deletable[0];
  assert.equal(first.q, 'Q1 问题一');
  assert.equal(first.a, 'A1 回答一');
  assert.equal(parsed.recentProtected, 2);
});

await test('a model delete shows the card, then writes an attributed removal', async () => {
  const questions = fakeQuestions(DELETE_CONFIRM);
  const b = deleteBench({ questions });
  b.command({ action: 'set_tool', tool: 'delete', mode: 'ask' });
  const out = await callDeleteTool(b, { action: 'delete', turn: 1, reason: '这轮只是为了核对版本号' });

  assert.equal(questions.calls.length, 1);
  const card = questions.calls[0].questions[0];
  assert.equal(card.header, '确认删除');
  assert.match(card.question, /删除第 1 轮的问答/);
  assert.match(card.detail, /这轮只是为了核对版本号/);
  assert.match(card.detail, /问：Q1 问题一/, 'the question that disappears is shown');
  assert.match(card.detail, /答：A1 回答一/);
  assert.match(card.detail, /提问与回答一起/);
  assert.match(card.detail, /不可撤销/);
  assert.deepEqual(card.options.map((option) => option.label), ['确认删除', '取消']);

  assert.match(out.text, /移除第 1 轮问答/);
  const summary = b.session.log.find((e) => e.type === 'compaction/summary');
  assert.equal(summary.data.trimmer.by, 'model');
  assert.equal(summary.data.trimmer.mode, 'remove');
  assert.match(summary.data.summary[0].text, /模型按用户开启的能力移除/);
  const checkpoint = b.session.log.find(
    (e) => e.type === 'user/message' && (e.data.source || {}).kind === 'compact-checkpoint',
  );
  assert.match(checkpoint.data.content[0].text, /已由模型移除/);
  assert.doesNotMatch(checkpoint.data.content[0].text, /用户手动/);
  assert.equal(b.row(1).removed, true);
  assertRestorable(b.session.log);
});

await test('cancelling or skipping a delete writes nothing', async () => {
  for (const answer of [
    { answers: [{ id: 'q', selected: ['取消'] }] },
    { answers: [{ id: 'q', selected: [] }] },
    { answers: [] },
  ]) {
    const b = deleteBench({ questions: fakeQuestions(answer) });
    b.command({ action: 'set_tool', tool: 'delete', mode: 'ask' });
    const out = await callDeleteTool(b, { action: 'delete', turn: 1 });
    assert.match(out.text, /取消|没有.*确认/);
    assert.equal(b.session.log.some((e) => e.type === 'compaction/start'), false);
    assert.equal(b.row(1).removed, false);
  }
});

await test('typed feedback on a delete is handed back, and nothing is removed', async () => {
  const b = deleteBench({
    questions: fakeQuestions({ answers: [{ id: 'q', selected: [], custom: '别删这轮，删第 2 轮' }] }),
  });
  b.command({ action: 'set_tool', tool: 'delete', mode: 'ask' });
  const out = await callDeleteTool(b, { action: 'delete', turn: 1 });
  assert.match(out.text, /别删这轮，删第 2 轮/);
  assert.match(out.text, /未做任何修改/);
  assert.equal(b.session.log.some((e) => e.type === 'compaction/start'), false);
});

await test('a direct delete needs no card and refuses the protected tail', async () => {
  const questions = fakeQuestions(DELETE_CONFIRM);
  const b = deleteBench({ questions });
  b.command({ action: 'set_tool', tool: 'delete', mode: 'direct' });
  const out = await callDeleteTool(b, { action: 'delete', turn: 2 });
  assert.match(out.text, /移除第 2 轮问答/);
  assert.equal(questions.calls.length, 0, 'direct must not ask');

  const before = [...b.session.surface.nodes];
  for (const turn of [4, 5]) {
    const error = await failure(callDeleteTool(b, { action: 'delete', turn }));
    assert.ok(error, `turn ${turn} is inside the retention window`);
    assert.match(error.message, /最近 2 轮/);
  }
  assert.deepEqual([...b.session.surface.nodes], before, 'refusals must not touch the surface');
});

await test('the delete tool cannot run in the turn that is still open', async () => {
  const b = deleteBench({ leaveLastTurnOpen: true });
  b.command({ action: 'set_tool', tool: 'delete', mode: 'direct' });
  const running = b.dump().find((t) => t.running);
  assert.ok(running, 'the fixture must leave one turn open');

  // Two guards stand in the way, and BOTH must hold: the retention window (the
  // open turn is always the newest) and the planner's running check. Accept
  // either message, but require that nothing was written.
  const error = await failure(callDeleteTool(b, { action: 'delete', turn: running.label }));
  assert.ok(error);
  assert.match(error.message, /最近 2 轮|进行中/);
  assert.equal(b.session.log.some((e) => e.type === 'compaction/start'), false);

  // The panel path (no retention floor) must still refuse it as running.
  const panel = b.act('delete_turn', running.label);
  assert.equal(panel.kind, 'error');
  assert.match(panel.text, /进行中/);
});

await test('dryRun on a delete prices it and writes nothing', async () => {
  const b = deleteBench({ questions: fakeQuestions(DELETE_CONFIRM) });
  b.command({ action: 'set_tool', tool: 'delete', mode: 'ask' });
  const out = await callDeleteTool(b, { action: 'delete', turn: 1, dryRun: true });
  assert.match(out.text, /未写入/);
  assert.match(out.text, /删除/);
  assert.equal(b.session.log.some((e) => e.type === 'compaction/start'), false);
});

await test('the two tools never borrow each other\'s action', async () => {
  const b = deleteBench({ questions: fakeQuestions(DELETE_CONFIRM) });
  b.command({ action: 'set_tool', tool: 'trim', mode: 'direct' });
  b.command({ action: 'set_tool', tool: 'delete', mode: 'direct' });

  const trimError = await failure(callTool(b, { action: 'delete', turn: 1 }));
  assert.ok(trimError);
  assert.match(trimError.message, /未知 action/);

  const deleteError = await failure(callDeleteTool(b, { action: 'trim', turn: 1 }));
  assert.ok(deleteError);
  assert.match(deleteError.message, /未知 action/);

  assert.equal(b.session.log.some((e) => e.type === 'compaction/start'), false);
});

await test('a batch delete writes one transaction per turn and stays restorable', async () => {
  const b = deleteBench({ questions: fakeQuestions(DELETE_CONFIRM) });
  b.command({ action: 'set_tool', tool: 'delete', mode: 'ask' });
  const out = await callDeleteTool(b, { action: 'delete', turns: [1, 2] });
  assert.match(out.text, /移除第 1 轮问答/);
  assert.match(out.text, /移除第 2 轮问答/);
  assert.equal(b.session.log.filter((e) => e.type === 'compaction/summary').length, 2);
  assert.equal(b.row(1).removed, true);
  assert.equal(b.row(2).removed, true);
  assertRestorable(b.session.log);
});

await test('a user delete still records the user as the author', () => {
  const b = bench();
  b.act('delete_turn', 1);
  const summary = b.session.log.find((e) => e.type === 'compaction/summary');
  assert.equal(summary.data.trimmer.by, 'user');
  assert.match(summary.data.summary[0].text, /用户手动移除/);
});

/* ------------------------------------------------------------ compression */

await test('compress_turns writes one wide transaction and replaces the whole range', () => {
  const b = deleteBench();
  const before = b.dump();
  const fromRow = before.find((r) => r.label === 1);
  const toRow = before.find((r) => r.label === 2);
  const seqBefore = b.session.seq;

  const res = b.run({ action: 'compress_turns', from: 1, to: 2, summary: '压缩摘要' });
  assert.equal(res.kind, 'success', res.text);
  assert.match(res.text, /已将第 1–2 轮压缩为摘要/);
  assert.equal(b.session.seq, seqBefore + 4, 'one atomic four-event batch');
  assert.equal(b.session.log.filter((e) => e.type === 'compaction/summary').length, 1);

  const summary = b.session.log.find((e) => e.type === 'compaction/summary');
  assert.equal(summary.data.trimmer.mode, 'compress');
  assert.equal(summary.data.trimmer.label, 1);
  assert.equal(summary.data.trimmer.labelEnd, 2);
  assert.equal(summary.data.trimmer.userSeq, fromRow.userSeq);
  assert.equal(summary.data.trimmer.endUserSeq, toRow.userSeq);
  assert.equal(summary.data.trimmer.by, 'user');
  assert.match(summary.data.summary[0].text, /用户手动压缩/);

  const checkpoint = b.session.log.find(
    (e) => e.type === 'user/message' && (e.data.source || {}).kind === 'compact-checkpoint',
  );
  assert.match(checkpoint.data.content[0].text, /第 1–2 轮问答已压缩为以下摘要/);
  assert.match(checkpoint.data.content[0].text, /压缩摘要/);
  assert.deepEqual(checkpoint.surfaceOp, { op: 'replace', startSeq: fromRow.startSeq, endSeq: toRow.endSeq });

  const rows = b.dump();
  assert.deepEqual(
    rows.map((r) => [r.label, r.labelEnd, r.compressed, r.removed]),
    [[1, 2, true, false], [3, 3, false, false], [4, 4, false, false], [5, 5, false, false]],
  );
  assert.equal(b.row(1).canTrim, false);
  assert.equal(b.row(1).canDelete, false);
  assert.equal(b.row(1).canStrip, false);
  assert.match(b.run({ action: 'list' }).text, /第 1–2 轮 · 【已压缩】/);
  assertRestorable(b.session.log);
});

await test('compressed_summary returns the full text of only this plugin\'s compression checkpoint', () => {
  const b = deleteBench();
  const summary = '第一行摘要\n\n第二行细节';
  assert.equal(b.run({ action: 'compress_turns', from: 1, to: 2, summary }).kind, 'success');
  const row = b.row(1);
  assert.equal(row.compressed, true);
  assert.ok(Number.isSafeInteger(row.checkpointSeq), 'a compressed row exposes its checkpoint seq');
  const seqBefore = b.session.seq;
  const reply = b.run({ action: 'compressed_summary', checkpointSeq: row.checkpointSeq });
  assert.equal(reply.kind, 'success', reply.text);
  const payload = JSON.parse(reply.text);
  assert.equal(payload.action, 'compressed_summary');
  assert.equal(payload.checkpointSeq, row.checkpointSeq);
  assert.equal(payload.label, 1);
  assert.equal(payload.labelEnd, 2);
  assert.equal(payload.text,
    `（第 1–2 轮问答已压缩为以下摘要；原文已从上下文中移除）\n${summary}`);
  assert.equal(b.session.seq, seqBefore, 'reading a summary must not write to the log');

  const dump = JSON.parse(b.run({ action: 'list_json' }).text);
  const dumpRow = dump.turns.find((t) => t.label === 1);
  assert.equal(Object.hasOwn(dumpRow, 'summaryText'), false, 'the periodic dump keeps omitting text');
  assert.equal(Object.hasOwn(dumpRow, 'assistant'), false, 'the periodic dump keeps omitting previews');

  for (const checkpointSeq of [undefined, 999999, b.row(3).startSeq]) {
    const bad = b.run({ action: 'compressed_summary', checkpointSeq });
    assert.equal(bad.kind, 'error');
    assert.equal(b.session.seq, seqBefore);
  }
});

await test('labels survive compression and later turns keep their numbers', () => {
  const b = deleteBench();
  assert.equal(b.run({ action: 'compress_turns', from: 1, to: 2, summary: '摘要' }).kind, 'success');

  b.session.append('turn/start', { turn: 6 });
  b.session.append('user/message', {
    id: 'u6', role: 'user', content: [{ type: 'text', text: 'Q6 问题六' }], source: { kind: 'user' },
  }, { surfaceOp: 'append' });
  b.session.append('assistant/message', {
    turn: 6, step: 1, stream: [],
    message: {
      id: 'a6', role: 'assistant', content: [{ type: 'text', text: 'A6 回答六' }],
      source: { kind: 'model', provider: 'p', model: 'm' },
    },
  }, { surfaceOp: 'append' });
  b.session.append('turn/end', { turn: 6, reason: { kind: 'stop' } });

  assert.deepEqual(b.dump().map((r) => r.label), [1, 3, 4, 5, 6]);
  assert.equal(b.row(6).turn, 6);

  const c = bench();
  const single = c.run({ action: 'compress_turns', from: 2, to: 2, summary: '短' });
  assert.equal(single.kind, 'success', single.text);
  assert.equal(c.row(2).compressed, true);
  assert.equal(c.row(2).labelEnd, 2);
  const checkpoint = c.session.log.find(
    (e) => e.type === 'user/message' && (e.data.source || {}).kind === 'compact-checkpoint',
  );
  assert.match(checkpoint.data.content[0].text, /第 2 轮问答已压缩为以下摘要/);
});

await test('compress rejects bad summaries and ranges before writing anything', () => {
  const b = deleteBench();
  const cases = [
    [{ from: 1, to: 2, summary: '   ' }, /非空/],
    [{ from: 1, to: 2, summary: 'x'.repeat(4001) }, /4000/],
    [{ from: 1, to: 2, summary: '长'.repeat(200) }, /不比原文/],
    [{ from: 3, to: 1, summary: '短' }, /from <= to/],
    [{ from: 99, to: 100, summary: '短' }, /没有找到压缩起点/],
  ];
  for (const [payload, pattern] of cases) {
    const before = b.session.seq;
    const res = b.run({ action: 'compress_turns', ...payload });
    assert.equal(res.kind, 'error', res.text);
    assert.match(res.text, pattern);
    assert.equal(b.session.seq, before, 'a refused compression must not advance the log');
  }
  assertRestorable(b.session.log);
});

await test('compress_turns accepts the panel payload and rejects a mismatched anchor', () => {
  const b = deleteBench();
  const rows = b.dump();
  const res = b.run({
    action: 'compress_turns', from: 1, to: 2, summary: '摘要',
    fromUserSeq: rows[0].userSeq, toUserSeq: rows[1].userSeq,
  });
  assert.equal(res.kind, 'success', res.text);

  const c = deleteBench();
  const before = c.session.seq;
  const bad = c.run({
    action: 'compress_turns', from: 1, to: 2, summary: '摘要',
    fromUserSeq: 999999, toUserSeq: c.dump()[1].userSeq,
  });
  assert.equal(bad.kind, 'error');
  assert.match(bad.text, /不一致/);
  assert.equal(c.session.seq, before);
});

await test('compress accepts a removed interior and refuses compressed or running ranges', () => {
  const b = deleteBench();
  assert.equal(b.run({ action: 'delete_turn', turn: 2 }).kind, 'success');
  const res = b.run({ action: 'compress_turns', from: 1, to: 3, summary: '摘要' });
  assert.equal(res.kind, 'success', res.text);
  assert.equal(b.row(1).compressed, true);
  assert.equal(b.row(1).labelEnd, 3);
  assert.deepEqual(b.dump().map((r) => r.label), [1, 4, 5]);

  const c = deleteBench();
  assert.equal(c.run({ action: 'compress_turns', from: 2, to: 3, summary: '摘要' }).kind, 'success');
  const before = c.session.seq;
  const inside = c.run({ action: 'compress_turns', from: 1, to: 4, summary: '摘要' });
  assert.equal(inside.kind, 'error');
  assert.match(inside.text, /已压缩/);
  assert.equal(c.session.seq, before);

  const r = deleteBench({ leaveLastTurnOpen: true });
  const running = r.dump().find((t) => t.running);
  assert.ok(running, 'the fixture must leave one turn open');
  const err = r.run({ action: 'compress_turns', from: 1, to: running.label, summary: '摘要' });
  assert.equal(err.kind, 'error');
  assert.match(err.text, /进行中/);
  assert.equal(r.session.log.some((e) => e.type === 'compaction/start'), false);
});

await test('compress refuses a foreign checkpoint inside the range and unsettled tool calls', () => {
  const b = bench();
  const rows = b.dump();
  const target = rows.find((r) => r.label === 2);
  const nodes = b.session.surface.nodes;
  const shadowed = nodes.slice(nodes.indexOf(target.startSeq), nodes.indexOf(target.endSeq) + 1);
  const start = b.session.append('compaction/start', { compactionId: 'foreign-range', turn: null });
  const summary = b.session.append('compaction/summary', {
    compactionId: 'foreign-range',
    summary: [{ type: 'text', text: 'foreign summary' }],
    shadowedRange: { start: target.startSeq, end: target.endSeq },
    shadowedSeqs: shadowed,
    shadowedTokenCount: 1,
  });
  b.session.append('user/message', {
    id: 'foreign-range-cp', role: 'user', content: [{ type: 'text', text: 'foreign summary' }],
    source: { kind: 'compact-checkpoint', compactionId: 'foreign-range' },
  }, {
    surfaceOp: { op: 'replace', startSeq: target.startSeq, endSeq: target.endSeq },
    sourceEventSeqs: [start.seq, summary.seq, ...shadowed],
  });
  b.session.append('compaction/end', { compactionId: 'foreign-range', turn: null });
  const before = b.session.seq;
  const res = b.run({ action: 'compress_turns', from: 1, to: 2, summary: '摘要' });
  assert.equal(res.kind, 'error');
  assert.match(res.text, /外部压缩检查点/);
  assert.equal(b.session.seq, before);

  const c = bench({ leaveLastTurnOpen: true });
  c.session.append('turn/end', { turn: 3, reason: { kind: 'stop' } });
  const seqBefore = c.session.seq;
  const unsettled = c.run({ action: 'compress_turns', from: 1, to: 3, summary: '摘要' });
  assert.equal(unsettled.kind, 'error');
  assert.match(unsettled.text, /未返回结果/);
  assert.equal(c.session.seq, seqBefore);
});

const COMPRESS_CONFIRM = { answers: [{ id: 'q', selected: ['确认压缩'] }] };
const callCompressTool = (bench, args) => bench.compressTool.def.execute(args, {
  agent: { session: bench.session },
  signal: new AbortController().signal,
  callId: 'call-model-compress',
});

await test('the compress tool is separate and has its own switch', async () => {
  const b = deleteBench();
  assert.equal(b.compressTool.def.name, 'compress_turns');
  assert.deepEqual(b.compressTool.def.parameters.properties.action.enum, ['list', 'compress']);
  assert.deepEqual(b.masks, [{ deny: ['trim_context', 'delete_turn', 'compress_turns', 'write_note'] }]);

  b.command({ action: 'set_tool', tool: 'trim', mode: 'direct' });
  assert.deepEqual(b.masks, [{ deny: ['delete_turn', 'compress_turns', 'write_note'] }]);
  b.command({ action: 'set_tool', tool: 'delete', mode: 'direct' });
  assert.deepEqual(b.masks, [{ deny: ['compress_turns', 'write_note'] }]);
  b.command({ action: 'set_tool', tool: 'compress', mode: 'ask' });
  assert.deepEqual(b.masks, [{ deny: ['write_note'] }]);

  const json = JSON.parse(b.run({ action: 'list_json' }).text);
  assert.deepEqual(json.compressTool, { name: 'compress_turns', mode: 'ask', enabled: true });
  assert.equal(json.tool.mode, 'direct');
  assert.equal(json.deleteTool.mode, 'direct');

  const listed = JSON.parse((await callCompressTool(b, { action: 'list' })).text);
  assert.deepEqual(listed.compressible.map((row) => row.turn), [1, 2, 3]);
  assert.equal(listed.trimmable, undefined);
  assert.equal(listed.deletable, undefined);
  assert.equal(listed.recentProtected, 2);
  assert.match(listed.note, /压缩区间端点/);
});

await test('a model compress shows the summary and writes an attributed range summary', async () => {
  const questions = fakeQuestions(COMPRESS_CONFIRM);
  const b = deleteBench({ questions });
  b.command({ action: 'set_tool', tool: 'compress', mode: 'ask' });
  const out = await callCompressTool(b, {
    action: 'compress', from: 1, to: 2, summary: '这两轮只留摘要', reason: '这两轮只是探索',
  });

  assert.equal(questions.calls.length, 1);
  const card = questions.calls[0].questions[0];
  assert.equal(card.header, '确认压缩');
  assert.match(card.question, /第 1–2 轮/);
  assert.match(card.detail, /这两轮只是探索/);
  assert.match(card.detail, /问：Q1 问题一/);
  assert.match(card.detail, /答：A1 回答一/);
  assert.match(card.detail, /摘要（/);
  assert.match(card.detail, /不可撤销/);
  assert.deepEqual(card.options.map((option) => option.label), ['确认压缩', '取消']);

  assert.match(out.text, /已将第 1–2 轮压缩为摘要/);
  const summary = b.session.log.find((e) => e.type === 'compaction/summary');
  assert.equal(summary.data.trimmer.by, 'model');
  assert.equal(summary.data.trimmer.mode, 'compress');
  assert.equal(summary.data.trimmer.label, 1);
  assert.equal(summary.data.trimmer.labelEnd, 2);
  assert.match(summary.data.summary[0].text, /模型按用户开启的能力压缩/);
  assert.equal(b.row(1).compressed, true);
  assert.equal(b.row(1).labelEnd, 2);
  assertRestorable(b.session.log);
});

await test('cancelling, feedback and dryRun on compress write nothing', async () => {
  for (const answer of [
    { answers: [{ id: 'q', selected: ['取消'] }] },
    { answers: [] },
    { answers: [{ id: 'q', selected: [], custom: '不要压缩' }] },
  ]) {
    const questions = fakeQuestions(answer);
    const b = deleteBench({ questions });
    b.command({ action: 'set_tool', tool: 'compress', mode: 'ask' });
    const out = await callCompressTool(b, { action: 'compress', from: 1, to: 2, summary: '摘要' });
    if (answer.answers[0] && answer.answers[0].custom) {
      assert.match(out.text, /不要压缩/);
      assert.match(out.text, /未做任何修改/);
    } else {
      assert.match(out.text, /取消|没有.*确认/);
    }
    assert.equal(b.session.log.some((e) => e.type === 'compaction/start'), false);
  }

  const questions = fakeQuestions(COMPRESS_CONFIRM);
  const b = deleteBench({ questions });
  b.command({ action: 'set_tool', tool: 'compress', mode: 'ask' });
  const dry = await callCompressTool(b, { action: 'compress', from: 1, to: 2, summary: '摘要', dryRun: true });
  assert.match(dry.text, /未写入/);
  assert.match(dry.text, /压缩/);
  assert.match(dry.text, /token/);
  assert.equal(questions.calls.length, 0, 'dryRun must not show a card');
  assert.equal(b.session.log.some((e) => e.type === 'compaction/start'), false);
});

await test('a direct compress needs no card and protects the model tail', async () => {
  const questions = fakeQuestions(COMPRESS_CONFIRM);
  const b = deleteBench({ questions });
  b.command({ action: 'set_tool', tool: 'compress', mode: 'direct' });

  for (const range of [[4, 5], [1, 5]]) {
    const error = await failure(callCompressTool(b, {
      action: 'compress', from: range[0], to: range[1], summary: '摘要',
    }));
    assert.ok(error, `range ${range.join('-')} is inside the retention window`);
    assert.match(error.message, /最近 2 轮/);
  }
  assert.equal(b.session.log.some((e) => e.type === 'compaction/start'), false);

  const out = await callCompressTool(b, { action: 'compress', from: 1, to: 3, summary: '摘要' });
  assert.match(out.text, /已将第 1–3 轮压缩为摘要/);
  assert.equal(questions.calls.length, 0, 'direct must not ask');
  assertRestorable(b.session.log);
});

await test('recent protection uses surface labels, not the agent-loop turn number', async () => {
  const b = deleteBench();
  // A long real session can have opened turn 59 while the current surface has
  // only six registered turns. The old max(label, openTurnNumber) hid the
  // protection window completely in that case.
  b.session.append('turn/start', { turn: 50 });
  b.session.append('user/message', {
    id: 'u50', role: 'user', content: [{ type: 'text', text: 'Q50 问题' }], source: { kind: 'user' },
  }, { surfaceOp: 'append' });
  b.session.append('assistant/message', {
    turn: 50, step: 1, stream: [],
    message: {
      id: 'a50', role: 'assistant', content: [{ type: 'text', text: 'A50 回答' }],
      source: { kind: 'model', provider: 'p', model: 'm' },
    },
  }, { surfaceOp: 'append' });
  b.command({ action: 'set_tool', tool: 'compress', mode: 'direct' });

  const listed = JSON.parse((await callCompressTool(b, { action: 'list' })).text);
  assert.deepEqual(listed.compressible.map((row) => row.turn), [1, 2, 3, 4]);
  assert.equal(listed.recentProtected, 1, 'turn 5 is protected; the running turn 6 is not a candidate');

  for (const range of [[4, 5], [5, 5]]) {
    const error = await failure(callCompressTool(b, {
      action: 'compress', from: range[0], to: range[1], summary: '摘要',
    }));
    assert.ok(error);
    assert.match(error.message, /最近 2 轮/);
  }
  assert.equal(b.session.log.some((e) => e.type === 'compaction/start'), false);
});

await test('the compress tool refuses when its own switch is off and rejects other actions', async () => {
  const b = deleteBench();
  assert.ok(await failure(callCompressTool(b, { action: 'list' })), 'off must refuse');
  b.command({ action: 'set_tool', tool: 'trim', mode: 'direct' });
  assert.ok(await failure(callCompressTool(b, { action: 'list' })), 'trim must not enable compress');
  b.command({ action: 'set_tool', tool: 'delete', mode: 'direct' });
  assert.ok(await failure(callCompressTool(b, { action: 'list' })), 'delete must not enable compress');
  b.command({ action: 'set_tool', tool: 'compress', mode: 'ask' });
  assert.equal(typeof (await callCompressTool(b, { action: 'list' })).text, 'string');

  for (const args of [{ action: 'delete', turn: 1 }, { action: 'trim', turn: 1 }]) {
    const error = await failure(callCompressTool(b, args));
    assert.ok(error);
    assert.match(error.message, /未知 action/);
  }
  for (const args of [
    { action: 'compress', from: 1, to: 2, summary: '   ' },
    { action: 'compress', from: 2, to: 1, summary: '摘要' },
    { action: 'compress', from: 1, to: 2 },
  ]) {
    const error = await failure(callCompressTool(b, args));
    assert.ok(error);
  }
  assert.equal(b.session.log.some((e) => e.type === 'compaction/start'), false);
});


/* --------------------------------------------------------- notes feature */

let notesWorkspaceSerial = 0;

function notesBench(opts = {}) {
  let workspace = opts.workspace;
  if (!workspace) {
    notesWorkspaceSerial += 1;
    const root = path.join(TEST_ROOT, `notes-${notesWorkspaceSerial}-${Date.now()}`);
    workspace = { root, home: path.join(root, 'home'), folder: path.join(root, 'notes') };
    fs.mkdirSync(workspace.folder, { recursive: true });
  }
  process.env.DSH_HOME = workspace.home;
  const b = bench(opts);
  b.workspace = workspace;
  return b;
}

async function notesRoute(b, name, body = {}) {
  await b.readyServices();
  const definition = b.routes.get('/api/context-trimmer/notes/' + name);
  assert.ok(definition, `notes route ${name} must be registered`);
  const response = await definition.fetch(new Request('http://notes.test' + definition.path, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  }));
  let payload = {};
  try { payload = await response.json(); } catch { /* ignore */ }
  return { status: response.status, ...payload };
}

const noteProvider = (bench, session = bench.session) => {
  const definition = bench.promptContexts.find((entry) => entry.name === 'context-trimmer:notes');
  assert.ok(definition, 'the notes runtime context must be registered');
  return definition.text({ agent: { session } });
};

function collectReactNodes(node, out = []) {
  if (Array.isArray(node)) {
    for (const item of node) collectReactNodes(item, out);
    return out;
  }
  if (node && typeof node === 'object' && Array.isArray(node.args)) {
    out.push(node);
    for (const child of node.args.slice(2)) collectReactNodes(child, out);
  }
  return out;
}

function reactNodeText(node) {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(reactNodeText).join('');
  if (node && Array.isArray(node.args)) {
    const props = node.args[1] || {};
    return reactNodeText(props.children) + node.args.slice(2).map(reactNodeText).join('');
  }
  return '';
}

const callNoteTool = (bench, args, signal = new AbortController().signal) => bench.noteTool.def.execute(args, {
  agent: { session: bench.session },
  signal,
  callId: 'call-model-note',
});

await test('notes: folder is required, Markdown files round-trip, and trash/purge semantics hold', async () => {
  const b = notesBench();
  await b.readyServices();
  assert.ok(b.noteTool, 'write_note must be registered');
  const before = await notesRoute(b, 'list');
  assert.equal(before.ok, true);
  assert.equal(before.folder, '');
  assert.equal(before.notes.length, 0);

  const noFolder = await notesRoute(b, 'save', { note: { title: 'x', body: 'y' } });
  assert.equal(noFolder.ok, false);
  assert.equal(noFolder.status, 400);
  assert.match(noFolder.error.message, /文件夹/);

  const missing = await notesRoute(b, 'folder', { path: path.join(b.workspace.root, 'missing') });
  assert.equal(missing.ok, false);
  const assigned = await notesRoute(b, 'folder', { path: b.workspace.folder });
  assert.equal(assigned.ok, true);
  assert.equal(assigned.folder, b.workspace.folder);

  const literal = '- [ ] 写方案\n- [x] 补测试\n{{literal_var}}';
  const saved = await notesRoute(b, 'save', {
    note: { title: '本周计划', kind: 'checklist', color: 'mint', tags: ['#设计', '开发'], body: literal },
  });
  assert.equal(saved.ok, true, saved.error && saved.error.message);
  const note = saved.note;
  assert.match(note.id, /^n-[a-z0-9]+$/);
  assert.deepEqual(note.tags, ['设计', '开发']);
  assert.equal(note.trashed, false);
  const files = fs.readdirSync(b.workspace.folder).filter((name) => name.endsWith('.md'));
  assert.equal(files.length, 1);
  const filePath = path.join(b.workspace.folder, files[0]);
  const raw = fs.readFileSync(filePath, 'utf8');
  assert.match(raw, /^---\n/);
  assert.match(raw, /\ndsh_note: 1\n/);
  assert.match(raw, /- \[ \] 写方案\n- \[x\] 补测试/);
  assert.doesNotMatch(raw, /\b(injected|selected|selection)\b/i, 'selection must never be written to the note file');

  // Unmanaged Markdown is ignored; malformed managed Markdown is reported and preserved.
  fs.writeFileSync(path.join(b.workspace.folder, 'other.md'), '# unrelated markdown\n', 'utf8');
  fs.writeFileSync(path.join(b.workspace.folder, 'broken.md'), '---\ndsh_note: 1\nid: bad id\ntitle: broken\n---\nbad body\n', 'utf8');
  const listed = await notesRoute(b, 'list');
  assert.equal(listed.notes.length, 1, 'only our managed valid note is listed');
  assert.ok(listed.errors.some((entry) => entry.file === 'broken.md'));
  assert.equal(listed.notes[0].body.includes('{{literal_var}}'), true);

  const updated = await notesRoute(b, 'save', {
    note: { id: note.id, title: '本周计划（更新）', kind: 'checklist', color: 'mint', tags: ['开发'], body: '- [x] 写方案', status: 'completed' },
    expectedUpdated: note.updated,
  });
  assert.equal(updated.ok, true, updated.error && updated.error.message);
  assert.equal(updated.note.status, 'completed');
  assert.ok(updated.note.completed);
  const stale = await notesRoute(b, 'save', { note: { id: note.id, title: '旧保存', body: 'x' }, expectedUpdated: note.updated });
  assert.equal(stale.ok, false);
  assert.match(stale.error.message, /外部修改/);

  // An external editor changing the file is picked up by the next list refresh.
  fs.writeFileSync(filePath, fs.readFileSync(filePath, 'utf8').replace('- [x] 写方案', '- [ ] 外部编辑'), 'utf8');
  const external = await notesRoute(b, 'list');
  assert.match(external.notes[0].body, /外部编辑/);

  const activePurge = await notesRoute(b, 'purge', { id: note.id });
  assert.equal(activePurge.ok, false, 'an active note cannot be permanently deleted directly');
  assert.ok(fs.existsSync(filePath));
  const trashed = await notesRoute(b, 'trash', { id: note.id });
  assert.equal(trashed.ok, true);
  assert.equal(trashed.note.trashed, true);
  assert.ok(trashed.note.trashedAt);
  assert.equal(fs.existsSync(filePath), true, 'moving to trash must keep the Markdown file');
  const listedTrash = await notesRoute(b, 'list');
  assert.equal(listedTrash.notes.find((entry) => entry.id === note.id).trashed, true);
  const restored = await notesRoute(b, 'restore', { id: note.id });
  assert.equal(restored.ok, true);
  assert.equal(restored.note.trashed, false);
  assert.equal(restored.note.trashedAt, null);
  await notesRoute(b, 'trash', { id: note.id });
  const purged = await notesRoute(b, 'purge', { id: note.id });
  assert.equal(purged.ok, true, purged.error && purged.error.message);
  assert.equal(fs.existsSync(filePath), false, 'purge must unlink the Markdown file');
  assert.ok(fs.existsSync(path.join(b.workspace.folder, 'other.md')), 'purge must not touch unrelated Markdown');

  // The folder + remaining managed state survives a new Host instance.
  const b2 = notesBench({ workspace: b.workspace });
  const reloaded = await notesRoute(b2, 'list');
  assert.equal(reloaded.folder, b.workspace.folder);
  assert.equal(reloaded.notes.length, 0);
});

await test('notes: blank-created notes rename to a titled filename once a meaningful title is saved', async () => {
  const b = notesBench();
  await b.readyServices();
  await notesRoute(b, 'folder', { path: b.workspace.folder });
  const folder = b.workspace.folder;
  const fileOf = (name) => path.join(folder, name);

  const blank = await notesRoute(b, 'save', {
    note: { title: '', kind: 'text', status: 'todo', color: 'yellow', pinned: false, tags: ['待办'], body: '' },
  });
  assert.equal(blank.ok, true, blank.error && blank.error.message);
  const id = blank.note.id;
  const placeholder = `note--${id}.md`;
  assert.equal(fs.existsSync(fileOf(placeholder)), true);

  const titled = await notesRoute(b, 'save', {
    note: { id, title: '测试便签', body: '正文内容' },
    expectedUpdated: blank.note.updated,
  });
  assert.equal(titled.ok, true, titled.error && titled.error.message);
  const renamed = `测试便签--${id}.md`;
  assert.equal(fs.existsSync(fileOf(renamed)), true);
  assert.equal(fs.existsSync(fileOf(placeholder)), false);
  const raw = fs.readFileSync(fileOf(renamed), 'utf8');
  assert.match(raw, /title: 测试便签/);
  assert.match(raw, /正文内容/);
  const listed = await notesRoute(b, 'list');
  assert.equal(listed.notes.length, 1, 'renaming must not duplicate the note');
  assert.equal(listed.notes[0].id, id);
  assert.equal(listed.notes[0].title, '测试便签');
  const reloaded = notesBench({ workspace: b.workspace });
  const afterReload = await notesRoute(reloaded, 'list');
  assert.equal(afterReload.notes.find((note) => note.id === id).title, '测试便签');

  // A punctuation-only title keeps the placeholder, then a real title heals it.
  const blank2 = await notesRoute(b, 'save', { note: { title: '   ', body: '待补标题' } });
  const id2 = blank2.note.id;
  const placeholder2 = `note--${id2}.md`;
  const punct = await notesRoute(b, 'save', {
    note: { id: id2, title: '！！！', body: '待补标题' },
    expectedUpdated: blank2.note.updated,
  });
  assert.equal(punct.ok, true, punct.error && punct.error.message);
  assert.equal(fs.existsSync(fileOf(placeholder2)), true);
  const healed = await notesRoute(b, 'save', {
    note: { id: id2, title: '恢复标题', body: '待补标题' },
    expectedUpdated: punct.note.updated,
  });
  assert.equal(healed.ok, true, healed.error && healed.error.message);
  assert.equal(fs.existsSync(fileOf(`恢复标题--${id2}.md`)), true);
  assert.equal(fs.existsSync(fileOf(placeholder2)), false);

  // A future title edit on an already-titled note keeps its established filename.
  const retitled = await notesRoute(b, 'save', {
    note: { id, title: '新标题', body: '正文内容' },
    expectedUpdated: titled.note.updated,
  });
  assert.equal(retitled.ok, true, retitled.error && retitled.error.message);
  assert.equal(fs.existsSync(fileOf(renamed)), true, 'existing external links keep the original filename');
  assert.equal(fs.existsSync(fileOf(`新标题--${id}.md`)), false);

  // Never overwrite another file at the desired name.
  const blank3 = await notesRoute(b, 'save', { note: { title: '', body: '冲突前正文' } });
  const id3 = blank3.note.id;
  const placeholder3 = `note--${id3}.md`;
  const conflictName = `冲突标题--${id3}.md`;
  fs.writeFileSync(fileOf(conflictName), 'external target', 'utf8');
  const placeholderBefore = fs.readFileSync(fileOf(placeholder3), 'utf8');
  const conflict = await notesRoute(b, 'save', {
    note: { id: id3, title: '冲突标题', body: '不应写入' },
    expectedUpdated: blank3.note.updated,
  });
  assert.equal(conflict.ok, false);
  assert.match(conflict.error.message, /目标文件名已存在/);
  assert.equal(fs.readFileSync(fileOf(conflictName), 'utf8'), 'external target');
  assert.equal(fs.readFileSync(fileOf(placeholder3), 'utf8'), placeholderBefore, 'conflict leaves the original file untouched');
});

await test('notes: editor switches between rendered reading and raw Markdown editing; backdrop no longer saves/closes', async () => {
  const plugin = await loadClientPlugin();
  const modals = plugin.__notes && plugin.__notes.__modalTest;
  const React = plugin.__react;
  assert.ok(modals && React, 'modal test hooks and the hook-aware test React must be exposed');
  assert.equal(modals.__hasMarkdownText(), true, 'the test module table provides the shared Markdown renderer');
  const pkg = JSON.parse(fs.readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
  assert.ok((pkg.dsh.client.external || []).includes('@deepseek-ai/dsh-client-ui-primitives/client'),
    'the client manifest must declare the shared Markdown renderer as an external module');
  assert.equal(modals.defaultEditorMode({ title: '', body: '   ' }), 'edit');
  assert.equal(modals.defaultEditorMode({ title: '标题', body: '' }), 'read');
  assert.equal(modals.defaultEditorMode({ title: '', body: '正文' }), 'read');

  const draft = {
    id: 'n-modal', title: '测试标题', kind: 'text', status: 'todo', color: 'yellow',
    body: '# 一级标题\n\n**粗体** 与 `code`', tags: ['测试'], pinned: false,
    created: '2026-12-27T10:00:00.000Z', completed: null, trashed: false,
  };
  let closed = 0;
  const props = {
    draft, saveError: '', onChange: () => {}, onStatus: () => {}, onColor: () => {},
    onPin: () => {}, onDelete: () => {}, onClose: () => { closed += 1; },
  };
  const render = (p) => {
    React.__beginRender();
    return collectReactNodes([modals.EditorModal(p)]);
  };
  const byProp = (nodes, key, value) => nodes.find((node) => node.args[1] && node.args[1][key] === value);
  const modeButtons = (nodes) => nodes.filter((node) => node.args[0] === 'button'
    && String((node.args[1] || {}).className || '').includes('note-mode-btn'));

  React.__resetHooks();
  let nodes = render(props);
  let backdrop = byProp(nodes, 'id', 'editorBackdrop');
  assert.ok(backdrop);
  assert.equal(backdrop.args[1].onClick, undefined, 'clicking the editor backdrop must not close the note');
  assert.ok(nodes.some((node) => node.args[0] === 'h2' && reactNodeText(node) === '测试标题'));
  assert.ok(nodes.some((node) => typeof node.args[0] === 'function' && node.args[0].name === 'ReadMarkdown'
    && node.args[1] && node.args[1].text === draft.body), 'read mode renders the full Markdown body');
  assert.equal(nodes.some((node) => node.args[0] === 'textarea'), false, 'read mode has no raw Markdown textarea');
  assert.equal(byProp(nodes, 'id', 'modalTitleInput'), undefined, 'read mode has no title input');
  assert.equal(byProp(nodes, 'id', 'modalTypeTabs'), undefined, 'read mode does not switch note types');
  assert.equal(byProp(nodes, 'id', 'modalTagInput'), undefined, 'read mode has no tag editor');
  assert.equal(nodes.some((node) => node.args[1] && node.args[1]['data-rm-tag'] !== undefined), false);
  assert.ok(byProp(nodes, 'id', 'modalPinBtn'), 'a todo note keeps its pin control');
  let mode = modeButtons(nodes);
  assert.equal(mode.length, 2);
  assert.equal(reactNodeText(mode[0]), '阅读');
  assert.equal(reactNodeText(mode[1]), '编辑');
  assert.equal(mode[0].args[1]['aria-pressed'], 'true');
  assert.equal(mode[1].args[1]['aria-pressed'], 'false');
  const closeBtn = byProp(nodes, 'id', 'modalCloseBtn');
  assert.ok(closeBtn);
  closeBtn.args[1].onClick();
  assert.equal(closed, 1, 'the explicit close button still closes the note');

  // Clicking 编辑 keeps the same draft and switches to raw Markdown editing.
  mode[1].args[1].onClick();
  nodes = render(props);
  mode = modeButtons(nodes);
  assert.equal(mode[0].args[1]['aria-pressed'], 'false');
  assert.equal(mode[1].args[1]['aria-pressed'], 'true');
  assert.ok(nodes.some((node) => node.args[0] === 'textarea' && node.args[1].value === draft.body), 'edit mode shows raw Markdown');
  assert.equal(byProp(nodes, 'id', 'modalTitleInput').args[1].value, draft.title);
  assert.ok(byProp(nodes, 'id', 'modalTypeTabs'));
  backdrop = byProp(nodes, 'id', 'editorBackdrop');
  assert.equal(backdrop.args[1].onClick, undefined, 'the backdrop stays inert in edit mode too');

  // New empty notes still open directly in edit mode.
  React.__resetHooks();
  nodes = render({
    ...props,
    draft: { ...draft, id: 'n-empty', title: '', body: '' },
  });
  assert.ok(nodes.some((node) => node.args[0] === 'textarea'), 'an empty new note opens in edit mode');
  assert.ok(byProp(nodes, 'id', 'modalTitleInput'));
  assert.equal(modeButtons(nodes)[1].args[1]['aria-pressed'], 'true');

  // Checklist read mode shows rendered rows, not editable checklist controls.
  React.__resetHooks();
  nodes = render({
    ...props,
    draft: { ...draft, id: 'n-check', title: '清单', kind: 'checklist', body: '- [x] 完成\n- [ ] 待办' },
  });
  assert.equal(nodes.some((node) => node.args[0] === 'textarea'), false);
  assert.equal(byProp(nodes, 'id', 'modalChecklist'), undefined);
  const checklistText = nodes.map(reactNodeText).join('|');
  assert.match(checklistText, /完成/);
  assert.match(checklistText, /待办/);

  // Completed notes live in the archive and no longer expose pinning.
  React.__resetHooks();
  nodes = render({
    ...props,
    draft: { ...draft, id: 'n-completed', status: 'completed', completed: '2027-01-01T10:00:00.000Z', pinned: true },
  });
  assert.equal(byProp(nodes, 'id', 'modalPinBtn'), undefined, 'completed notes must not show a pin control');

  // The shared Markdown renderer is actually selected when available.
  const readTree = collectReactNodes([modals.ReadMarkdown({ text: draft.body, variant: 'body' })]);
  assert.ok(readTree.some((node) => typeof node.args[0] === 'function' && node.args[0].name === 'MarkdownText'
    && node.args[1] && node.args[1].text === draft.body && node.args[1].omitHtml === true));
  assert.ok(readTree.some((node) => typeof node.args[0] === 'function' && node.args[0].name === 'MarkdownDelegateProvider'
    && typeof node.args[1].openExternalLink === 'function'), 'links open through the Markdown delegate instead of navigating the app');

  // Other confirmation/setup dialogs keep backdrop dismissal.
  let folderClosed = 0;
  const folderNodes = collectReactNodes([modals.FolderModal({
    folder: '', folderDraft: '', folderError: '', folderBusy: false, serverWarning: '', fileErrors: [],
    onDraftChange: () => {}, onPick: () => {}, onApply: () => {}, onClose: () => { folderClosed += 1; },
  })]);
  const folderBackdrop = byProp(folderNodes, 'id', 'folderBackdrop');
  assert.ok(folderBackdrop);
  const sameFolderEvent = {};
  folderBackdrop.args[1].onClick({ target: sameFolderEvent, currentTarget: sameFolderEvent });
  assert.equal(folderClosed, 1, 'folder setup may still close by clicking outside');

  let purgeCancelled = 0;
  const purgeNodes = collectReactNodes([modals.PurgeModal({
    note: { title: '测试' }, busy: false, onCancel: () => { purgeCancelled += 1; }, onConfirm: () => {},
  })]);
  const purgeBackdrop = byProp(purgeNodes, 'id', 'purgeBackdrop');
  assert.ok(purgeBackdrop);
  const samePurgeEvent = {};
  purgeBackdrop.args[1].onClick({ target: samePurgeEvent, currentTarget: samePurgeEvent });
  assert.equal(purgeCancelled, 1, 'purge confirmation may still close by clicking outside');
});

await test('notes: every board card uses the same 280px square size with a full-height body', async () => {
  const css = fs.readFileSync(new URL('./frontend/client.notes.styles.js', import.meta.url), 'utf8');
  const cardRule = /\.ctr-notes-root \.sticky-note \{[^}]*\}/.exec(css);
  assert.ok(cardRule, 'the base sticky-note rule must exist');
  assert.match(cardRule[0], /width:\s*280px/);
  assert.match(cardRule[0], /height:\s*280px/, 'all notes must share the yellow note-card height');
  const clickRule = /\.ctr-notes-root \.note-click-area \{[^}]*\}/.exec(css);
  assert.ok(clickRule, 'the clickable card area rule must exist');
  assert.match(clickRule[0], /flex:\s*1 1 auto/);
  assert.match(clickRule[0], /display:\s*flex/);
  assert.match(clickRule[0], /overflow:\s*hidden/);
  const bodyRule = /\.ctr-notes-root \.note-body \{[^}]*\}/.exec(css);
  assert.ok(bodyRule, 'the note body rule must exist');
  assert.match(bodyRule[0], /flex:\s*1 1 auto/);
  assert.match(bodyRule[0], /min-height:\s*0/);
  assert.match(bodyRule[0], /overflow:\s*hidden/);
  assert.match(css, /\.ctr-notes-root \.note-meta-row \{[^}]*flex:\s*none/);
  assert.match(css, /\.ctr-notes-root \.note-status-bar \{[^}]*flex:\s*none/);
  assert.match(css, /\.ctr-notes-root \.sidebar-list \{[^}]*min-height:\s*0/);
  assert.match(css, /\.ctr-notes-root \.sidebar-list > \* \{[^}]*flex:\s*none/);
});

await test('notes: selection is per-session, bounded to five, and forced into runtime context', async () => {
  const b = notesBench();
  await b.readyServices();
  await notesRoute(b, 'folder', { path: b.workspace.folder });
  const a = (await notesRoute(b, 'save', { note: { title: '便签A', body: '正文A {{literal_var}}' } })).note;
  const c = (await notesRoute(b, 'save', { note: { title: '便签C', body: '正文C' } })).note;
  const d = (await notesRoute(b, 'save', { note: { title: '便签D', body: '正文D' } })).note;

  assert.equal(b.promptContexts.length, 1);
  const provider = b.promptContexts[0];
  assert.equal(provider.required, true);
  assert.equal(provider.interpolate, false);
  assert.equal(provider.order, 300);
  assert.equal(noteProvider(b), '', 'no selection -> no injected context');

  const selected = b.command({ action: 'set_notes', ids: [a.id, c.id] });
  assert.equal(selected.kind, 'success', selected.text);
  const json = JSON.parse(b.run({ action: 'list_json' }).text);
  assert.deepEqual(json.noteInjection.ids, [a.id, c.id]);
  assert.equal(json.noteTool.name, 'write_note');
  assert.equal(json.noteTool.mode, 'off');
  const injected = noteProvider(b);
  assert.match(injected, /用户选中的便签/);
  assert.match(injected, new RegExp(`<note id="${a.id}"`));
  assert.match(injected, /正文A \{\{literal_var\}\}/);
  assert.match(injected, /正文C/);
  assert.doesNotMatch(injected, /正文D/, 'unselected notes must not leak into the context');
  assert.equal(injected.includes('</note>'), true);

  const selectionEvent = [...b.session.log].reverse().find((ev) => ev.type === 'command/run'
    && ev.data && ev.data.name === 'trim_context' && JSON.parse(ev.data.args).action === 'set_notes');
  assert.ok(selectionEvent);
  assert.doesNotMatch(selectionEvent.data.args, /正文A|正文C|literal_var/);
  assert.match(selectionEvent.data.args, new RegExp(a.id));

  const tooMany = b.command({ action: 'set_notes', ids: ['n-one', 'n-two', 'n-three', 'n-four', 'n-five', 'n-six'] });
  assert.equal(tooMany.kind, 'error');
  assert.deepEqual(JSON.parse(b.run({ action: 'list_json' }).text).noteInjection.ids, [a.id, c.id], 'an invalid selection event must be ignored');

  // A trashed selected note is skipped, and comes back when restored.
  await notesRoute(b, 'trash', { id: a.id });
  const whileTrashed = noteProvider(b);
  assert.doesNotMatch(whileTrashed, /正文A/);
  assert.match(whileTrashed, /正文C/);
  const trashedInfo = JSON.parse(b.run({ action: 'list_json' }).text).noteInjection;
  assert.equal(trashedInfo.notes.find((row) => row.id === a.id).trashed, true);
  await notesRoute(b, 'restore', { id: a.id });
  assert.match(noteProvider(b), /正文A/, 'restoring a still-selected note resumes injection');

  // Purging a selected note leaves a missing id that is skipped without writing the session log.
  await notesRoute(b, 'trash', { id: c.id });
  await notesRoute(b, 'purge', { id: c.id });
  const whileMissing = noteProvider(b);
  assert.doesNotMatch(whileMissing, /正文C/);
  const missingInfo = JSON.parse(b.run({ action: 'list_json' }).text).noteInjection;
  assert.equal(missingInfo.notes.find((row) => row.id === c.id).missing, true);
  assert.deepEqual(missingInfo.ids, [a.id, c.id], 'ids remain in the session state; missing notes are just skipped');

  // Clearing selection is valid and returns an empty string (no blank context section).
  assert.equal(b.command({ action: 'set_notes', ids: [] }).kind, 'success');
  assert.equal(noteProvider(b), '');
  assert.ok(d.id);
});

await test('notes: a fork inherits selection, isolates later changes, and does not inherit the write switch', async () => {
  const parent = new FakeSession(buildConversation());
  const b = notesBench({ session: parent });
  await b.readyServices();
  await notesRoute(b, 'folder', { path: b.workspace.folder });
  const a = (await notesRoute(b, 'save', { note: { title: '给分叉看的', body: '继承正文A' } })).note;
  const c = (await notesRoute(b, 'save', { note: { title: '后来选的', body: '后来正文C' } })).note;
  assert.equal(b.command({ action: 'set_notes', ids: [a.id] }).kind, 'success');
  await b.readyServices();
  assert.match(noteProvider(b, parent), /继承正文A/);

  const forkEvents = parent.log.concat([{ type: 'session/end-seed', seq: parent.log.length, data: { inherited: true } }]);
  const child = new FakeSession(forkEvents, forkEvents.length);
  assert.match(noteProvider(b, child), /继承正文A/, 'the fork must inherit the parent selection at fork time');

  // Parent moves on; the existing child must keep its snapshot.
  assert.equal(b.command({ action: 'set_notes', ids: [c.id] }).kind, 'success');
  assert.match(noteProvider(b, parent), /后来正文C/);
  assert.doesNotMatch(noteProvider(b, parent), /继承正文A/);
  assert.match(noteProvider(b, child), /继承正文A/);
  assert.doesNotMatch(noteProvider(b, child), /后来正文C/);

  // A child's own selection wins for itself only.
  child.append('command/run', {
    commandId: 'child-select', name: 'trim_context',
    args: JSON.stringify({ action: 'set_notes', ids: [c.id] }), source: { kind: 'user' },
  });
  assert.match(noteProvider(b, child), /后来正文C/);
  assert.match(noteProvider(b, parent), /后来正文C/);
  assert.equal(b.command({ action: 'set_notes', ids: [] }).kind, 'success');
  assert.equal(noteProvider(b, parent), '');
  assert.match(noteProvider(b, child), /后来正文C/, 'clearing the parent must not clear an existing fork');

  // The write switch follows the existing ownEvents() authorization rule: not inherited.
  const p2 = new FakeSession(buildConversation());
  p2.append('command/run', {
    commandId: 'parent-note-switch', name: 'trim_context',
    args: JSON.stringify({ action: 'set_tool', tool: 'note', mode: 'direct' }), source: { kind: 'user' },
  });
  const c2Events = p2.log.concat([{ type: 'session/end-seed', seq: p2.log.length, data: { inherited: true } }]);
  const c2 = new FakeSession(c2Events, c2Events.length);
  assert.equal(masksFor(p2).some((mask) => !mask.deny.includes('write_note')), true, 'parent note switch is on');
  assert.equal(masksFor(c2).some((mask) => mask.deny.includes('write_note')), true, 'a fork starts with model note writing denied');
});

await test('notes: write_note is a switched, confirmation-aware create/update tool with no delete surface', async () => {
  const questions = fakeQuestions({ answers: [{ id: 'q', selected: ['确认新建便签'] }] });
  const b = notesBench({ questions });
  await b.readyServices();
  await notesRoute(b, 'folder', { path: b.workspace.folder });
  await b.readyServices();

  const def = b.noteTool.def;
  assert.equal(def.name, 'write_note');
  assert.deepEqual(Object.keys(def.parameters.properties).sort(), ['color', 'content', 'id', 'kind', 'reason', 'status', 'tags', 'title']);
  assert.deepEqual(def.parameters.required, ['content']);
  assert.equal(def.parameters.properties.action, undefined);
  assert.equal(def.parameters.properties.trashed, undefined);
  assert.equal(b.registered.some((entry) => entry.def.name !== 'write_note' && /delete.*note|note.*delete|trash.*note/i.test(entry.def.name)), false);
  assert.equal(b.masks.some((mask) => mask.deny.includes('write_note')), true, 'write_note starts off');
  const off = await failure(callNoteTool(b, { title: 'x', content: 'y' }));
  assert.ok(off);
  assert.match(off.message, /已关闭/);

  b.command({ action: 'set_tool', tool: 'note', mode: 'ask' });
  assert.equal(b.masks.some((mask) => mask.deny.includes('write_note')), false);
  assert.deepEqual(JSON.parse(b.run({ action: 'list_json' }).text).noteTool, { name: 'write_note', mode: 'ask', enabled: true });
  const out = await callNoteTool(b, {
    title: '会议纪要', content: '## 结论\n- 通过', tags: ['工作'], color: 'blue', reason: '记录会议',
  });
  assert.equal(questions.calls.length, 1);
  const card = questions.calls[0].questions[0];
  assert.equal(card.header, '确认写便签');
  assert.match(card.question, /新建便签/);
  assert.match(card.detail, /会议纪要/);
  assert.match(card.detail, /记录会议/);
  assert.match(card.detail, /不会删除便签/);
  assert.deepEqual(card.options.map((option) => option.label), ['确认新建便签', '取消']);
  assert.match(out.text, /已新建便签/);
  let listed = await notesRoute(b, 'list');
  assert.equal(listed.notes.length, 1);
  const id = listed.notes[0].id;
  assert.equal(listed.notes[0].color, 'blue');
  assert.equal(listed.notes[0].title, '会议纪要');
  assert.deepEqual(JSON.parse(b.run({ action: 'list_json' }).text).noteInjection.ids, [], 'writing a note must not select it');

  // Cancel writes nothing.
  const cancelBench = notesBench({ questions: fakeQuestions({ answers: [{ id: 'q', selected: ['取消'] }] }) });
  await notesRoute(cancelBench, 'folder', { path: cancelBench.workspace.folder });
  cancelBench.command({ action: 'set_tool', tool: 'note', mode: 'ask' });
  const cancelled = await callNoteTool(cancelBench, { title: '不保存', content: '不会写' });
  assert.match(cancelled.text, /取消了本次/);
  assert.equal((await notesRoute(cancelBench, 'list')).notes.length, 0);

  // Typed feedback goes back to the model and writes nothing.
  const feedbackBench = notesBench({ questions: fakeQuestions({ answers: [{ id: 'q', selected: [], custom: '标题再短一点' }] }) });
  await notesRoute(feedbackBench, 'folder', { path: feedbackBench.workspace.folder });
  feedbackBench.command({ action: 'set_tool', tool: 'note', mode: 'ask' });
  const feedback = await callNoteTool(feedbackBench, { title: '一个很长的标题', content: '正文' });
  assert.match(feedback.text, /用户没有确认/);
  assert.match(feedback.text, /标题再短一点/);
  assert.equal((await notesRoute(feedbackBench, 'list')).notes.length, 0);

  // Direct update requires no card and changes the Markdown file.
  b.command({ action: 'set_tool', tool: 'note', mode: 'direct' });
  const callsBefore = questions.calls.length;
  const updated = await callNoteTool(b, { id, title: '会议纪要（更新）', content: '更新后的正文' });
  assert.match(updated.text, /已更新便签/);
  assert.equal(questions.calls.length, callsBefore);
  listed = await notesRoute(b, 'list');
  assert.equal(listed.notes[0].body, '更新后的正文');
  assert.equal(listed.notes[0].title, '会议纪要（更新）');

  // Trashed notes cannot be updated through the tool; restore remains a UI action.
  await notesRoute(b, 'trash', { id });
  const trashedEdit = await failure(callNoteTool(b, { id, content: '偷改' }));
  assert.ok(trashedEdit);
  assert.match(trashedEdit.message, /垃圾桶/);

  // No configured folder: the tool reports the setup requirement instead of guessing a path.
  const noFolderBench = notesBench({ questions: fakeQuestions({}) });
  noFolderBench.command({ action: 'set_tool', tool: 'note', mode: 'direct' });
  const noFolder = await failure(callNoteTool(noFolderBench, { title: 'x', content: 'y' }));
  assert.ok(noFolder);
  assert.match(noFolder.message, /文件夹/);

  // Empty content and oversized content are refused before writing.
  b.command({ action: 'set_tool', tool: 'note', mode: 'direct' });
  assert.ok(await failure(callNoteTool(b, { title: '空', content: '   ' })));
  assert.ok(await failure(callNoteTool(b, { title: '太长', content: 'x'.repeat(8001) })));
});

await test('notes: Windows replace fallback retries EPERM and falls back to copy / direct write with rollback', async () => {
  const transient = (code, message = code) => Object.assign(new Error(message), { code });
  const options = { platform: 'win32', retryDelays: [0] };

  // Transient rename EPERM: a retry succeeds without touching fallback paths.
  let renameCalls = 0;
  assert.equal(await replaceFileSafely('note.md', 'note.tmp', 'new', {
    rename: async () => { renameCalls += 1; if (renameCalls === 1) throw transient('EPERM'); },
  }, { platform: 'win32', retryDelays: [0, 1] }), 'rename');
  assert.equal(renameCalls, 2);

  // Cloud-sync / filter drivers that reject replace-rename but accept CopyFileW.
  const unlinked = [];
  assert.equal(await replaceFileSafely('note.md', 'note.tmp', 'new', {
    rename: async () => { throw transient('EPERM'); },
    copyFile: async () => {},
    unlink: async (file) => { unlinked.push(file); },
  }, options), 'copy');
  assert.deepEqual(unlinked, ['note.tmp']);

  // Both rename and copy refused, but direct in-place write is allowed.
  const directWrites = [];
  unlinked.length = 0;
  assert.equal(await replaceFileSafely('note.md', 'note.tmp', 'new', {
    rename: async () => { throw transient('EPERM'); },
    copyFile: async () => { throw transient('EACCES'); },
    readFile: async () => 'old',
    writeFile: async (file, text) => { directWrites.push([file, text]); },
    unlink: async (file) => { unlinked.push(file); },
  }, options), 'write');
  assert.deepEqual(directWrites, [['note.md', 'new']]);
  assert.deepEqual(unlinked, ['note.tmp']);

  // Every replace path refused: restore previous content, surface the error.
  const attempted = [];
  const finalError = transient('EBUSY', 'destination busy');
  let caught = null;
  try {
    await replaceFileSafely('note.md', 'note.tmp', 'new', {
      rename: async () => { throw transient('EPERM'); },
      copyFile: async () => { throw transient('EACCES'); },
      readFile: async () => 'old content',
      writeFile: async (file, text) => { attempted.push([file, text]); throw finalError; },
      unlink: async () => {},
    }, options);
  } catch (error) { caught = error; }
  assert.equal(caught, finalError);
  assert.deepEqual(attempted, [['note.md', 'new'], ['note.md', 'old content']]);

  // Non-transient errors do not trigger Windows fallback writes.
  let copyCalls = 0;
  await assert.rejects(() => replaceFileSafely('note.md', 'note.tmp', 'new', {
    rename: async () => { throw transient('ENOENT', 'missing destination directory'); },
    copyFile: async () => { copyCalls += 1; },
  }, options), /missing destination directory/);
  assert.equal(copyCalls, 0);
});

await test('notes: client helpers and chunk handoff load through the independent frontend module', async () => {
  const plugin = await loadClientPlugin();
  const helpers = plugin.__notes && plugin.__notes.__test;
  assert.ok(helpers, 'the notes chunk must expose its test helpers');
  assert.deepEqual(plugin.__chunkFiles, [
    'client.notes.cards.js', 'client.notes.data.js', 'client.notes.inject.js', 'client.notes.js',
    'client.notes.modals.js', 'client.notes.page.js', 'client.notes.shared.js', 'client.notes.styles.js', 'client.notes.ui.js',
  ], 'all notes chunks must register and be reachable through the entry dependency graph');
  assert.deepEqual(helpers.parseTasks('- [x] 完成\n普通行\n- [ ] 未完成'), [{ done: true, text: '完成' }, { done: false, text: '普通行' }, { done: false, text: '未完成' }]);
  const code = helpers.parseCodeBody('顶栏说明：\n```css\nbackdrop-filter: blur(22px);\n```');
  assert.deepEqual(code, { intro: '顶栏说明：', code: 'backdrop-filter: blur(22px);' });
  assert.deepEqual(helpers.parseCodeBody('plain();'), { intro: '', code: 'plain();' });
  assert.deepEqual(helpers.parseTagsText('#设计, 开发  设计\n#上线'), ['设计', '开发', '上线']);
  assert.deepEqual(helpers.checklistToMarkdown([{ done: false, text: '写方案' }, { done: true, text: '补测试' }]), '- [ ] 写方案\n- [x] 补测试');
  const items = helpers.parseChecklistItems('- [x] 完成\n普通行\n- [ ] 未完成');
  assert.deepEqual(items, [{ done: true, text: '完成' }, { done: false, text: '普通行' }, { done: false, text: '未完成' }]);
  assert.equal(helpers.parseChecklistItems('').length, 1, 'an empty checklist editor still has one editable row');
  assert.equal(helpers.apiUrl('list'), '/api/context-trimmer/notes/list');
  const previousDocument = globalThis.document;
  try {
    globalThis.document = { baseURI: 'http://127.0.0.1:51921/proxy/sub/' };
    assert.equal(helpers.apiUrl('list'), 'http://127.0.0.1:51921/proxy/sub/api/context-trimmer/notes/list');
    globalThis.document = { baseURI: 'http://127.0.0.1:51921/' };
    assert.equal(helpers.apiUrl('list'), 'http://127.0.0.1:51921/api/context-trimmer/notes/list');
  } finally {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  }
});

await test('notes: injection search shows the 10 most recent notes, then narrows by relevance', async () => {
  const plugin = await loadClientPlugin();
  const api = plugin.__notes && plugin.__notes.__injectTest;
  assert.ok(api, 'the inject chunk must expose its search helper');

  const notes = Array.from({ length: 14 }, (_, index) => ({
    id: `note-${index}`,
    title: `日常便签 ${index}`,
    body: `第 ${index} 条正文，包含日常记录`,
    tags: ['日常'],
    updated: `2026-12-${String(index + 1).padStart(2, '0')}T12:00:00.000Z`,
  }));
  notes.push(
    { id: 'selected', title: '已选便签', body: '已经加入当前会话', updated: '2026-12-31T00:00:00.000Z' },
    { id: 'trash', title: '垃圾便签', body: '不在候选里', trashed: true, updated: '2026-12-30T00:00:00.000Z' },
    { id: 'title-match', title: '专项搜索', body: '标题命中', updated: '2026-12-02T00:00:00.000Z' },
    { id: 'tag-match', title: '标签笔记', body: '标签命中', tags: ['专项搜索'], updated: '2026-12-10T00:00:00.000Z' },
    { id: 'body-match', title: '正文笔记', body: '正文里写着专项搜索', updated: '2026-12-11T00:00:00.000Z' },
    { id: 'multi-match', title: '专项 搜索 两词都在', body: '多词正文', updated: '2026-12-01T00:00:00.000Z' },
    { id: 'missing-token', title: '专项记录', body: '只有第一个词', updated: '2026-12-12T00:00:00.000Z' },
  );

  const recent = api.noteSearchRows(notes, ['selected'], '', 10);
  assert.equal(recent.length, 10);
  assert.equal(recent[0].id, 'note-13', 'empty query lists the latest available notes first');
  assert.ok(recent.every((row) => row.id !== 'selected' && row.id !== 'trash'));
  assert.equal(new Set(recent.map((row) => row.id)).size, 10);

  const matched = api.noteSearchRows(notes, ['selected'], '专项搜索', 10);
  assert.deepEqual(matched.map((row) => row.id).slice(0, 3), ['title-match', 'tag-match', 'body-match']);
  assert.ok(matched.every((row) => row.id !== 'selected' && row.id !== 'trash'));
  assert.ok(matched.every((row) => row.title.includes('专项搜索') || row.snippet.includes('专项搜索') || row.id === 'multi-match'));
  assert.ok(matched.some((row) => row.id === 'title-match'));
  assert.ok(matched.find((row) => row.id === 'body-match').snippet.includes('专项搜索'));

  const multi = api.noteSearchRows(notes, [], '专项 搜索', 10);
  assert.ok(multi.some((row) => row.id === 'multi-match'), 'all whitespace-separated tokens must match');
  assert.ok(!multi.some((row) => row.id === 'missing-token'), 'a note missing one token is excluded');
  assert.equal(api.noteSearchRows(notes, [], '完全不存在的关键词', 10).length, 0);
});

await test('notes: one-time injection inserts the full note as a composer quote without sending', async () => {
  const plugin = await loadClientPlugin();
  const api = plugin.__notes && plugin.__notes.__injectTest;
  assert.ok(api && typeof api.insertNoteQuote === 'function');
  const note = {
    id: 'note-one',
    title: '测试便签',
    body: '## 小节\n\n正文 **加粗**\n- 条目',
  };
  assert.equal(api.noteFullText(note), '# 测试便签\n\n## 小节\n\n正文 **加粗**\n- 条目');
  assert.equal(api.noteFullText({ title: '只有标题', body: '  ' }), '# 只有标题');
  assert.equal(api.noteFullText({ title: '', body: '只有正文' }), '只有正文');
  assert.equal(api.noteFullText({ title: '', body: '' }), '');

  const calls = [];
  let focused = 0;
  const binding = { ctx: { scoped: true } };
  const input = {
    insertQuote(text, summary) {
      calls.push({ text, summary });
      return true;
    },
    focus() { focused += 1; },
  };
  const ctx = {
    get(name) {
      if (name === 'sessions') return { binding: (id) => (id === 's-1' ? binding : undefined) };
      if (name === 'conversation') {
        return { input: { for: (actx) => { assert.equal(actx, binding.ctx); return input; } } };
      }
      return undefined;
    },
  };
  const full = api.insertNoteQuote(ctx, 's-1', note);
  assert.equal(full, api.noteFullText(note));
  assert.equal(calls.length, 1);
  assert.equal(calls[0].text, full, 'the quote carries the full Markdown');
  assert.deepEqual(calls[0].summary, {
    label: '🗒️', title: '测试便签', detail: '拾贴 Memoir 便签 · 全文已附入本条消息', body: '测试便签',
  });
  assert.equal(focused, 1, 'insertion focuses the composer');

  const blocked = {
    get(name) {
      if (name === 'sessions') return { binding: () => binding };
      if (name === 'conversation') return { input: { for: () => ({ insertQuote: () => false, focus() { focused += 1; } }) } };
      return undefined;
    },
  };
  assert.throws(() => api.insertNoteQuote(blocked, 's-1', note), /不可编辑/);
  assert.equal(focused, 1, 'a refused insertion must not steal focus');
  assert.throws(() => api.insertNoteQuote(ctx, 's-1', { title: '', body: '' }), /没有可插入/);
  assert.throws(() => api.insertNoteQuote({ get: () => undefined }, 's-1', note), /会话服务不可用/);
  assert.throws(() => api.insertNoteQuote({ get: (name) => (name === 'sessions' ? { binding: () => undefined } : undefined) }, 's-1', note), /尚未打开/);
});

await test('notes: pinned notes sort before unpinned notes without changing the base order', async () => {
  const plugin = await loadClientPlugin();
  const helpers = plugin.__notes && plugin.__notes.__test;
  assert.ok(helpers && typeof helpers.pinnedFirst === 'function');
  const byId = (a, b) => a.id.localeCompare(b.id);
  const notes = [
    { id: 'a', pinned: false, created: '2026-12-27T01:00:00.000Z' },
    { id: 'b', pinned: true, created: '2026-12-27T02:00:00.000Z' },
    { id: 'c', pinned: false, created: '2026-12-27T03:00:00.000Z' },
    { id: 'd', pinned: true, created: '2026-12-27T04:00:00.000Z' },
  ];
  assert.deepEqual(notes.slice().sort(helpers.pinnedFirst(byId)).map((n) => n.id), ['b', 'd', 'a', 'c']);
  assert.equal(helpers.comparePinnedFirst(notes[1], notes[0]) < 0, true);
  assert.equal(helpers.comparePinnedFirst(notes[0], notes[2]), 0);
  const todo = notes.slice().sort(helpers.pinnedFirst((a, b) => new Date(b.created) - new Date(a.created)));
  assert.deepEqual(todo.map((n) => n.id), ['d', 'b', 'c', 'a'], 'pinned notes keep newest-first order among themselves');
});

await test('notes: completed archive ignores pin, follows completion time, and loads 20-row pages', async () => {
  const plugin = await loadClientPlugin();
  const helpers = plugin.__notes && plugin.__notes.__test;
  assert.ok(helpers && typeof helpers.compareCompleted === 'function' && typeof helpers.archiveSlice === 'function');
  assert.equal(helpers.ARCHIVE_PAGE_SIZE, 20);
  const notes = [
    { id: 'old-pin', status: 'completed', pinned: true, completed: '2027-01-01T01:00:00.000Z', created: '2026-12-01T00:00:00.000Z' },
    { id: 'new', status: 'completed', pinned: false, completed: '2027-01-01T03:00:00.000Z', created: '2026-12-01T00:00:00.000Z' },
    { id: 'mid', status: 'completed', pinned: true, completed: '2027-01-01T02:00:00.000Z', created: '2027-01-01T00:00:00.000Z' },
  ];
  assert.deepEqual(notes.slice().sort((a, b) => helpers.compareCompleted(a, b, 'desc')).map((n) => n.id), ['new', 'mid', 'old-pin'],
    'a pinned completed note is not promoted');
  assert.deepEqual(notes.slice().sort((a, b) => helpers.compareCompleted(a, b, 'asc')).map((n) => n.id), ['old-pin', 'mid', 'new']);

  const all = Array.from({ length: 45 }, (_, index) => ({ id: `n-${index}` }));
  const first = helpers.archiveSlice(all, 20);
  assert.equal(first.loaded, 20);
  assert.equal(first.total, 45);
  assert.equal(first.hasMore, true);
  assert.equal(first.nextLimit, 40);
  const second = helpers.archiveSlice(all, first.nextLimit);
  assert.equal(second.loaded, 40);
  assert.equal(second.hasMore, true);
  const last = helpers.archiveSlice(all, second.nextLimit);
  assert.equal(last.loaded, 45);
  assert.equal(last.hasMore, false);
  assert.equal(helpers.archiveSlice(all, 5, 10).nextLimit, 15);
});

try {
  fs.rmSync(TEST_ROOT, { recursive: true, force: true });
} catch { /* Windows may briefly hold a file from a watcher */ }

/* ---------------------------------------------------------------- summary */
const failed = results.filter((ok) => !ok).length;
process.stdout.write(`\n${results.length - failed}/${results.length} passed\n`);
// Notes watchers/timers are unref'd where possible, but Windows can keep a
// directory handle alive briefly; make the test runner exit deterministically.
process.exit(failed > 0 ? 1 : 0);
