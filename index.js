/**
 * @local/dsh-context-trimmer — Host half.
 *
 * Rewrites the session's *surface* (what the model reads next) without touching
 * the append-only log, using DeepSeek Harness's own compaction contract:
 *
 *   compaction/start → compaction/summary → `compact-checkpoint` user/message → compaction/end
 *
 * That transaction is the only sanctioned shape for "replace a span of the
 * surface with one node". Because we speak it verbatim:
 *
 *   - the four events ship as ONE atomic `session.append([...])` batch, so a
 *     rejected member writes nothing at all — no half-open bracket, nothing to
 *     repair afterwards;
 *   - the token meter prices `shadowedTokenCount`, the chat renders the
 *     checkpoint as a compaction node, and other compaction-aware plugins
 *     recognize (or at least do not choke on) the result;
 *   - a concurrent real compaction is mutually exclusive with ours through the
 *     same open-bracket rule.
 *
 * Note the asymmetry of the harness's own validation (0.2.x): the append path
 * only checks that a replacement's endpoints exist and that `sourceEventSeqs`
 * cites every shadowed node; the compaction bracket itself — no nesting, owner
 * turn, one summary, checkpoint inside its own transaction — is enforced when a
 * session is RESTORED. A malformed transaction can therefore look fine live and
 * refuse to open later, which is exactly why `writeCheckpoint` never writes a
 * partial one.
 *
 * Everything below reasons in TWO coordinate systems, and keeping them apart is
 * the whole point of this file:
 *
 *   - the LOG is `seq`-ordered and append-only;
 *   - the SURFACE is position-ordered, and a replacement event carries a TAIL
 *     seq yet sits in the MIDDLE of `session.surface.nodes`.
 *
 * So surface ranges are computed as indices into `session.surface.nodes`, and
 * only turned back into seqs at the two edges. `shadowedSeqs` is exactly the
 * shadowed slice of that array.
 *
 * Actions:
 *   list            — human-readable report of the current surface.
 *   list_json       — the same data as JSON (the sidebar panel's source).
 *   trim_tools      — collapse a turn's assistant/tool span into one answer.
 *   delete_turn     — replace a whole turn with a removal checkpoint.
 *   compress_turns  — replace a range of turns with one summary checkpoint.
 *   strip_injected  — drop a turn's injected context, keeping the question.
 *   set_tool        — set ONE model capability's authority for this session:
 *                     { tool: 'trim' | 'delete' | 'compress', mode: off | ask | direct }.
 *                     Absent `tool` means `trim` (the older shape).
 *
 * The model gets three separately switched tools, `trim_context`,
 * `delete_turn` and `compress_turns`. A switch at `off` removes that tool's
 * definition from the step's schema entirely, so it costs no tokens and cannot
 * be called. In `ask`
 * (the default once enabled) an action is a PROPOSAL: it is shown to the user
 * as a question card and only written on confirmation; typed feedback is handed
 * back to the model to re-plan, and a skipped card is a cancel. `direct` skips
 * the card and is opt-in. Either way the model may only act on turns older than
 * the retention window, and never on the turn it is running inside.
 *
 * `strip_injected` stays UI-only: clearing a durable carrier removes guidance
 * for the rest of the session, which is a decision about the user's setup rather
 * than about context size. The switches are commands, so the model cannot grant
 * itself authority — command invocations are not model-reachable.
 *
 * The isolated `notes/` feature adds a fourth switched tool, `write_note`, and
 * a separate `set_notes` action for per-session injection selection. Notes
 * storage, runtime context, and browser API live in `notes/host.js`; this file
 * only wires commands, tool masks and the shared confirmation-card helper.
 */
import { createNotesFeature, NOTE_TOOL } from './notes/host.js';

export const name = 'dsh-context-trimmer-host';
export const inject = ['commands', 'sessions'];

/**
 * Bumped on every behavioural change. The panel displays this, so "is the Host
 * running the code I just wrote?" stops being a guess — replacing an installed
 * package needs a process restart, and an unchanged number proves it.
 */
const HOST_BUILD = 'b32-summary-030';

/** `source.kind` of the replacement node inside a compaction transaction. */
const COMPACT_KIND = 'compact-checkpoint';
/** Our identity tag inside `compaction/summary.trimmer.mode`. */
const TRIM_MODE = 'trim';
const REMOVE_MODE = 'remove';
const STRIP_MODE = 'strip';
const COMPRESS_MODE = 'compress';

/** The generated range prefix plus a summary replaces a span of turns. */
const MAX_SUMMARY_CHARS = 4000;

/**
 * Markers written by the pre-checkpoint build. They are still recognized so a
 * session trimmed by an older install keeps reporting its state correctly; the
 * plugin never writes them again.
 */
const LEGACY_TRIM_KIND = 'context-trimmer-summary';
const LEGACY_DELETE_KIND = 'context-trimmer-removed';
const LEGACY_INJECT_KIND = 'context-trimmer-stripped';

/** Text the model reads where a trimmed turn had no answer worth keeping. */
const TRIM_PLACEHOLDER = '（该轮的工具调用过程已由用户手动修剪，内容已从上下文中移除）';
/** Text that replaces the tool chatter when the real final answer is kept. */
const TRIM_NOTE = '（本轮的工具调用过程已由用户手动修剪，原始回答保留在下一则消息中）';

/**
 * The same two notes for a trim the MODEL performed.
 *
 * The checkpoint is durable and the panel renders it as a tombstone, so the
 * actor has to be spelled out: attributing a model-initiated edit to the user
 * would put a false statement in the session log.
 */
const TRIM_PLACEHOLDER_BY_MODEL = '（该轮的工具调用过程已由模型折叠，内容已从上下文中移除）';
const TRIM_NOTE_BY_MODEL = '（本轮的工具调用过程已由模型折叠，原始回答保留在下一则消息中）';

/** Who asked for a transaction: the user through the panel, or the model. */
const BY_USER = 'user';
const BY_MODEL = 'model';

/** The model-facing tools this plugin registers. */
const MODEL_TOOL = 'trim_context';
const DELETE_TOOL = 'delete_turn';
const COMPRESS_TOOL = 'compress_turns';

/**
 * The three model-facing capabilities.
 *
 * They are separate TOOLS, not actions of one tool, because each switch must
 * hide only its own capability: a per-agent deny mask names exact tools, so a
 * shared tool would force "hide trim" to hide delete as well — and a
 * visible-but-refused action is a token cost plus a trap.
 *
 * One table keeps the five places that must agree (list, plan, cost, card,
 * write) from drifting apart.
 */
const CAPABILITY = {
  trim: {
    tool: MODEL_TOOL,
    action: 'trim',
    /** Chinese verb used in every message and in the switch label. */
    noun: '修剪',
    listKey: 'trimmable',
    can: 'canTrim',
    plan: (session, plan, group, trims) => planTrim(session, plan, group, trims, BY_MODEL),
  },
  delete: {
    tool: DELETE_TOOL,
    action: 'delete',
    noun: '删除',
    listKey: 'deletable',
    can: 'canDelete',
    plan: (session, plan, group, trims) => planDelete(session, plan, group, trims),
  },
  compress: {
    tool: COMPRESS_TOOL,
    action: 'compress',
    noun: '压缩',
    listKey: 'compressible',
    // A compress endpoint must be a live turn the delete planner would accept;
    // the range planner adds the cross-turn rules and the summary constraints.
    can: 'canDelete',
  },
};

/**
 * What a switch means, in order of increasing model autonomy.
 *
 *   off    — the tool is absent from the step's schema. Nothing to call.
 *   ask    — the model may PROPOSE; the user confirms in a question card. This
 *            is the default once a switch is on: the model has a real incentive
 *            to free its own context, so the irreversible step needs a human.
 *   direct — the model writes without asking. Opt-in, never a default.
 *
 * Two independent switches (trim / delete) share this vocabulary.
 */
const MODE_OFF = 'off';
const MODE_ASK = 'ask';
const MODE_DIRECT = 'direct';

/** Turns at the tail the MODEL may never touch, so its working set survives. */
const MODEL_RECENT_PROTECTED = 2;

/** How long a confirmation card stays open before the tool gives up. */
const CONFIRM_TIMEOUT_MS = 10 * 60 * 1000;

/**
 * Injected `user/message` kinds this plugin may clear.
 *
 * Deliberately an allow-list. A `user/message` is not "a question" merely
 * because its `source.kind` is not `'user'`: the same slot carries
 * `compact-checkpoint` (a compaction summary), `user-question-reply` (the user's
 * own answer), `goal`, `team-message`, `agent-message` and `agent-instructions`.
 * Replacing any of those would delete content the user never asked to lose.
 *
 * The split below is the important part: the host only re-injects a DURABLE
 * carrier when its content or the underlying state CHANGES, so clearing one can
 * remove that guidance for the rest of the session. Only `time-context` is
 * re-emitted every turn.
 */
const EPHEMERAL_INJECTED = new Set(['time-context']);
const DURABLE_INJECTED = new Set([
  'runtime-context',
  'skill-catalog',
  'skill-invocation',
  'model-selection',
  'working-directory',
  'user-approval',
  'tmux-context',
]);

function isInjectedKind(kind) {
  return EPHEMERAL_INJECTED.has(kind) || DURABLE_INJECTED.has(kind);
}

function surfaceNodes(session) {
  const surface = session && session.surface;
  const nodes = surface && surface.nodes;
  return Array.isArray(nodes) ? nodes.slice() : [];
}

/**
 * The complete event log, inherited prefix included.
 *
 * `ownEvents()` deliberately skips a fork's copied prefix, but that prefix IS
 * conversation the model still reads. A tally taken from `ownEvents()` reports
 * zero tool calls for every question a fork inherited.
 */
function logEvents(session) {
  if (!session) return [];
  if (typeof session.snapshotEvents === 'function') {
    try {
      return session.snapshotEvents();
    } catch {
      /* fall through to the child-owned view */
    }
  }
  if (typeof session.ownEvents === 'function') return session.ownEvents();
  return [];
}

/**
 * The surface as positions plus a seq → position map.
 *
 * `nodes` is the single source of ordering for every range computed below.
 */
function surfaceIndex(session) {
  const nodes = surfaceNodes(session);
  const pos = new Map();
  for (let i = 0; i < nodes.length; i += 1) {
    if (!pos.has(nodes[i])) pos.set(nodes[i], i);
  }
  return { nodes, pos };
}

/**
 * Our own trimmer metadata, keyed by `compactionId`.
 *
 * ONLY the structured `summary.trimmer` field confers ownership. A checkpoint's
 * summary text is model-generated (a later auto-compaction may re-summarize one
 * of our summaries, and prompt injection can shape that text), so text must
 * never decide whether a checkpoint may be folded, deleted or repaired — a
 * spoofed tag would turn this guard into a way to delete someone else's
 * compaction summary.
 *
 * If a future validator drops the extra field, the conservative outcome is that
 * our own checkpoints read as foreign: those rows stay untrimmable instead of
 * the guard silently relaxing.
 */
function trimmerIndex(log) {
  const byId = new Map();
  for (const ev of log) {
    if (ev.type !== 'compaction/summary') continue;
    const data = ev.data || {};
    if (typeof data.compactionId !== 'string') continue;
    if (data.trimmer !== undefined && typeof data.trimmer === 'object') {
      byId.set(data.compactionId, data.trimmer);
    }
  }
  return byId;
}

/** Our metadata for one checkpoint node, when this plugin wrote it. */
function checkpointMeta(ev, trims) {
  if (!ev || ev.type !== 'user/message') return undefined;
  const src = (ev.data || {}).source;
  if (!src || src.kind !== COMPACT_KIND || typeof src.compactionId !== 'string') return undefined;
  const meta = trims && trims.get(src.compactionId);
  return meta && typeof meta === 'object' ? meta : undefined;
}

/** A replacement written by the pre-checkpoint build. */
function isLegacyReplacement(ev) {
  if (!ev || ev.type !== 'user/message') return false;
  const src = (ev.data || {}).source;
  return Boolean(src) && (
    src.kind === LEGACY_TRIM_KIND ||
    src.kind === LEGACY_DELETE_KIND ||
    src.kind === LEGACY_INJECT_KIND
  );
}

/** The node that stands where a removed turn used to be. */
function isRemovedMarker(ev, trims) {
  if (!ev || ev.type !== 'user/message') return false;
  const src = (ev.data || {}).source;
  if (src && src.kind === LEGACY_DELETE_KIND) return true;
  const meta = checkpointMeta(ev, trims);
  return Boolean(meta) && meta.mode === REMOVE_MODE;
}

/** A range-summary checkpoint written by this plugin. */
function isCompressMarker(ev, trims) {
  if (!ev || ev.type !== 'user/message') return false;
  const src = (ev.data || {}).source;
  if (!src || src.kind !== COMPACT_KIND) return false;
  const meta = checkpointMeta(ev, trims);
  return Boolean(meta) && meta.mode === COMPRESS_MODE;
}

/**
 * A compaction checkpoint this plugin did not write.
 *
 * It ends whatever turn preceded it and is never part of the next one: it stands
 * for a compacted region, not for a question.
 */
function isForeignCheckpoint(ev, trims) {
  if (!ev || ev.type !== 'user/message') return false;
  const src = (ev.data || {}).source;
  if (!src || src.kind !== COMPACT_KIND) return false;
  return checkpointMeta(ev, trims) === undefined;
}

/** A message the human actually typed. */
function isRealUser(ev) {
  if (!ev || ev.type !== 'user/message') return false;
  const src = (ev.data || {}).source;
  if (!src) return true;
  // Every replacement kind (legacy or checkpoint) is not a question: it stands
  // in for content a turn already had, so a turn is never re-opened by it.
  if (
    src.kind === LEGACY_TRIM_KIND ||
    src.kind === LEGACY_DELETE_KIND ||
    src.kind === LEGACY_INJECT_KIND ||
    src.kind === COMPACT_KIND
  ) {
    return false;
  }
  return src.kind === 'user';
}

/** Context the harness injected, also stored as a user message. */
function isInjected(ev) {
  if (!ev || ev.type !== 'user/message') return false;
  const src = (ev.data || {}).source;
  if (!src || !isInjectedKind(src.kind)) return false;
  return true;
}

function textOf(content) {
  if (content == null) return '';
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((b) => (b && typeof b.text === 'string' ? b.text : ''))
      .filter(Boolean)
      .join(' ');
  }
  if (content && typeof content === 'object' && typeof content.text === 'string') {
    return content.text;
  }
  return '';
}

/**
 * The visible answer blocks of one assistant message, ready to reuse.
 *
 * Only `text` blocks survive. The replacement is a `user/message`, and every
 * adapter drops `reasoning` from user content — keeping it here would produce an
 * empty message that the provider then skips, silently losing the answer.
 */
function answerBlocks(content) {
  if (!Array.isArray(content)) return [];
  return content
    .filter((b) => b && b.type === 'text' && typeof b.text === 'string' && b.text.trim() !== '')
    .map((b) => ({ type: 'text', text: b.text }));
}

function hasToolCallBlocks(content) {
  return Array.isArray(content) && content.some((b) => b && b.type === 'tool-call');
}

function previewOf(content, limit) {
  const max = typeof limit === 'number' ? limit : 120;
  const text = textOf(content).replace(/\s+/g, ' ').trim();
  return text.length > max ? text.slice(0, max) + '…' : text;
}

/**
 * The visible answer text of one assistant message.
 *
 * An assistant message interleaves `reasoning` and `text` blocks, and `textOf`
 * joins every block's `text` — so it returns the model's private reasoning
 * first. A preview must show the answer instead, and a message with no text
 * blocks has no answer to preview.
 */
function answerPreview(content, limit) {
  const max = typeof limit === 'number' ? limit : 120;
  if (!Array.isArray(content)) return '';
  const text = content
    .filter((b) => b && b.type === 'text' && typeof b.text === 'string')
    .map((b) => b.text)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
  return text.length > max ? text.slice(0, max) + '…' : text;
}

/**
 * The compaction transaction currently open in this log, or null.
 *
 * `compaction/start` has no owner once `session/end-seed` marks an inherited
 * cut, mirroring the restore path's stale-orphan rule.
 */
function openCompaction(log) {
  let open = null;
  for (const ev of log) {
    if (ev.type === 'compaction/start') {
      const data = ev.data || {};
      open = {
        compactionId: typeof data.compactionId === 'string' ? data.compactionId : 'unknown',
        sourceCommandId: data.sourceCommandId,
        turn: data.turn === undefined ? null : data.turn,
        startSeq: ev.seq,
      };
    } else if (ev.type === 'compaction/end' || ev.type === 'session/end-seed') {
      open = null;
    }
  }
  return open;
}

/**
 * The number of the turn that is still open, or null when none is.
 *
 * A standalone (`turn: null`) compaction bracket may only be written between
 * turns; inside a turn the bracket must name that turn. So this value is both
 * the "is the session busy" answer and the transaction's `turn` field.
 */
function openTurnNumber(log) {
  let open = null;
  for (const ev of log) {
    if (ev.type === 'turn/start') {
      open = typeof (ev.data || {}).turn === 'number' ? ev.data.turn : null;
    } else if (ev.type === 'turn/end') {
      open = null;
    }
  }
  return open;
}

/**
 * Group surface nodes into turns.
 *
 * Boundaries are real user messages and this plugin's removal checkpoints. The
 * checkpoint is spliced where the question it replaced used to stand, so keeping
 * it as a row of its own preserves every later label.
 */
function groupTurns(session, nodes, log, trims) {
  const groups = [];
  let current = null;
  let pending = [];

  /** Start a row and adopt any injected context that preceded its boundary. */
  function open(userSeq, removed) {
    const group = {
      assistantTurn: null,
      userSeq,
      removed,
      compressed: false,
      meta: null,
      seqs: [],
      events: [],
      injected: [],
    };
    for (const p of pending) {
      group.seqs.push(p.seq);
      group.events.push(p);
      if (isInjected(p)) group.injected.push(p);
    }
    pending = [];
    return group;
  }

  for (const seq of nodes) {
    const ev = session.eventAt(seq);
    if (!ev) continue;
    const type = ev.type;
    if (type !== 'user/message' && type !== 'assistant/message' && type !== 'tool/result') {
      continue;
    }

    if (isRemovedMarker(ev, trims)) {
      const group = open(null, true);
      group.meta = checkpointMeta(ev, trims);
      group.seqs.push(seq);
      group.events.push(ev);
      groups.push(group);
      current = null;
      continue;
    }

    // A range-summary checkpoint is a row of its own too: it stands for every
    // turn it replaced, and its metadata carries both ends of that range.
    if (isCompressMarker(ev, trims)) {
      const group = open(null, false);
      group.compressed = true;
      group.meta = checkpointMeta(ev, trims);
      group.seqs.push(seq);
      group.events.push(ev);
      groups.push(group);
      current = null;
      continue;
    }

    if (isRealUser(ev)) {
      const group = open(seq, false);
      group.seqs.push(seq);
      group.events.push(ev);
      groups.push(group);
      current = group;
      continue;
    }

    // A checkpoint this plugin did not write belongs to the compaction region it
    // replaced, never to the next question. It also ends the current turn: the
    // retained tail after it is history the harness chose to keep, not part of
    // the previous question. Letting either one be adopted would put the next
    // row's start on a node the turn does not own, which makes delete refuse
    // (foreign checkpoint) or trim misdiagnose.
    if (isForeignCheckpoint(ev, trims)) {
      current = null;
      pending = [];
      continue;
    }

    // Before the first question, only harness-injected context belongs to the
    // upcoming turn. Assistant/tool nodes there are a compacted region's
    // retained tail, not this turn's work.
    if (current === null) {
      if (isInjected(ev)) pending.push(ev);
      continue;
    }

    current.seqs.push(seq);
    current.events.push(ev);
    if (isInjected(ev)) {
      current.injected.push(ev);
    } else if (type === 'assistant/message' && current.assistantTurn === null) {
      const evTurn = (ev.data || {}).turn;
      if (typeof evTurn === 'number') current.assistantTurn = evTurn;
    }
  }

  const turn = openTurnNumber(log);
  const lastLabel = groups.length;

  // Labels are assigned in surface order, but a compressed row consumes the
  // whole recorded range. That is what keeps every later label stable, even
  // though several old rows now live inside one node.
  let nextLabel = 1;
  return groups.map((g, index) => {
    const running = !g.removed
      && !g.compressed
      && turn !== null
      && index + 1 === lastLabel
      && (g.assistantTurn === null || g.assistantTurn === turn);
    const meta = g.meta || {};
    let label;
    let labelEnd;
    if (g.compressed) {
      const from = Number.isSafeInteger(meta.label) && meta.label > 0 ? meta.label : nextLabel;
      const to = Number.isSafeInteger(meta.labelEnd) && meta.labelEnd >= from ? meta.labelEnd : from;
      label = from;
      labelEnd = to;
      nextLabel = to + 1;
    } else if (g.removed) {
      label = Number.isSafeInteger(meta.label) && meta.label > 0 ? meta.label : nextLabel;
      labelEnd = label;
      nextLabel = label + 1;
    } else {
      label = nextLabel;
      labelEnd = label;
      nextLabel += 1;
    }
    return {
      label,
      labelEnd,
      removed: g.removed,
      compressed: g.compressed,
      running,
      meta,
      assistantTurn: g.assistantTurn,
      userSeq: g.userSeq,
      startSeq: g.seqs[0],
      endSeq: g.seqs[g.seqs.length - 1],
      seqs: g.seqs,
      events: g.events,
      injected: g.injected,
    };
  });
}

/**
 * The log range every question owns: `[this user message, the next one)`.
 *
 * The log is seq-ordered, so numeric bounds are correct HERE and only here. The
 * `turn` number cannot identify a question: it is the agent-loop turn, and a
 * message typed while a turn is still running joins THAT turn, so several
 * questions can share `turn: 1`. Built once per answer so a row costs O(1) here
 * instead of a full log scan.
 */
function buildUserRanges(log) {
  const users = [];
  for (const ev of log) {
    if (ev.type !== 'user/message' || typeof ev.seq !== 'number') continue;
    if (isRealUser(ev)) users.push(ev.seq);
  }
  const ranges = new Map();
  for (let i = 0; i < users.length; i += 1) {
    ranges.set(users[i], {
      from: users[i],
      to: i + 1 < users.length ? users[i + 1] : Number.POSITIVE_INFINITY,
    });
  }
  return ranges;
}

function describeTurn(group, session, log, trims, plan, blocked, ranges) {
  if (group.removed) {
    return {
      turn: group.label,
      label: group.label,
      labelEnd: group.label,
      removed: true,
      compressed: false,
      running: false,
      trimmed: false,
      startSeq: group.startSeq,
      endSeq: group.endSeq,
      nodeCount: group.seqs.length,
      userSeq: null,
      endUserSeq: null,
      toolCalls: 0,
      logToolCalls: 0,
      removedChars: 0,
      injectedCount: 0,
      injectedKinds: [],
      injectedChars: 0,
      injectedEphemeral: 0,
      injectedDurable: 0,
      injectedStripped: false,
      canTrim: false,
      canDelete: false,
      canStrip: false,
      canStripDurable: false,
      blockedReason: '',
      user: '',
      assistant: '',
    };
  }

  if (group.compressed) {
    const meta = group.meta || {};
    const checkpoint = group.events.find((ev) => isCompressMarker(ev, trims));
    const summaryPreview = checkpoint ? previewOf((checkpoint.data || {}).content, 160) : '';
    return {
      turn: group.label,
      label: group.label,
      labelEnd: group.labelEnd,
      checkpointSeq: checkpoint ? checkpoint.seq : group.startSeq,
      removed: false,
      compressed: true,
      running: false,
      trimmed: false,
      startSeq: group.startSeq,
      endSeq: group.endSeq,
      nodeCount: group.seqs.length,
      userSeq: Number.isSafeInteger(meta.userSeq) ? meta.userSeq : null,
      endUserSeq: Number.isSafeInteger(meta.endUserSeq) ? meta.endUserSeq : null,
      toolCalls: 0,
      logToolCalls: 0,
      removedChars: 0,
      injectedCount: 0,
      injectedKinds: [],
      injectedChars: 0,
      injectedEphemeral: 0,
      injectedDurable: 0,
      injectedStripped: false,
      canTrim: false,
      canDelete: false,
      canStrip: false,
      canStripDurable: false,
      blockedReason: '',
      trimReason: '已压缩的摘要不能再修剪。',
      deleteReason: '已压缩的摘要不能再删除。',
      stripReason: '已压缩的摘要没有可清除的注入。',
      user: '',
      assistant: summaryPreview,
    };
  }

  let userText = '';
  let assistantText = '';
  let surfaceToolCalls = 0;
  let injectedChars = 0;
  let injectedStripped = false;
  // A replacement this plugin wrote during a previous trim of this turn.
  let trimMarked = false;
  const kinds = [];
  let injectedEphemeral = 0;
  let injectedDurable = 0;

  for (const ev of group.events) {
    const data = ev.data || {};

    const meta = checkpointMeta(ev, trims);
    if (meta) {
      if (meta.mode === TRIM_MODE) {
        trimMarked = true;
        const t = previewOf(data.content, 160);
        if (t) assistantText = t;
      } else if (meta.mode === STRIP_MODE) {
        injectedStripped = true;
      }
      continue;
    }

    if (isLegacyReplacement(ev)) {
      const src = data.source || {};
      if (src.kind === LEGACY_TRIM_KIND) {
        trimMarked = true;
        const t = previewOf(data.content, 160);
        if (t) assistantText = t;
      } else if (src.kind === LEGACY_INJECT_KIND) {
        injectedStripped = true;
      }
      continue;
    }

    if (isRealUser(ev)) {
      const t = previewOf(data.content, 160);
      if (t) userText = t;
    } else if (isInjected(ev)) {
      const kind = (data.source && data.source.kind) || 'injected';
      injectedChars += textOf(data.content).length;
      if (kinds.indexOf(kind) === -1) kinds.push(kind);
      if (EPHEMERAL_INJECTED.has(kind)) injectedEphemeral += 1;
      else injectedDurable += 1;
    } else if (ev.type === 'assistant/message') {
      const content = data.message && data.message.content;
      if (hasToolCallBlocks(content)) {
        surfaceToolCalls += content.filter((b) => b && b.type === 'tool-call').length;
      }
      const t = answerPreview(content, 160);
      if (t) assistantText = t;
    }
  }

  // What the LOG still holds for this question, shadowed entries included: the
  // gap against the surface is exactly what a previous trim removed.
  let logToolCalls = 0;
  let logChars = 0;
  const range = ranges && ranges.get(group.userSeq);
  if (range) {
    for (const ev of log) {
      if (typeof ev.seq !== 'number' || ev.seq < range.from || ev.seq >= range.to) continue;
      const data = ev.data || {};
      if (ev.type === 'tool/call') {
        logToolCalls += 1;
        logChars += typeof data.arguments === 'string' ? data.arguments.length : 0;
      } else if (ev.type === 'tool/result') {
        logChars += textOf(data.message && data.message.content).length;
      }
    }
  } else {
    // No boundable question (a surface without its user message): fall back to
    // the span this group currently occupies on the surface.
    for (const ev of group.events) {
      if (ev.type === 'tool/call') {
        logToolCalls += 1;
        logChars += typeof (ev.data || {}).arguments === 'string' ? ev.data.arguments.length : 0;
      }
    }
  }
  const trimmed = trimMarked || logToolCalls > surfaceToolCalls;

  return {
    turn: group.label,
    label: group.label,
    labelEnd: group.label,
    removed: false,
    compressed: false,
    running: group.running,
    startSeq: group.startSeq,
    endSeq: group.endSeq,
    nodeCount: group.seqs.length,
    userSeq: group.userSeq,
    endUserSeq: null,
    toolCalls: surfaceToolCalls,
    logToolCalls,
    // Characters the collapsed tool chatter still occupies in the log.
    removedChars: trimmed ? logChars : 0,
    trimmed,
    injectedCount: group.injected.length,
    injectedKinds: kinds,
    injectedChars,
    injectedEphemeral,
    injectedDurable,
    injectedStripped,
    // Actionability comes from the SAME planners the command handler runs, so a
    // rendered button is never a promise the Host cannot keep.
    ...rowActionsOf(session, plan, group, trims, blocked),
    user: userText,
    assistant: assistantText,
  };
}

/** The action flags one row advertises, derived from the shared planners. */
function rowActionsOf(session, plan, group, trims, blocked) {
  if (blocked) {
    return {
      canTrim: false,
      canDelete: false,
      canStrip: false,
      canStripDurable: false,
      trimReason: blocked,
      deleteReason: blocked,
      stripReason: blocked,
    };
  }
  const trimPlan = planTrim(session, plan, group, trims);
  const deletePlan = planDelete(session, plan, group, trims);
  const stripPlan = planStrip(session, plan, group, trims, false);
  const stripDurablePlan = planStrip(session, plan, group, trims, true);
  return {
    canTrim: !trimPlan.error,
    canDelete: !deletePlan.error,
    canStrip: !stripPlan.error,
    canStripDurable: !stripDurablePlan.error,
    trimReason: trimPlan.error || '',
    deleteReason: deletePlan.error || '',
    stripReason: stripPlan.error || '',
  };
}

/** Tool-call ids an assistant event declares, in order. */
function declaredCallIds(ev) {
  const content = ev && ev.data && ev.data.message && ev.data.message.content;
  if (!Array.isArray(content)) return [];
  return content.filter((b) => b && b.type === 'tool-call' && b.id).map((b) => b.id);
}

/** The tool-call id a tool/result answers, or null. */
function answeredCallId(ev) {
  const msg = ev && ev.data && ev.data.message;
  const id = msg && msg.toolCallId;
  return typeof id === 'string' && id !== '' ? id : null;
}

/**
 * Precomputed per-surface data so every row's plan is O(its own span), not
 * O(whole log). Built once per command / one `list_json` answer.
 */
function surfacePlan(session) {
  const index = surfaceIndex(session);
  const { nodes } = index;
  const callAt = new Map(); // callId -> position of the declaring assistant/message
  const resultAt = new Map(); // callId -> position of the answering tool/result
  for (let i = 0; i < nodes.length; i += 1) {
    const ev = session.eventAt(nodes[i]);
    if (!ev) continue;
    if (ev.type === 'assistant/message') {
      for (const id of declaredCallIds(ev)) callAt.set(id, i);
    } else if (ev.type === 'tool/result') {
      const id = answeredCallId(ev);
      if (id !== null) resultAt.set(id, i);
    }
  }
  // nextQuestion[i] = position of the first real user message at or after i.
  const nextQuestion = new Array(nodes.length + 1).fill(nodes.length);
  for (let i = nodes.length - 1; i >= 0; i -= 1) {
    nextQuestion[i] = isRealUser(session.eventAt(nodes[i])) ? i : nextQuestion[i + 1];
  }
  return { index, callAt, resultAt, nextQuestion };
}

/**
 * Grow a surface span until it never splits a tool call from its result.
 *
 * The expansion is bidirectional and re-checked until stable, scanning only the
 * span (the shared maps make each pass O(span)). Everything here is a POSITION in
 * `plan.index.nodes`: a replacement event's seq says nothing about where it sits.
 *
 * @param floorSeq - first node this span may occupy (the turn's own first node).
 * @returns the closed span as `{ start, end }` indices, or null when closing it
 *          would swallow a neighbouring question.
 */
function closeOverToolPairs(session, plan, startSeq, endSeq, userSeq, floorSeq) {
  const { index, callAt, resultAt, nextQuestion } = plan;
  const { nodes, pos } = index;
  let start = pos.get(startSeq);
  let end = pos.get(endSeq);
  if (start === undefined || end === undefined || start > end) return null;

  const floor = pos.get(floorSeq);
  if (floor === undefined) return null;

  // The next real question bounds the span: crossing it would fold two
  // questions into one replacement and erase a message the user typed.
  const userIdx = typeof userSeq === 'number' ? pos.get(userSeq) : undefined;
  const limit = userIdx === undefined ? nodes.length : nextQuestion[userIdx + 1];

  for (let guard = 0; guard <= nodes.length; guard += 1) {
    let changed = false;
    for (let i = start; i <= end; i += 1) {
      const ev = session.eventAt(nodes[i]);
      if (!ev) continue;
      if (ev.type === 'assistant/message') {
        for (const id of declaredCallIds(ev)) {
          const resultIdx = resultAt.get(id);
          if (resultIdx === undefined) continue;
          if (resultIdx > end) {
            end = resultIdx;
            changed = true;
          }
          if (resultIdx < start) {
            start = resultIdx;
            changed = true;
          }
        }
      } else if (ev.type === 'tool/result') {
        const id = answeredCallId(ev);
        if (id === null) continue;
        const callIdx = callAt.get(id);
        if (callIdx === undefined) continue;
        if (callIdx < start) {
          start = callIdx;
          changed = true;
        }
        if (callIdx > end) {
          end = callIdx;
          changed = true;
        }
      }
    }
    if (!changed) break;
  }

  if (end >= limit) return null;
  if (start < floor) return null;
  return { start, end };
}

/** Pick the span that represents this turn's tool chatter. */
function toolSpanOf(group) {
  let startSeq = null;
  for (const ev of group.events) {
    if (
      ev.type === 'assistant/message' &&
      hasToolCallBlocks(ev.data && ev.data.message && ev.data.message.content)
    ) {
      startSeq = ev.seq;
      break;
    }
  }
  if (startSeq === null) return null;
  return { startSeq, endSeq: group.endSeq };
}

function ok(text) {
  return { kind: 'success', text };
}

function fail(text) {
  return { kind: 'error', text };
}

function findTurn(session, nodes, payload, log, trims) {
  const groups = groupTurns(session, nodes, log, trims)
    .filter((g) => !g.removed && !g.compressed);
  if (groups.length === 0) return null;

  // The caller's identifier must match exactly. Falling through to a weaker one
  // would silently address a different turn after a compaction moved labels.
  const raw = payload && payload.label !== undefined ? payload.label : payload && payload.turn;
  const wanted = Number(raw);
  if (Number.isFinite(wanted)) {
    const byLabel = groups.find((g) => g.label === wanted);
    if (byLabel) return byLabel;
  }
  const userSeq = Number(payload && payload.userSeq);
  if (Number.isFinite(userSeq)) {
    return groups.find((g) => g.userSeq === userSeq) ?? null;
  }
  const startSeq = Number(payload && payload.startSeq);
  if (Number.isFinite(startSeq)) {
    return groups.find((g) => g.startSeq === startSeq || g.seqs.indexOf(startSeq) !== -1) ?? null;
  }
  return null;
}

/**
 * Whether a turn still has a tool call whose result never arrived.
 *
 * Trimming such a turn would leave an `assistant` message that declares
 * `tool_calls` with no matching `tool` message, which strict provider APIs
 * reject with 400.
 */
function hasUnsettledToolCall(group) {
  const calls = new Map();
  const results = new Set();
  for (const ev of group.events) {
    const data = ev.data || {};
    if (ev.type === 'assistant/message') {
      const content = data.message && data.message.content;
      if (Array.isArray(content)) {
        for (const b of content) {
          if (b && b.type === 'tool-call' && b.id) calls.set(b.id, b.name || 'tool');
        }
      }
    } else if (ev.type === 'tool/result') {
      const id = data.message && data.message.toolCallId;
      if (id) results.add(id);
    }
  }
  for (const [id, name] of calls) {
    if (!results.has(id)) return { id, name };
  }
  return null;
}

/** Rough token count for a shadowed span, preferring the harness meter. */
function shadowedTokens(ctx, session, seqs, suppliedLog) {
  const log = Array.isArray(suppliedLog) ? suppliedLog : logEvents(session);
  const meter = ctx && typeof ctx.get === 'function' ? ctx.get('tokenMeter') : undefined;
  if (meter && typeof meter.measure === 'function') {
    try {
      const measurement = meter.measure(session);
      if (measurement && Array.isArray(measurement.nodes)) {
        const wanted = new Set(seqs);
        let total = 0;
        for (const node of measurement.nodes) {
          if (!wanted.has(node.seq)) continue;
          const tokens = Number(node.heuristicTokens);
          if (Number.isFinite(tokens) && tokens > 0) total += Math.floor(tokens);
        }
        if (total > 0) return total;
      }
    } catch {
      /* fall through to the character estimate */
    }
  }
  let chars = 0;
  const bySeq = new Map();
  for (const ev of log) {
    if (typeof ev.seq === 'number') bySeq.set(ev.seq, ev);
  }
  for (const seq of seqs) {
    const ev = bySeq.get(seq);
    if (!ev) continue;
    chars += JSON.stringify(ev.data || {}).length;
  }
  return Math.max(0, Math.ceil(chars / 4));
}

/** Provider/model of the session's current request header, when known. */
function headerRoute(session, log) {
  try {
    if (typeof session.requestHeader === 'function') {
      const header = session.requestHeader();
      const config = header && header.config;
      if (config && typeof config.provider === 'string' && typeof config.model === 'string') {
        return { provider: config.provider, model: config.model };
      }
    }
  } catch {
    /* fall through to the logged header */
  }
  // Older/synthetic sessions may not expose the accessor; the last logged
  // request header still names the route.
  if (Array.isArray(log)) {
    for (let i = log.length - 1; i >= 0; i -= 1) {
      if (log[i].type !== 'request/header') continue;
      const header = (log[i].data || {}).header || {};
      const config = header.config || header;
      if (typeof config.provider === 'string' && typeof config.model === 'string') {
        return { provider: config.provider, model: config.model };
      }
      break;
    }
  }
  return {};
}

/**
 * Append one complete compaction transaction that replaces a surface span.
 *
 * Shape (and field names) are the harness's own — see
 * `@deepseek-ai/dsh-compaction-basic`'s `commitCompactionBody`:
 *
 *   compaction/start   { compactionId, sourceCommandId?, turn }
 *   compaction/summary { compactionId, summary, shadowedRange, shadowedSeqs,
 *                        shadowedTokenCount, provider, model, trimmer }
 *   user/message       source: { kind: 'compact-checkpoint', compactionId, … }
 *                      surfaceOp: replace(start, end)
 *   compaction/end     { compactionId, turn }
 *
 * The four events go in as ONE `session.append([...])` batch. That matters: the
 * batch is validated against an isolated surface fold and only then committed, so
 * a rejected member leaves the log and the surface untouched — there is no
 * half-written transaction and therefore no dangling `compaction/start` to
 * recover from. (Since 0.2.x the harness validates the compaction bracket only
 * when a session is restored, not on append, so a partially written transaction
 * would be accepted live and rejected on the next open.)
 */
function writeCheckpoint(ctx, session, opts) {
  // The restore path refuses a checkpoint that shadows the protected system
  // head (`compaction cannot shadow the protected system head`), so never open a
  // bracket over it. Checked before the batch so the refusal writes nothing.
  const surface = surfaceNodes(session);
  if (surface.length > 0 && surface[0] === opts.startSeq) {
    const head = session.eventAt(opts.startSeq);
    if (head && head.type === 'system/message') {
      throw new Error('the first surface node is the system prompt and cannot be shadowed');
    }
  }

  const compactionId = globalThis.crypto.randomUUID();
  const sourceCommandId = opts.sourceCommandId;
  const common = {
    compactionId,
    ...(sourceCommandId === undefined ? {} : { sourceCommandId }),
  };
  const route = headerRoute(session, opts.log);
  // The batch reserves consecutive seqs, so the checkpoint can cite the two
  // lifecycle events it ships with without guessing.
  const base = session.seq;
  const summary = {
    ...common,
    summary: [{ type: 'text', text: opts.summary }],
    shadowedRange: { start: opts.startSeq, end: opts.endSeq },
    shadowedSeqs: opts.shadowed,
    shadowedTokenCount: shadowedTokens(ctx, session, opts.shadowed, opts.log),
    // `provider`/`model` are required by the event type; a session that has not
    // sent a request yet gets an explicit placeholder rather than an omission.
    provider: route.provider === undefined ? 'unknown' : route.provider,
    model: route.model === undefined ? 'unknown' : route.model,
    trimmer: {
      mode: opts.mode,
      label: opts.label,
      ...(opts.labelEnd === undefined ? {} : { labelEnd: opts.labelEnd }),
      userSeq: opts.userSeq === undefined ? null : opts.userSeq,
      ...(opts.endUserSeq === undefined ? {} : { endUserSeq: opts.endUserSeq }),
      // Who asked for it. `repair` only proves THIS plugin wrote the bracket;
      // this field is the audit trail the panel and the log agree on.
      by: opts.by === BY_MODEL ? BY_MODEL : BY_USER,
    },
  };

  session.append([
    ['compaction/start', { ...common, turn: opts.turn }],
    ['compaction/summary', summary],
    [
      'user/message',
      {
        id: globalThis.crypto.randomUUID(),
        role: 'user',
        content: opts.content,
        source: { kind: COMPACT_KIND, ...common },
      },
      {
        surfaceOp: { op: 'replace', startSeq: opts.startSeq, endSeq: opts.endSeq },
        // The harness requires every shadowed surface node; the two lifecycle
        // seqs are cited for provenance, exactly like the stock compaction.
        sourceEventSeqs: [base, base + 1, ...opts.shadowed],
      },
    ],
    ['compaction/end', { ...common, turn: opts.turn }],
  ]);
}

/** Shared preconditions for every transaction. */
function transactionBlocker(log) {
  const open = openCompaction(log);
  if (open !== null) {
    return '另一个压缩事务尚未结束（compaction/start 没有对应的 end），现在写入会让日志进入非法状态。' +
      '若这是本插件上次失败留下的，执行 /trim_context {"action":"repair"} 收尾。';
  }
  return null;
}

/** Shared refusal for a turn the agent is still writing into. */
function refuseRunningText(group, verb) {
  return `第 ${group.label} 轮还在进行中（模型仍在生成），现在${verb}会让这一轮后续的内容` +
    '落在标记之后，等于没有修剪。请等该轮结束后再操作。';
}

/** Reject a span that would shadow a checkpoint this plugin did not write. */
function foreignCheckpointInside(session, index, span, trims) {
  for (let i = span.start; i <= span.end; i += 1) {
    const ev = session.eventAt(index.nodes[i]);
    if (!ev || ev.type !== 'user/message') continue;
    const src = (ev.data || {}).source;
    if (!src || src.kind !== COMPACT_KIND) continue;
    if (checkpointMeta(ev, trims)) continue;
    return true;
  }
  return false;
}

/* --------------------------------------------------------------- row plans */
// The panel and the command handler both ask the SAME functions whether an
// action is possible. That is what keeps a rendered button from being a promise
// the Host cannot keep.

/** Plan `trim_tools` for one row: the closed span and the checkpoint content. */
function planTrim(session, plan, group, trims, by = BY_USER) {
  if (group.running) return { error: refuseRunningText(group, '修剪') };

  const raw = toolSpanOf(group);
  if (!raw) return { error: `第 ${group.label} 轮没有可修剪的工具调用。` };

  const unsettled = hasUnsettledToolCall(group);
  if (unsettled) {
    return {
      error:
        `第 ${group.label} 轮还有工具调用未返回结果（${unsettled.name}），` +
        '现在修剪会让消息失去配对而无法发送。请等该轮结束（工具返回）后再修剪。',
    };
  }

  const span = closeOverToolPairs(
    session, plan, raw.startSeq, raw.endSeq, group.userSeq, group.startSeq,
  );
  if (!span) {
    return {
      error:
        `第 ${group.label} 轮的工具调用跨越到相邻提问之外，单独修剪会让消息失去配对。` +
        '请改用「删除本轮」，或等该轮结束再修剪。',
    };
  }

  const userIdx = plan.index.pos.get(group.userSeq);
  if (userIdx !== undefined && span.start <= userIdx) {
    return {
      error:
        `第 ${group.label} 轮里有工具结果属于更早的提问（提问发出时上一轮还在运行），` +
        '折叠它会把上一轮的调用声明一起卷进来。请等该轮结束后重试。',
    };
  }

  if (foreignCheckpointInside(session, plan.index, span, trims)) {
    return {
      error: `第 ${group.label} 轮的范围内包含一条外部压缩检查点，修剪它会让整段摘要消失。已拒绝。`,
    };
  }

  // Prefer keeping the real final answer as an assistant node: the checkpoint
  // then carries a note instead of re-labelling the model's own answer as user
  // input. Only a trailing, tool-call-free assistant qualifies.
  let end = span.end;
  let content = null;
  const last = session.eventAt(plan.index.nodes[end]);
  const lastContent = last && last.type === 'assistant/message' && last.data && last.data.message
    ? last.data.message.content
    : null;
  if (
    end > span.start
    && Array.isArray(lastContent)
    && !hasToolCallBlocks(lastContent)
    && answerBlocks(lastContent).length > 0
  ) {
    end -= 1;
    content = [{ type: 'text', text: by === BY_MODEL ? TRIM_NOTE_BY_MODEL : TRIM_NOTE }];
  }

  const shadowed = plan.index.nodes.slice(span.start, end + 1);
  if (shadowed.length === 0) {
    return { error: '要修剪的范围已不在当前表面上，请点「刷新」后重试。' };
  }

  if (content === null) {
    // The answer cannot be kept: carry its text into the checkpoint.
    let sourceMessage = null;
    for (let i = span.start; i <= end; i += 1) {
      const ev = session.eventAt(plan.index.nodes[i]);
      if (!ev || ev.type !== 'assistant/message') continue;
      const message = ev.data && ev.data.message;
      if (message) sourceMessage = message;
    }
    if (!sourceMessage) return { error: '没有找到该轮最终的助手消息，无法安全替换。' };
    const kept = answerBlocks(sourceMessage.content);
    content = kept.length > 0 ? kept : [{ type: 'text', text: by === BY_MODEL ? TRIM_PLACEHOLDER_BY_MODEL : TRIM_PLACEHOLDER }];
  }

  return { span: { start: span.start, end }, shadowed, content };
}

/** Plan `delete_turn` for one row. */
function planDelete(session, plan, group, trims) {
  if (group.running) return { error: refuseRunningText(group, '删除') };

  const unsettled = hasUnsettledToolCall(group);
  if (unsettled) {
    return {
      error:
        `第 ${group.label} 轮还有工具调用未返回结果（${unsettled.name}），现在删除会让` +
        '随后返回的工具结果失去配对、无法发送。请等该轮结束后再删除。',
    };
  }

  const span = closeOverToolPairs(
    session, plan, group.startSeq, group.endSeq, group.userSeq, group.startSeq,
  );
  if (!span) {
    return {
      error:
        '这一轮的工具调用与相邻轮次交错，删除会让配对断开或卷进上一个提问，已拒绝。' +
        '请先修剪相邻轮次再试。',
    };
  }

  if (foreignCheckpointInside(session, plan.index, span, trims)) {
    return {
      error: `第 ${group.label} 轮的范围内包含一条外部压缩检查点，删除它会让整段摘要消失。已拒绝。`,
    };
  }

  const shadowed = plan.index.nodes.slice(span.start, span.end + 1);
  if (shadowed.length === 0) {
    return { error: '要删除的范围已不在当前表面上，请点「刷新」后重试。' };
  }
  return { span, shadowed };
}

/** Plan `strip_injected` for one row: one contiguous run per transaction. */
function planStrip(session, plan, group, trims, includeDurable) {
  if (group.running) return { error: refuseRunningText(group, '清除注入') };
  if (group.injected.length === 0) return { error: `第 ${group.label} 轮没有系统注入上下文。` };

  const selected = group.injected.filter((ev) => {
    const kind = ((ev.data || {}).source || {}).kind;
    return includeDurable ? DURABLE_INJECTED.has(kind) : EPHEMERAL_INJECTED.has(kind);
  });
  if (selected.length === 0) {
    if (!includeDurable) {
      const durable = group.injected.filter((ev) => DURABLE_INJECTED.has(((ev.data || {}).source || {}).kind));
      return {
        error:
          `第 ${group.label} 轮没有可安全清除的瞬时注入（time-context）。` +
          (durable.length > 0
            ? `本轮还有 ${durable.length} 条持久注入（${kindsOf(durable).join(' / ')}）：` +
              '宿主只在其内容变化时重发，清除后本轮之后的会话会失去这段说明。确认后请用 includeDurable 再执行一次。'
            : ''),
      };
    }
    return { error: `第 ${group.label} 轮没有持久注入上下文。` };
  }

  // Separate bursts are replaced one transaction at a time: one wide range would
  // shadow the answers and tool results between them.
  const runs = injectedRuns(plan.index.nodes, selected);
  if (runs.length === 0) return { error: '注入节点已不在当前表面上，请刷新后重试。' };

  const planned = [];
  for (const run of runs) {
    const first = run[0];
    const last = run[run.length - 1];
    const start = plan.index.pos.get(first.seq);
    const end = plan.index.pos.get(last.seq);
    if (start === undefined || end === undefined || start > end) {
      return { error: '注入范围已不在当前表面上，请刷新后重试。' };
    }
    planned.push({
      first,
      last,
      shadowed: plan.index.nodes.slice(start, end + 1),
      count: run.length,
    });
  }
  return { runs: planned, selected: selected.length, includeDurable };
}

function trimTools(session, payload, env) {
  const log = logEvents(session);
  const trims = trimmerIndex(log);
  const plan = surfacePlan(session);
  const group = findTurn(session, plan.index.nodes, payload, log, trims);
  if (!group) return fail('没有找到这一轮（可能已被移除或修剪过）：先用 list 确认轮次号。');

  const blocked = transactionBlocker(log);
  if (blocked) return fail(blocked);

  const by = env.by === BY_MODEL ? BY_MODEL : BY_USER;
  const planned = planTrim(session, plan, group, trims, by);
  if (planned.error) return fail(planned.error);

  writeCheckpoint(env.ctx, session, {
    log,
    sourceCommandId: env.commandId,
    turn: env.turn,
    startSeq: plan.index.nodes[planned.span.start],
    endSeq: plan.index.nodes[planned.span.end],
    shadowed: planned.shadowed,
    content: planned.content,
    summary: (by === BY_MODEL ? '模型按用户开启的能力修剪' : '用户手动修剪') +
      `第 ${group.label} 轮的工具调用（折叠 ${planned.shadowed.length} 个表面节点）`,
    mode: TRIM_MODE,
    label: group.label,
    userSeq: group.userSeq,
    by,
  });

  return ok(
    `已修剪第 ${group.label} 轮的工具调用（${planned.shadowed.length} 个表面节点折叠）。`,
  );
}

function deleteTurn(session, payload, env) {
  const log = logEvents(session);
  const trims = trimmerIndex(log);
  const plan = surfacePlan(session);
  const group = findTurn(session, plan.index.nodes, payload, log, trims);
  if (!group) return fail('没有找到要删除的轮次（请点「刷新」后重试）。');

  const blocked = transactionBlocker(log);
  if (blocked) return fail(blocked);

  const by = env.by === BY_MODEL ? BY_MODEL : BY_USER;
  const planned = planDelete(session, plan, group, trims);
  if (planned.error) return fail(planned.error);

  writeCheckpoint(env.ctx, session, {
    log,
    sourceCommandId: env.commandId,
    turn: env.turn,
    startSeq: plan.index.nodes[planned.span.start],
    endSeq: plan.index.nodes[planned.span.end],
    shadowed: planned.shadowed,
    content: [{
      type: 'text',
      text: by === BY_MODEL
        ? `（原第 ${group.label} 轮问答已由模型移除，内容已从上下文中移除）`
        : `（原第 ${group.label} 轮问答已由用户手动移除，内容已从上下文中移除）`,
    }],
    summary: (by === BY_MODEL ? '模型按用户开启的能力移除' : '用户手动移除') +
      `第 ${group.label} 轮问答（折叠 ${planned.shadowed.length} 个表面节点）`,
    mode: REMOVE_MODE,
    label: group.label,
    userSeq: group.userSeq,
    by,
  });

  return ok(
    `已从上下文表面移除第 ${group.label} 轮问答（${planned.shadowed.length} 个表面节点）。`,
  );
}

/** Reject a span that already contains one of our range summaries. */
function compressedCheckpointInside(session, index, span, trims) {
  for (let i = span.start; i <= span.end; i += 1) {
    if (isCompressMarker(session.eventAt(index.nodes[i]), trims)) return true;
  }
  return false;
}

/**
 * Visible text size of a shadowed surface span.
 *
 * The generated range prefix counts toward the replacement, so a summary is
 * only accepted when the whole replacement is strictly shorter than what it
 * replaces. Tiny turns are therefore refused: compressing them would grow the
 * context instead of shrinking it.
 */
function compressSourceChars(session, shadowed) {
  let chars = 0;
  for (const seq of shadowed) {
    const ev = session.eventAt(seq);
    if (!ev) continue;
    const data = ev.data || {};
    if (ev.type === 'tool/call') {
      if (typeof data.arguments === 'string') chars += data.arguments.length;
      continue;
    }
    const isMessage = ev.type === 'user/message'
      || ev.type === 'assistant/message'
      || ev.type === 'tool/result'
      || ev.type === 'system/message'
      || ev.type === 'developer/message';
    if (!isMessage) continue;
    const message = ev.type === 'user/message' ? data : data.message;
    const content = message && message.content;
    if (!Array.isArray(content)) continue;
    for (const block of content) {
      if (!block) continue;
      if (typeof block.text === 'string') chars += block.text.length;
      if (block.type === 'tool-call' && typeof block.arguments === 'string') {
        chars += block.arguments.length;
      }
    }
  }
  return chars;
}

/** The exact checkpoint text for one compressed range. */
function compressCheckpointText(summary, fromLabel, toLabel) {
  return `（${turnRangeText(fromLabel, toLabel)}问答已压缩为以下摘要；原文已从上下文中移除）\n${summary}`;
}

/**
 * Plan `compress_turns` for one range.
 *
 * The whole x..y span is replaced by ONE checkpoint, not by deleting x..y-1 and
 * patching y in separate transactions: the single batch is atomic and keeps the
 * pair-closing rules in one place.
 */
function planCompress(session, plan, fromGroup, toGroup, trims, summary, opts = {}) {
  if (fromGroup.label > toGroup.label) {
    return { error: `压缩范围必须满足 from <= to（当前是第 ${fromGroup.label} 轮 → 第 ${toGroup.label} 轮）。` };
  }
  if (fromGroup.running) return { error: refuseRunningText(fromGroup, '压缩') };
  if (toGroup.running) return { error: refuseRunningText(toGroup, '压缩') };

  const log = opts.log || logEvents(session);
  const groups = opts.groups || groupTurns(session, plan.index.nodes, log, trims);

  // A compressed row's label is the first label of its range; compare labels
  // through labelEnd so a range that merely contains one is refused as well.
  for (const g of groups) {
    if (!g.compressed) continue;
    const end = Number.isSafeInteger(g.labelEnd) ? g.labelEnd : g.label;
    if (g.label <= toGroup.label && end >= fromGroup.label) {
      return {
        error: `压缩范围包含已压缩的${turnRangeText(g.label, end)}摘要，不能再次压缩；请选未压缩的轮次。`,
      };
    }
  }

  // Every live turn inside the range must be finished and settled. A removed
  // interior row is just a placeholder and carries no content to protect.
  for (const g of groups) {
    if (g.removed || g.compressed) continue;
    if (g.label < fromGroup.label || g.label > toGroup.label) continue;
    if (g.running) return { error: refuseRunningText(g, '压缩') };
    const unsettled = hasUnsettledToolCall(g);
    if (unsettled) {
      return {
        error: `第 ${g.label} 轮还有工具调用未返回结果（${unsettled.name}），现在压缩会让` +
          '随后返回的工具结果失去配对、无法发送。请等该轮结束后再压缩。',
      };
    }
  }

  const text = typeof summary === 'string' ? summary.trim() : '';
  if (text === '') return { error: '压缩需要非空的摘要正文。' };
  if (text.length > MAX_SUMMARY_CHARS) {
    return { error: `摘要 ${text.length} 字，超过上限 ${MAX_SUMMARY_CHARS} 字；请缩短摘要。` };
  }

  const span = closeOverToolPairs(
    session, plan, fromGroup.startSeq, toGroup.endSeq, toGroup.userSeq, fromGroup.startSeq,
  );
  if (!span) {
    return {
      error:
        `${turnRangeText(fromGroup.label, toGroup.label)}的工具调用与相邻轮次交错，压缩会让配对断开` +
        '或卷进上一个提问，已拒绝。请先修剪相邻轮次再试。',
    };
  }

  if (foreignCheckpointInside(session, plan.index, span, trims)) {
    return {
      error: `压缩范围内包含一条外部压缩检查点，压缩它会让整段摘要消失。已拒绝。`,
    };
  }
  if (compressedCheckpointInside(session, plan.index, span, trims)) {
    return { error: '压缩范围内包含一段已压缩的摘要，不能再次压缩。' };
  }

  const shadowed = plan.index.nodes.slice(span.start, span.end + 1);
  if (shadowed.length === 0) {
    return { error: '要压缩的范围已不在当前表面上，请点「刷新」后重试。' };
  }

  const startSeq = plan.index.nodes[span.start];
  const surface = surfaceNodes(session);
  if (surface.length > 0 && surface[0] === startSeq) {
    const head = session.eventAt(startSeq);
    if (head && head.type === 'system/message') {
      return { error: '第一个表面节点是系统提示，不能被压缩遮蔽。' };
    }
  }

  const sourceChars = compressSourceChars(session, shadowed);
  const contentText = compressCheckpointText(text, fromGroup.label, toGroup.label);
  if (sourceChars <= 0) {
    return { error: '压缩范围内没有可压缩的正文，无法写入摘要。' };
  }
  if (contentText.length >= sourceChars) {
    return {
      error:
        `压缩后的摘要（含范围前缀 ${contentText.length} 字符）不比原文（约 ${sourceChars} 字符）短，` +
        '未执行。请缩短摘要，或直接删除这些轮次。',
    };
  }

  return {
    span,
    shadowed,
    summary: text,
    content: [{ type: 'text', text: contentText }],
    sourceChars,
    summaryChars: text.length,
    contentChars: contentText.length,
  };
}

/**
 * Write one range compression, shared by the command and the model tool.
 *
 * Labels are preferred when present; userSeq anchors win over a stale label if
 * both were supplied. The plan is recomputed from the current surface, so a
 * confirmation card that waited minutes cannot write a span that moved.
 */
function compressTurns(session, payload, env) {
  const log = logEvents(session);
  const trims = trimmerIndex(log);
  const plan = surfacePlan(session);

  const blocked = transactionBlocker(log);
  if (blocked) return fail(blocked);

  const fromLabel = Number(payload && payload.from);
  const toLabel = Number(payload && payload.to);
  const fromSeq = Number(payload && payload.fromUserSeq);
  const toSeq = Number(payload && payload.toUserSeq);
  const hasLabels = Number.isFinite(fromLabel) && Number.isFinite(toLabel);
  const hasSeqs = Number.isFinite(fromSeq) && Number.isFinite(toSeq);
  if (!hasLabels && !hasSeqs) {
    return fail('压缩需要 from 和 to（或 fromUserSeq 和 toUserSeq）。');
  }

  let fromGroup;
  let toGroup;
  if (hasLabels) {
    if (!Number.isSafeInteger(fromLabel) || !Number.isSafeInteger(toLabel)) {
      return fail('from/to 必须是整数轮次号。');
    }
    fromGroup = findTurn(session, plan.index.nodes, { turn: fromLabel }, log, trims);
    toGroup = findTurn(session, plan.index.nodes, { turn: toLabel }, log, trims);
    if (!fromGroup) return fail(`没有找到压缩起点第 ${fromLabel} 轮（可能已被移除或压缩）；先用 list 确认轮次号。`);
    if (!toGroup) return fail(`没有找到压缩终点第 ${toLabel} 轮（可能已被移除或压缩）；先用 list 确认轮次号。`);
  } else {
    if (!Number.isSafeInteger(fromSeq) || !Number.isSafeInteger(toSeq)) {
      return fail('fromUserSeq/toUserSeq 必须是整数。');
    }
    fromGroup = findTurn(session, plan.index.nodes, { userSeq: fromSeq }, log, trims);
    toGroup = findTurn(session, plan.index.nodes, { userSeq: toSeq }, log, trims);
    if (!fromGroup) return fail(`没有找到压缩起点的提问（userSeq ${fromSeq}）；先用 list 确认。`);
    if (!toGroup) return fail(`没有找到压缩终点的提问（userSeq ${toSeq}）；先用 list 确认。`);
  }

  if (hasLabels && hasSeqs) {
    if (fromGroup.userSeq !== fromSeq || toGroup.userSeq !== toSeq) {
      return fail('fromUserSeq / toUserSeq 与轮次号指向的轮次不一致，请刷新后重试。');
    }
  }

  if (fromGroup.label > toGroup.label) {
    return fail(`压缩范围必须满足 from <= to（当前是第 ${fromGroup.label} 轮 → 第 ${toGroup.label} 轮）。`);
  }

  const planned = planCompress(session, plan, fromGroup, toGroup, trims, payload && payload.summary, { log });
  if (planned.error) return fail(planned.error);

  const by = env.by === BY_MODEL ? BY_MODEL : BY_USER;
  const range = turnRangeText(fromGroup.label, toGroup.label);
  writeCheckpoint(env.ctx, session, {
    log,
    sourceCommandId: env.commandId,
    turn: env.turn,
    startSeq: plan.index.nodes[planned.span.start],
    endSeq: plan.index.nodes[planned.span.end],
    shadowed: planned.shadowed,
    content: planned.content,
    summary: (by === BY_MODEL ? '模型按用户开启的能力压缩' : '用户手动压缩') +
      `${range}问答（折叠 ${planned.shadowed.length} 个表面节点，摘要 ${planned.summaryChars} 字）`,
    mode: COMPRESS_MODE,
    label: fromGroup.label,
    labelEnd: toGroup.label,
    userSeq: fromGroup.userSeq,
    endUserSeq: toGroup.userSeq,
    by,
  });

  return ok(
    `已将${range}压缩为摘要（折叠 ${planned.shadowed.length} 个表面节点，摘要 ${planned.summaryChars} 字，` +
      `约移除 ${Math.max(0, planned.sourceChars - planned.contentChars)} 字符）。`,
  );
}

/** Split injected messages into runs that are contiguous on the surface. */
function injectedRuns(nodes, injected) {
  const runs = [];
  let run = [];
  let expected = null;
  for (const ev of injected) {
    const idx = nodes.indexOf(ev.seq);
    if (idx === -1) continue;
    if (expected !== null && idx !== expected) {
      runs.push(run);
      run = [];
    }
    run.push(ev);
    expected = idx + 1;
  }
  if (run.length > 0) runs.push(run);
  return runs;
}

/** Distinct `source.kind` values among a set of user messages. */
function kindsOf(events) {
  const kinds = [];
  for (const ev of events) {
    const kind = ((ev.data || {}).source || {}).kind;
    if (kind && kinds.indexOf(kind) === -1) kinds.push(kind);
  }
  return kinds;
}

function stripInjected(session, payload, env) {
  const log = logEvents(session);
  const trims = trimmerIndex(log);
  const plan = surfacePlan(session);
  const group = findTurn(session, plan.index.nodes, payload, log, trims);
  if (!group) return fail('没有找到该轮次（请点「刷新」后重试）。');

  const blocked = transactionBlocker(log);
  if (blocked) return fail(blocked);

  // Durable carriers are only re-injected when their content CHANGES, so
  // clearing one can remove that guidance for the rest of the session. Only do
  // it when the caller explicitly asks.
  const includeDurable = payload && payload.includeDurable === true;
  const planned = planStrip(session, plan, group, trims, includeDurable);
  if (planned.error) return fail(planned.error);

  let cleared = 0;
  let shadowedTotal = 0;

  for (const run of planned.runs) {
    writeCheckpoint(env.ctx, session, {
      log,
      sourceCommandId: env.commandId,
      turn: env.turn,
      startSeq: run.first.seq,
      endSeq: run.last.seq,
      shadowed: run.shadowed,
      content: [{ type: 'text', text: '（已清除的系统注入上下文）' }],
      summary: `用户手动清除第 ${group.label} 轮的系统注入上下文（${run.count} 条）`,
      mode: STRIP_MODE,
      label: group.label,
      userSeq: group.userSeq,
    });

    cleared += run.count;
    shadowedTotal += run.shadowed.length;
  }

  const scope = includeDurable ? '持久' : '瞬时';
  return ok(
    `已清除第 ${group.label} 轮的${scope}注入（${cleared} 条，${shadowedTotal} 个节点）。`,
  );
}

function fmtChars(n) {
  if (!n || n <= 0) return '0';
  if (n >= 10000) return (n / 1000).toFixed(1) + 'k 字符';
  return n + ' 字符';
}

/** `第 5 轮` for one turn, `第 3–9 轮` for a compressed range. */
function turnRangeText(from, to) {
  if (!Number.isSafeInteger(to) || to === from) return `第 ${from} 轮`;
  return `第 ${from}–${to} 轮`;
}

function rowLines(rows, nodes) {
  const live = rows.filter((r) => !r.removed && !r.compressed).length;
  const gone = rows.filter((r) => r.removed).length;
  const compressed = rows.filter((r) => r.compressed).length;
  const lines = [
    `共 ${live} 轮真实提问${gone > 0 ? `（另有 ${gone} 轮已移除）` : ''}` +
      `${compressed > 0 ? `（另有 ${compressed} 段已压缩）` : ''}（表面节点 ${nodes.length} 个）`,
    '',
  ];
  for (const r of rows) {
    if (r.removed) {
      lines.push(`第 ${r.label} 轮 · 【已移除】`);
      lines.push('');
      continue;
    }
    if (r.compressed) {
      lines.push(`${turnRangeText(r.label, r.labelEnd)} · 【已压缩】`);
      if (r.assistant) lines.push(`  摘要：${r.assistant}`);
      lines.push('');
      continue;
    }
    const mark = r.trimmed ? '【已修剪】' : '';
    const running = r.running ? '【进行中】' : '';
    let tool = '无工具调用';
    if (r.logToolCalls > 0) {
      tool = r.trimmed
        ? `原 ${r.logToolCalls} 次工具调用 · 现 ${r.toolCalls} 次`
        : `${r.toolCalls} 次工具调用`;
    }
    const inj =
      r.injectedCount > 0
        ? r.injectedStripped
          ? ' · 注入已清除'
          : ` · 注入 ${r.injectedCount} 条(${r.injectedKinds.join('/')})${
              r.injectedDurable > 0 ? ` 含持久 ${r.injectedDurable} 条` : ''
            } ~${fmtChars(r.injectedChars)}`
        : '';
    lines.push(`第 ${r.label} 轮 · ${tool}${inj} ${mark}${running}`.trim());
    if (r.user) lines.push(`  问：${r.user}`);
    if (r.assistant) lines.push(`  答：${r.assistant}`);
    lines.push('');
  }
  lines.push('命令：');
  lines.push('  只留问答：/trim_context {"action":"trim_tools","turn":<轮次>}');
  lines.push('  删除整轮：/trim_context {"action":"delete_turn","turn":<轮次>}');
  lines.push('  压缩为摘要：/trim_context {"action":"compress_turns","from":<起点>,"to":<终点>,"summary":"<摘要>"}');
  lines.push('  清瞬时注入：/trim_context {"action":"strip_injected","turn":<轮次>}');
  lines.push('  清持久注入：/trim_context {"action":"strip_injected","turn":<轮次>,"includeDurable":true}');
  lines.push('  修复事务：  /trim_context {"action":"repair"}');
  return lines.join('\n');
}

function listTurns(session) {
  const { nodes, turns } = describeTurns(session);
  if (turns.length === 0) return ok('当前会话还没有真实提问。');
  return ok(rowLines(turns, nodes));
}

/**
 * The panel's data channel.
 *
 * Conversation text is deliberately NOT included: the result is persisted as
 * `command/done.text` in the session log, and copying question/answer text there
 * would duplicate content the trimmer cannot trim (it only rewrites the surface)
 * and grow the log on every refresh. The panel already holds the loaded window
 * and fills previews from it by `userSeq`; `{"action":"list"}` remains the human
 * report that carries the text.
 */
function listTurnsJson(session, notes) {
  const { turns, blocked } = describeTurns(session);
  return ok(JSON.stringify({
    build: HOST_BUILD,
    turns: turns.map(({ user, assistant, ...rest }) => rest),
    blocked,
    tool: toolInfo(session),
    deleteTool: deleteToolInfo(session),
    compressTool: compressToolInfo(session),
    noteTool: noteToolInfo(session),
    noteInjection: notes && typeof notes.injectionInfo === 'function'
      ? notes.injectionInfo(session)
      : { max: 5, ids: [], notes: [], folderConfigured: false, warning: '' },
  }));
}

/**
 * Full text of one compressed-range checkpoint, read on demand.
 *
 * The panel's list dump deliberately omits conversation text so a periodic
 * refresh does not copy it into command/done. A click on a compressed row is a
 * different case: it asks for this one checkpoint's exact body, and the Host
 * validates ownership from structured trimmer metadata before returning it.
 * Read-only: nothing is appended to the surface or the log by this handler.
 */
function compressedSummaryJson(session, payload) {
  const seq = Number(payload && payload.checkpointSeq);
  if (!Number.isSafeInteger(seq)) return fail('需要 checkpointSeq（压缩检查点的 seq 整数）。');
  const log = logEvents(session);
  const trims = trimmerIndex(log);
  const ev = log.find((item) => item && item.seq === seq);
  if (!isCompressMarker(ev, trims)) {
    return fail(`第 ${seq} 号事件不是本插件写入的压缩摘要检查点，或已被替换。请刷新面板后重试。`);
  }
  const text = textOf((ev.data || {}).content);
  if (text.trim() === '') return fail(`第 ${seq} 号压缩检查点没有摘要正文。`);
  const meta = checkpointMeta(ev, trims) || {};
  return ok(JSON.stringify({
    action: 'compressed_summary',
    checkpointSeq: seq,
    label: Number.isSafeInteger(meta.label) ? meta.label : null,
    labelEnd: Number.isSafeInteger(meta.labelEnd) ? meta.labelEnd : null,
    text,
  }));
}

/**
 * One fold of the surface into rows, shared by every reader.
 *
 * The panel dump, the human `list` report and the model's `list` answer are
 * three renderings of the SAME rows; computing them separately is how a button
 * ends up promising something the Host refuses.
 */
function describeTurns(session) {
  const nodes = surfaceNodes(session);
  const log = logEvents(session);
  const trims = trimmerIndex(log);
  const plan = surfacePlan(session);
  const blocked = transactionBlocker(log);
  const ranges = buildUserRanges(log);
  const turns = groupTurns(session, nodes, log, trims)
    .map((g) => describeTurn(g, session, log, trims, plan, blocked, ranges));
  return { nodes, turns, blocked };
}

/**
 * The tool's `list` answer: only the rows the model can actually act on.
 *
 * Deliberately NOT the panel's dump. Handing a 1000-turn session's catalog to
 * the model as a tool result would be a 200 KB context bomb for no benefit — it
 * can only trim what `canTrim` admits, so that is all it gets, capped.
 */
/**
 * Tools that materialize their result outside the conversation.
 *
 * A turn that wrote files has its conclusion in the repository, so dropping the
 * process loses nothing durable. `bash` is deliberately absent: it can write,
 * but the plugin cannot tell a `git commit` from a `ls`, and guessing here would
 * turn a heuristic into a false claim.
 */
const WRITE_TOOL = /^(write|edit|write_file|create_file|apply_patch|patch)$/i;
/** Path-shaped argument keys those tools use. */
const ARG_PATH = /"(?:file_path|filePath|path)"\s*:\s*"((?:[^"\\]|\\.){1,300})"/g;
/** What the model may see of a question/answer; enough to tell turns apart. */
const PREVIEW_CHARS = 60;
/** Files listed per turn; beyond this the row stops being a summary. */
const WROTE_LIMIT = 6;

/**
 * Last two path segments.
 *
 * An absolute path is 60 characters of noise in a list row and in the
 * confirmation card; `src/app.js` identifies the file just as well, and the
 * model only needs "this turn materialized something".
 */
function shortPath(value) {
  const parts = String(value).replace(/\\/g, '/').split('/').filter((part) => part !== '');
  if (parts.length === 0) return '';
  return parts.slice(-2).join('/');
}

function clip(text, limit = PREVIEW_CHARS) {
  const flat = String(text === undefined || text === null ? '' : text).replace(/\s+/g, ' ').trim();
  return flat.length > limit ? `${flat.slice(0, limit - 1)}…` : flat;
}

/**
 * The newest turn number that exists, closed or open.
 *
 * A turn that has a `turn/start` but no question yet produces no row, so
 * counting rows alone would under-report the tail — and the retention floor
 * would then let the model trim what is actually the previous turn.
 */
/**
 * The highest surface turn label.
 *
 * Only surface labels are comparable here. `openTurnNumber(log)` is the
 * agent-loop's own counter (it can be in the hundreds while the current surface
 * has six turns because of compaction), so mixing it in would make the
 * recent-turn protection vanish on any long session.
 */
function lastTurnLabel(turns) {
  let last = 0;
  for (const turn of turns) {
    last = Math.max(last, turn.turn);
    if (Number.isSafeInteger(turn.labelEnd)) last = Math.max(last, turn.labelEnd);
  }
  return last;
}

/**
 * Per-turn activity the model needs to judge "can I drop this process?".
 *
 * `profile` says what kind of work it was (exploration vs. mutation), `wrote`
 * says whether the result was externalized, and `chars` is the cheap size
 * proxy used to rank candidates. Exact token pricing happens in the proposal,
 * where the number is actually shown to the user.
 */
function turnFacts(log, row) {
  const profile = {};
  const wrote = [];
  let chars = 0;
  for (const ev of log) {
    if (!ev || typeof ev.seq !== 'number' || ev.seq < row.startSeq || ev.seq > row.endSeq) continue;
    if (ev.type === 'tool/call') {
      const name = typeof (ev.data || {}).name === 'string' ? ev.data.name : 'tool';
      profile[name] = (profile[name] || 0) + 1;
      if (WRITE_TOOL.test(name) && wrote.length < WROTE_LIMIT) {
        const args = typeof ev.data.arguments === 'string' ? ev.data.arguments : '';
        ARG_PATH.lastIndex = 0;
        let match;
        while ((match = ARG_PATH.exec(args)) !== null && wrote.length < WROTE_LIMIT) {
          const file = shortPath(match[1].replace(/\\\\/g, '\\'));
          if (file !== '' && !wrote.includes(file)) wrote.push(file);
        }
      }
      continue;
    }
    const message = ev.data && ev.data.message;
    const content = message && Array.isArray(message.content) ? message.content : null;
    if (!content) continue;
    for (const block of content) {
      if (!block || typeof block.text !== 'string') continue;
      chars += block.text.length;
      if (block.type === 'tool-call' && typeof block.name === 'string') {
        profile[block.name] = (profile[block.name] || 0) + 1;
      }
    }
  }
  return { profile, wrote, chars };
}

/**
 * The tool's `list` answer: only the rows the model can actually act on.
 *
 * Deliberately NOT the panel's dump. Handing a 1000-turn session's catalog to
 * the model as a tool result would be a 200 KB context bomb for no benefit.
 *
 * The last `MODEL_RECENT_PROTECTED` turns are absent even when the panel would
 * allow them: the model is the party that benefits from freeing its own
 * context, so the tail — the part it is still actively working with — is
 * removed from its reach by the plugin rather than by its own judgement.
 *
 * Each tool lists its own capability, so a session with only one switch on
 * still gets a usable list: a `delete` proposal must not depend on the trim
 * switch being enabled.
 */
function modelTurnList(session, kind = 'trim') {
  const cap = CAPABILITY[kind];
  const { turns } = describeTurns(session);
  const log = logEvents(session);
  const lastLabel = lastTurnLabel(turns);
  // Collect the candidates first: `turnFacts` scans the log per row, so pricing
  // a 1000-turn session before slicing to 40 would be pure waste.
  const candidates = [];
  let protectedByRecency = 0;
  for (const turn of turns) {
    if (!turn[cap.can]) continue;
    if (turn.turn > lastLabel - MODEL_RECENT_PROTECTED) {
      protectedByRecency += 1;
      continue;
    }
    candidates.push(turn);
  }
  const LIMIT = 40;
  const rows = candidates.slice(0, LIMIT).map((turn) => {
    const facts = turnFacts(log, turn);
    return {
      turn: turn.turn,
      userSeq: turn.userSeq,
      toolCalls: turn.toolCalls,
      chars: facts.chars,
      q: clip(turn.user),
      a: clip(turn.assistant),
      profile: facts.profile,
      ...(facts.wrote.length === 0 ? {} : { wrote: facts.wrote }),
    };
  });
  return JSON.stringify({
    turns: turns.length,
    [cap.listKey]: rows,
    ...(candidates.length > LIMIT ? { omitted: candidates.length - LIMIT } : {}),
    ...(protectedByRecency > 0 ? { recentProtected: protectedByRecency } : {}),
    note: kind === 'compress'
      ? `只有 ${cap.listKey} 里的轮次可以作为压缩区间端点；最近 ${MODEL_RECENT_PROTECTED} 轮由插件保护。`
      : `只有 ${cap.listKey} 里的轮次可以${cap.noun}；最近 ${MODEL_RECENT_PROTECTED} 轮由插件保护。`,
  });
}

/** What a switch renders, and what each tool's availability follows. */
function toolInfo(session) {
  const mode = toolMode(session);
  return { name: MODEL_TOOL, mode, enabled: mode !== MODE_OFF };
}

function deleteToolInfo(session) {
  const mode = toolMode(session, 'delete');
  return { name: DELETE_TOOL, mode, enabled: mode !== MODE_OFF };
}

function compressToolInfo(session) {
  const mode = toolMode(session, 'compress');
  return { name: COMPRESS_TOOL, mode, enabled: mode !== MODE_OFF };
}

function noteToolInfo(session) {
  const mode = toolMode(session, 'note');
  return { name: NOTE_TOOL, mode, enabled: mode !== MODE_OFF };
}

/** Cached per-session switch answers, invalidated by any new event. */
const TOOL_MODE = new Map();

function normalizeMode(value) {
  return value === MODE_DIRECT || value === MODE_ASK || value === MODE_OFF ? value : null;
}

/**
 * One `set_tool` payload → the mode it records, or null when it records none.
 *
 * `tool` is absent in commands written before the delete tool existed; those
 * belong to `trim`, which was the only capability then. A legacy
 * `{enabled:true}` maps to `ask`, never to `direct`: the card is the safer
 * reading of an older grant, and no stored log can prove more than that.
 */
function resolveMode(parsed) {
  const explicit = normalizeMode(parsed.mode);
  if (explicit !== null) return explicit;
  if (parsed.enabled === true) return MODE_ASK;
  if (parsed.enabled === false) return MODE_OFF;
  return null;
}

/**
 * Read both switches out of the session's OWN log, once per new event.
 *
 * The switch is the LAST `set_tool` command recorded in the session's OWN log.
 * `ownEvents()` deliberately drops a fork's copied prefix: a fork is a new
 * conversation, and inheriting "the model may rewrite my context" from the
 * parent would be consent the user never gave for it.
 */
function toolModeCache(session) {
  const cached = TOOL_MODE.get(session.id);
  if (cached && cached.seq === session.seq) return cached;
  let trim = MODE_OFF;
  let erase = MODE_OFF;
  let compress = MODE_OFF;
  let note = MODE_OFF;
  const events = typeof session.ownEvents === 'function' ? session.ownEvents() : [];
  for (const ev of events) {
    if (!ev || ev.type !== 'command/run') continue;
    const data = ev.data || {};
    if (data.name !== 'trim_context' || typeof data.args !== 'string') continue;
    let parsed;
    try {
      parsed = JSON.parse(data.args);
    } catch {
      continue;
    }
    if (!parsed || parsed.action !== 'set_tool') continue;
    const mode = resolveMode(parsed);
    if (mode === null) continue;
    if (parsed.tool === 'delete') erase = mode;
    else if (parsed.tool === 'compress') compress = mode;
    else if (parsed.tool === 'note') note = mode;
    else trim = mode;
  }
  const entry = { seq: session.seq, trim, delete: erase, compress, note };
  TOOL_MODE.set(session.id, entry);
  if (TOOL_MODE.size > 64) TOOL_MODE.delete(TOOL_MODE.keys().next().value);
  return entry;
}

function toolMode(session, kind = 'trim') {
  if (!session) return MODE_OFF;
  const entry = toolModeCache(session);
  if (kind === 'delete') return entry.delete;
  if (kind === 'compress') return entry.compress;
  if (kind === 'note') return entry.note;
  return entry.trim;
}

const MODE_TEXT = {
  trim: {
    [MODE_OFF]: `已关闭：模型看不到 ${MODEL_TOOL}。`,
    [MODE_ASK]: '已开启（需确认）：模型可以提议修剪，写入前会在输入区弹出确认卡片。',
    [MODE_DIRECT]: '已开启（直接修剪）：模型写入前不再询问，修剪不可撤销。',
  },
  delete: {
    [MODE_OFF]: `已关闭：模型看不到 ${DELETE_TOOL}。`,
    [MODE_ASK]: '已开启（需确认）：模型可以提议删除整轮问答，写入前会弹出确认卡片。',
    [MODE_DIRECT]: '已开启（直接删除）：模型不再询问就删除整轮问答（含你的提问），不可撤销。',
  },
  compress: {
    [MODE_OFF]: `已关闭：模型看不到 ${COMPRESS_TOOL}。`,
    [MODE_ASK]: '已开启（需确认）：模型可以提议把若干轮压缩为摘要，写入前会弹出确认卡片。',
    [MODE_DIRECT]: '已开启（直接压缩）：模型不再询问就删除所选轮次并写入摘要，不可撤销。',
  },
  note: {
    [MODE_OFF]: `已关闭：模型看不到 ${NOTE_TOOL}。`,
    [MODE_ASK]: '已开启（需确认）：模型可以提议新建或更新便签，写入前会弹出确认卡片。',
    [MODE_DIRECT]: '已开启（直接写便签）：模型不再询问就写入便签文件；不会删除便签、不会修改注入选择。',
  },
};

/**
 * Flip one switch for one session.
 *
 * This handler records nothing: the command service has already appended
 * `command/run` with the raw JSON as `args`, and `toolMode` reads exactly that.
 * So the switch survives a restart and a re-opened session without a new event
 * type, a settings write, or a second source of truth.
 */
function setTool(session, payload) {
  const kind = payload && payload.tool === 'delete'
    ? 'delete'
    : payload && payload.tool === 'compress'
      ? 'compress'
      : payload && payload.tool === 'note'
        ? 'note'
        : 'trim';
  const mode = (payload && resolveMode(payload)) || MODE_OFF;
  TOOL_MODE.delete(session.id);
  return ok(`${MODE_TEXT[kind][mode]}（下一次模型请求生效。）`);
}

/**
 * Close an open bracket this plugin demonstrably owns.
 *
 * Ownership is proven ONLY by the structured `summary.trimmer` field this plugin
 * writes into `compaction/summary`; a summary's text is model-generated and must
 * never authorize closing someone else's transaction. The checkpoint is not
 * required: a failed checkpoint is exactly one of the states this action exists
 * to recover.
 */
function repairTransaction(session) {
  const log = logEvents(session);
  const open = openCompaction(log);
  if (!open) return ok('没有需要修复的压缩事务。');

  const trims = trimmerIndex(log);
  // Ownership has two independent, non-model-controlled proofs:
  //   - the structured `summary.trimmer` this plugin writes, when the summary
  //     landed before the failure; and
  //   - the `command/run` record whose id the bracket carries, which proves the
  //     bracket was opened by `/trim_context` even if the summary never landed.
  // Summary text is never consulted: it is model output.
  const ownedBySummary = trims.has(open.compactionId);
  const ownedByCommand = typeof open.sourceCommandId === 'string' && log.some(
    (ev) => ev.type === 'command/run'
      && (ev.data || {}).commandId === open.sourceCommandId
      && (ev.data || {}).name === 'trim_context',
  );
  if (!ownedBySummary && !ownedByCommand) {
    return fail(
      `未闭合的事务 ${String(open.compactionId)} 既没有本插件的结构化标记（summary.trimmer），` +
        '也不是 /trim_context 打开的，拒绝代为关闭。请重启会话或交给压缩插件处理。',
    );
  }

  session.append('compaction/end', {
    compactionId: open.compactionId,
    ...(open.sourceCommandId === undefined ? {} : { sourceCommandId: open.sourceCommandId }),
    turn: open.turn,
    error: 'closed by context-trimmer repair',
  });
  return ok(`已闭合第 ${open.startSeq} 号开始的事务（${String(open.compactionId)}）。`);
}

export function apply(ctx) {
  const notes = createNotesFeature(ctx);
  if (typeof ctx.effect === 'function') {
    ctx.effect(() => () => {
      try { notes.dispose(); } catch { /* ignore */ }
    });
  }
  const dispose = ctx.commands.register({
    name: 'trim_context',
    description: '查看并修剪当前会话的上下文（list / trim_tools / delete_turn / compress_turns / strip_injected）',
    handler(invocation) {
      const agent = invocation && invocation.agent;
      const sessionId = agent && agent.id;
      if (!sessionId) return fail('没有拿到会话标识。');

      const session = ctx.sessions.get(sessionId);
      if (!session) return fail(`会话 ${sessionId} 不在内存中（可能已闲置）。`);

      const raw = String(invocation.rawInput || '').trim();
      if (!raw) return fail('缺少参数。用法：/trim_context {"action":"list"}');

      let payload;
      try {
        payload = JSON.parse(raw);
      } catch (err) {
        return fail(`参数不是合法 JSON：${err && err.message ? err.message : err}`);
      }

      const action = payload && payload.action;
      try {
        if (action === 'list') return listTurns(session);
        if (action === 'list_json') return listTurnsJson(session, notes);
        if (action === 'compressed_summary') return compressedSummaryJson(session, payload);
        if (action === 'build') return ok(`Host 构建版本：${HOST_BUILD}`);
        // The switch. It records nothing itself: the command service already
        // appends `command/run` with this raw JSON as `args`, and `toolMode`
        // reads the LAST such record. That makes the switch durable and
        // per-session without a new event type or a settings write.
        if (action === 'set_tool') return setTool(session, payload);
        // Per-session note selection. Like set_tool this handler records
        // nothing itself: the command/run row is folded by the notes session
        // projection (or the fallback full-log scanner) — including inherited
        // rows after a fork.
        if (action === 'set_notes') {
          const selected = notes.setSessionNotes(session, payload);
          return ok(selected.text);
        }

        const log = logEvents(session);
        const env = {
          ctx,
          commandId: invocation && typeof invocation.commandId === 'string' ? invocation.commandId : undefined,
          turn: openTurnNumber(log),
          by: BY_USER,
        };
        if (action === 'trim_tools') return trimTools(session, payload, env);
        if (action === 'delete_turn') return deleteTurn(session, payload, env);
        if (action === 'compress_turns') return compressTurns(session, payload, env);
        if (action === 'strip_injected') return stripInjected(session, payload, env);
        if (action === 'repair') return repairTransaction(session);
        return fail(`未知操作：${String(action)}`);
      } catch (err) {
        const message = err && err.message ? err.message : String(err);
        return fail(`执行失败：${message}`);
      }
    },
  });

  ctx.effect(() => () => {
    try {
      dispose();
    } catch {
      /* ignore */
    }
  });

  // Optional child: a composition without the tool registry keeps the command
  // half. A switch is made real by an agent-scoped RESTRICTION, not by a
  // registration-time predicate: DSH 0.3 removed the `when` option, and
  // `tools.register(tool)` registers for every agent. `agent.ctx.tools.restrict
  // ({ deny })` removes an inherited tool from exactly that agent's view, which
  // is the same property `when` used to give us — absent from the step's schema,
  // so it costs no tokens and cannot be called.
  ctx.inject(['tools'], (child) => {
    child.effect(() => {
      const registered = new Map(); // tool name -> disposer
      const masks = new Map(); // agent -> disposer of that agent's deny mask

      for (const kind of Object.keys(CAPABILITY)) {
        const cap = CAPABILITY[kind];
        try {
          registered.set(cap.tool, child.tools.register(modelTool(ctx, kind)));
        } catch (err) {
          // A name collision with a future harness tool must not take the command
          // half down with it: the panel is still the primary interface. One tool
          // failing must not take the other down either.
          if (typeof console !== 'undefined') {
            console.error(`[context-trimmer] ${kind} tool registration failed:`, err);
          }
        }
      }
      try {
        registered.set(NOTE_TOOL, child.tools.register(noteModelTool(ctx, notes)));
      } catch (err) {
        if (typeof console !== 'undefined') {
          console.error('[context-trimmer] note tool registration failed:', err);
        }
      }

      const allToolKinds = [...Object.keys(CAPABILITY), 'note'];
      const toolNameOf = (kind) => (kind === 'note' ? NOTE_TOOL : CAPABILITY[kind].tool);

      /** Agents the harness currently knows about, if the service is composed. */
      const currentAgents = () => {
        const service = typeof ctx.get === 'function' ? ctx.get('agents') : undefined;
        return service && typeof service.list === 'function' ? service.list() : [];
      };

      /**
       * Recompute one agent's deny mask from that session's switches.
       *
       * The previous mask is lifted first: restrictions intersect, so stacking a
       * second `deny` for the same tool would be permanent — turning a switch
       * back on must remove its own restriction, not add a wider one.
       */
      const applyMask = (agent) => {
        const previous = masks.get(agent);
        if (previous !== undefined) {
          masks.delete(agent);
          try {
            previous();
          } catch {
            /* ignore */
          }
        }
        const denied = allToolKinds
          .filter((kind) => registered.has(toolNameOf(kind)))
          .filter((kind) => toolMode(agent && agent.session, kind) === MODE_OFF)
          .map((kind) => toolNameOf(kind));
        if (denied.length === 0) return;
        try {
          // Denying an inherited name is legal even before any step captures it;
          // `restrict` throws on UNKNOWN names, which is why `registered` gates it.
          masks.set(agent, agent.ctx.tools.restrict({ deny: denied }));
        } catch (err) {
          if (typeof console !== 'undefined') {
            console.error('[context-trimmer] tool mask failed:', err);
          }
        }
      };

      const refreshAll = () => {
        for (const agent of currentAgents()) applyMask(agent);
      };

      // A host context always has `on`; the offline benches do not, and a missing
      // event bus must cost the switch only — not the whole tool registration.
      const on = typeof ctx.on === 'function'
        ? (name, fn, options) => ctx.on(name, fn, options)
        : () => () => {};

      const offCreated = on('agent/created', ({ agent }) => {
        applyMask(agent);
      }, { global: true });
      const offDisposed = on('agent/disposed', ({ agent }) => {
        const dispose = masks.get(agent);
        masks.delete(agent);
        if (dispose !== undefined) {
          try {
            dispose();
          } catch {
            /* ignore */
          }
        }
      }, { global: true });
      // The switch is a `command/run` row in that session's own log, so the mask
      // follows the log rather than a second piece of state. Only `set_tool`
      // refreshes: the panel's periodic `list_json` must not churn restrictions.
      const offSwitch = on('session/event', (_session, event) => {
        if (!event || event.type !== 'command/run') return;
        const data = event.data || {};
        if (data.name !== 'trim_context' || typeof data.args !== 'string') return;
        let parsed;
        try {
          parsed = JSON.parse(data.args);
        } catch {
          return;
        }
        if (!parsed || parsed.action !== 'set_tool') return;
        refreshAll();
      }, { global: true });

      refreshAll();

      return () => {
        for (const dispose of masks.values()) {
          try {
            dispose();
          } catch {
            /* ignore */
          }
        }
        masks.clear();
        for (const off of [offCreated, offDisposed, offSwitch]) {
          try {
            off();
          } catch {
            /* ignore */
          }
        }
        for (const dispose of registered.values()) {
          try {
            dispose();
          } catch {
            /* ignore */
          }
        }
      };
    });
  });
}

/**
 * The model-facing tools.
 *
 * `trim`, `delete` and `compress` are parameterised by capability, but
 * registered as separate tools: each switch must remove only its own
 * definition from the step's schema.
 *
 * `strip_injected` stays UI-only: clearing a durable carrier removes guidance
 * for the rest of the session, which is a decision about the user's setup, not
 * about context size.
 */
function modelTool(ctx, kind) {
  const cap = CAPABILITY[kind];
  return {
    name: cap.tool,
    description: toolDescription(kind),
    // A registry-ready definition carries RAW JSON Schema here, not the
    // per-property DSL: `defineTool` is what compiles that DSL, and a bundle
    // cannot import it (the profile resolves no `@deepseek-ai/dsh-tools`).
    // `ToolsService.register` projects `parameters` straight onto the wire.
    parameters: toolParameters(kind),
    output: {
      // Raw JSON Schema too — `required` belongs to the OBJECT, not to the
      // property (`defineTool` compiles the DSL form into exactly this).
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: { text: { type: 'string' } },
        required: ['text'],
      },
      render: (_args, value) => [{ type: 'text', text: value.text }],
    },
    async execute(args, exec) {
      return runModelAction(ctx, exec, kind, args);
    },
  };
}

const NOTE_KIND_ENUM = ['text', 'checklist', 'code', 'quote'];
const NOTE_COLOR_ENUM = ['yellow', 'mint', 'blue', 'coral', 'lavender', 'frost'];
const NOTE_STATUS_ENUM = ['todo', 'completed'];

/**
 * The agent-facing note writer. It is deliberately create/update only: there
 * is no delete, archive, restore, purge, folder-change or selection action.
 */
function noteModelTool(ctx, notes) {
  return {
    name: NOTE_TOOL,
    description: '在用户指定的便签文件夹中新建或更新一张 Markdown 便签。'
      + '只支持新建（不传 id）和更新（传已有 id）；不提供删除、归档、恢复或彻底删除功能，也不能修改便签文件夹或当前会话的注入选中集合。'
      + '正文必须是非空 Markdown，最多 8000 字符。更新时未提供的标题、类型、颜色、标签、状态保持原值；新便签默认类型 text、颜色 yellow、状态 todo。'
      + '若便签已在当前会话被选为注入内容，更新后的正文会在下一次模型请求生效。'
      + '默认需要用户在确认卡片上同意才会写入；用户取消或给出意见时不要重复原样提议。',
    parameters: {
      type: 'object',
      properties: {
        id: { type: 'string', description: '更新已有便签时的便签 ID；省略表示新建。' },
        title: { type: 'string', description: '便签标题；新建时省略默认为“未命名便签”，更新时省略保持原值。' },
        content: { type: 'string', description: 'Markdown 正文，非空且最多 8000 字符。' },
        kind: { type: 'string', enum: NOTE_KIND_ENUM, description: '便签展示类型：text / checklist / code / quote。' },
        tags: { type: 'array', items: { type: 'string' }, description: '标签列表；提供时替换原标签，最多 30 个。' },
        color: { type: 'string', enum: NOTE_COLOR_ENUM, description: '便签颜色。' },
        status: { type: 'string', enum: NOTE_STATUS_ENUM, description: '便签状态：todo 或 completed。' },
        reason: { type: 'string', description: '给用户看的写便签理由，会显示在确认卡片上。' },
      },
      required: ['content'],
      additionalProperties: false,
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: { text: { type: 'string' } },
        required: ['text'],
      },
      render: (_args, value) => [{ type: 'text', text: value.text }],
    },
    async execute(args, exec) {
      return runNoteAction(ctx, exec, args, notes);
    },
  };
}

async function runNoteAction(ctx, exec, args, notes) {
  const session = exec && exec.agent && exec.agent.session;
  if (!session) throw new Error(`${NOTE_TOOL} 需要一个会话`);
  const mode = toolMode(session, 'note');
  if (mode === MODE_OFF) {
    throw new Error('模型写便签已关闭：请在会话右侧栏「上下文修剪器」的便签注入区域打开开关');
  }
  const plan = await notes.planAgentWrite(args);
  if (mode === MODE_DIRECT) return { text: await notes.commitAgentWrite(plan) };

  const questions = typeof ctx.get === 'function' ? ctx.get('userQuestions') : undefined;
  if (!questions || typeof questions.ask !== 'function') {
    throw new Error('无法弹出确认卡片（本组合没有 userQuestions 服务）：请改用便签页编辑，或在便签注入区域把开关设为「直接写便签」。');
  }
  const answer = await askNoteConfirmation(questions, exec, plan, args.reason);
  if (answer.kind === 'feedback') {
    return {
      text: `用户没有确认，并给出了意见（本次未写入）：${answer.text}\n请按这条意见重新判断；不要重复原样提议。`,
    };
  }
  if (answer.kind === 'timeout') return { text: '用户没有在 10 分钟内确认，本次写便签已放弃。' };
  if (answer.kind !== 'confirm') return { text: '用户取消了本次写便签，未做任何修改。' };
  return { text: await notes.commitAgentWrite(plan) };
}

function noteDetail(plan, reason) {
  const lines = [];
  if (typeof reason === 'string' && reason.trim() !== '') lines.push(`理由：${clip(reason, 600)}`, '');
  const action = plan.action === 'update' ? '更新便签' : '新建便签';
  lines.push(`建议${action}：《${plan.note.title || '未命名便签'}》`);
  lines.push(`ID：${plan.id} · 类型：${plan.note.kind} · 状态：${plan.note.status} · 颜色：${plan.note.color}`);
  if (Array.isArray(plan.note.tags) && plan.note.tags.length > 0) lines.push(`标签：${plan.note.tags.join('、')}`);
  lines.push('', `正文预览（${plan.note.body.length} 字符）：`);
  lines.push(clip(plan.note.body, 1200));
  lines.push('');
  lines.push(plan.action === 'update'
    ? '确认后：更新对应 Markdown 文件；如果该便签已被会话选为注入内容，下一次模型请求会使用新正文。'
    : '确认后：在便签文件夹中新写一个 Markdown 文件；不会自动加入注入选中。');
  lines.push('本工具不会删除便签，也不会把便签移入或移出垃圾桶。');
  return lines.join('\n');
}

async function askNoteConfirmation(questions, exec, plan, reason) {
  const confirm = plan.action === 'update' ? '确认更新便签' : '确认新建便签';
  const question = {
    id: `note-${plan.action === 'update' ? plan.id : 'new'}-${Date.now()}`,
    header: '确认写便签',
    question: `按建议${plan.action === 'update' ? '更新' : '新建'}便签《${plan.note.title || '未命名便签'}》？`,
    detail: noteDetail(plan, reason),
    options: [
      { label: confirm, description: plan.action === 'update' ? '更新对应的 Markdown 便签文件' : '在便签文件夹中新写一个 Markdown 文件' },
      { label: '取消', description: '不做任何修改' },
    ],
  };
  return askQuestionCard(questions, exec, question, confirm, '写便签');
}

/** What each tool promises. The two differ in what they take away. */
function toolDescription(kind) {
  if (kind === 'delete') {
    return '查看本会话的问答轮次，并把某些整轮问答（提问与回答一起）从模型上下文中移除，'
      + '只留一行占位说明。只能作用于已经结束的轮次；删除后这些内容不再出现在后续请求里，'
      + '且不可撤销。先用 action=list 取得可删除的轮次号。'
      + '默认需要用户在确认卡片上同意才会写入；用户取消或跳过时不要重复提议同一组轮次。';
  }
  if (kind === 'compress') {
    return '查看本会话的问答轮次，并把 from..to 连续若干轮（含端点，允许 from=to）'
      + '从模型上下文中移除，只留下你提供的一段摘要（插入为 user 检查点）。'
      + '摘要必须非空、不超过 4000 字，且替换后的内容必须比原文更短；只能作用于已结束的轮次。'
      + '先用 action=list 取得可压缩的轮次号；默认需要用户在确认卡片上同意才会写入，'
      + '用户取消或跳过时不要重复提议同一范围。';
  }
  return '查看本会话的问答轮次，并把某几轮中间的 tool 调用与结果从模型上下文中折叠掉，'
    + '只保留提问与最终回答。只能作用于已经结束的轮次；折叠后这些内容不再出现在后续请求里。'
    + '先用 action=list 取得轮次号。默认需要用户在确认卡片上同意才会写入；'
    + '用户取消或跳过时不要重复提议同一组轮次。';
}

/** The schema of one tool. Both share every parameter; only the verbs differ. */
function toolParameters(kind) {
  const cap = CAPABILITY[kind];
  if (kind === 'compress') {
    return {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['list', cap.action],
          description: 'list：列出当前可压缩的轮次；compress：把 from..to 轮压缩成一段摘要。',
        },
        from: {
          type: 'integer',
          description: 'compress 的起始轮次号（含），取自 list 返回的 turn。',
        },
        to: {
          type: 'integer',
          description: 'compress 的结束轮次号（含），取自 list 返回的 turn；不能落在最近 2 轮保护区。',
        },
        summary: {
          type: 'string',
          description: '要写入上下文的摘要正文；非空、不超过 4000 字且替换后必须短于原文。',
        },
        reason: {
          type: 'string',
          description: '给用户看的压缩理由，会显示在确认卡片上。写清为什么这几轮可以只留摘要。',
        },
        dryRun: { type: 'boolean', description: 'true 时只返回计划（含 token 估算），不写入、不弹窗。' },
      },
      required: ['action'],
    };
  }
  const effect = kind === 'delete' ? '删除给定的整轮问答。' : '折叠给定的轮次。';
  return {
    type: 'object',
    properties: {
      action: {
        type: 'string',
        enum: ['list', cap.action],
        description: `list：列出当前可${cap.noun}的轮次；${cap.action}：${effect}`,
      },
      turn: { type: 'integer', description: `${cap.action} 单轮时的轮次号，取自 list 返回的 turn。` },
      turns: {
        type: 'array',
        items: { type: 'integer' },
        description: `${cap.action} 多轮时的轮次号列表，一次确认、逐条执行。`,
      },
      userSeq: { type: 'integer', description: 'turn 不唯一时用它精确定位同一轮。' },
      reason: {
        type: 'string',
        description: kind === 'delete'
          ? '给用户看的删除理由，会显示在确认卡片上。写清为什么这轮问答可以整段丢掉。'
          : '给用户看的修剪理由，会显示在确认卡片上。写清为什么这几轮的过程可以丢。',
      },
      dryRun: { type: 'boolean', description: 'true 时只返回计划（含 token 估算），不写入、不弹窗。' },
    },
    required: ['action'],
  };
}

/**
 * The shared body of both tools.
 *
 * Everything that could write is behind `mode`: `direct` writes now, `ask`
 * shows the card, `off` refuses (the step may already have been assembled when
 * the switch moved). The plan is always recomputed against the current surface.
 */
async function runModelAction(ctx, exec, kind, args) {
  const cap = CAPABILITY[kind];
  const session = exec && exec.agent && exec.agent.session;
  if (!session) throw new Error(`${cap.tool} 需要一个会话`);
  const mode = toolMode(session, kind);
  if (mode === MODE_OFF) {
    throw new Error(`模型自主${cap.noun}已关闭：请在「上下文修剪器」面板顶部打开开关`);
  }
  if (kind === 'compress') return runCompressAction(ctx, exec, args, mode, session);
  if (args.action === 'list') return { text: modelTurnList(session, kind) };
  if (args.action !== cap.action) {
    throw new Error(`未知 action：${String(args.action)}（可用 list / ${cap.action}）`);
  }

  const targets = modelTargets(args);
  if (targets.length === 0) throw new Error(`${cap.action} 需要 turn 或 turns（先用 list 取得轮次号）`);

  const plan = modelPlan(ctx, session, targets, kind);
  if (plan.error) throw new Error(plan.error);
  if (args.dryRun === true) return { text: modelPlanText(plan, kind) };

  if (mode === MODE_DIRECT) return { text: modelApply(ctx, session, plan, kind) };

  const questions = typeof ctx.get === 'function' ? ctx.get('userQuestions') : undefined;
  if (!questions || typeof questions.ask !== 'function') {
    throw new Error(
      `无法弹出确认卡片（本组合没有 userQuestions 服务）：请改用面板${cap.noun}，`
      + `或在面板把开关设为「直接${cap.noun}」。`,
    );
  }
  const answer = await askConfirmation(questions, exec, plan, args.reason, kind);
  if (answer.kind === 'feedback') {
    return {
      text: `用户没有确认，并给出了意见（本次未做任何修改）：${answer.text}\n`
        + '请按这条意见重新判断；不要重复提议同一组轮次。',
    };
  }
  if (answer.kind === 'timeout') return { text: `用户没有在 10 分钟内确认，本次${cap.noun}已放弃。` };
  if (answer.kind !== 'confirm') return { text: `用户取消了本次${cap.noun}，未做任何修改。` };
  return { text: modelApply(ctx, session, plan, kind) };
}

/** `turn` / `turns` / `userSeq` → the target list `findTurn` understands. */
function modelTargets(args) {
  const targets = [];
  if (Array.isArray(args.turns)) {
    for (const turn of args.turns) {
      if (Number.isSafeInteger(turn)) targets.push({ turn });
    }
  }
  if (Number.isSafeInteger(args.turn)) targets.push({ turn: args.turn });
  if (targets.length === 0 && Number.isSafeInteger(args.userSeq)) targets.push({ userSeq: args.userSeq });
  return targets;
}

/**
 * Resolve and price a proposal WITHOUT writing anything.
 *
 * Every target is planned against the current surface, so an impossible
 * proposal is refused before the user is asked. The retention floor is checked
 * here as well as in `list`: `turn` is model-supplied and may name a protected
 * turn the list never offered.
 */
function modelPlan(ctx, session, targets, kind = 'trim') {
  const cap = CAPABILITY[kind];
  const { turns } = describeTurns(session);
  const log = logEvents(session);
  const trims = trimmerIndex(log);
  const plan = surfacePlan(session);
  const blocked = transactionBlocker(log);
  if (blocked) return { error: blocked };
  const lastLabel = lastTurnLabel(turns);
  const seen = new Set();
  const items = [];
  for (const target of targets) {
    const group = findTurn(session, plan.index.nodes, target, log, trims);
    if (!group) {
      return { error: `没有找到第 ${target.turn === undefined ? target.userSeq : target.turn} 轮（可能已被移除或修剪）；先用 list 确认。` };
    }
    if (group.label > lastLabel - MODEL_RECENT_PROTECTED) {
      return { error: `第 ${group.label} 轮属于最近 ${MODEL_RECENT_PROTECTED} 轮，插件保护它不被模型${cap.noun}。` };
    }
    if (seen.has(group.userSeq)) continue;
    seen.add(group.userSeq);
    const planned = cap.plan(session, plan, group, trims);
    if (planned.error) return { error: planned.error };
    const row = turns.find((turn) => turn.turn === group.label) || {};
    items.push({
      group,
      planned,
      tokens: shadowedTokens(ctx, session, planned.shadowed, log),
      facts: turnFacts(log, {
        startSeq: typeof row.startSeq === 'number' ? row.startSeq : -1,
        endSeq: typeof row.endSeq === 'number' ? row.endSeq : -1,
      }),
      q: clip(row.user),
      a: clip(row.assistant),
    });
  }
  return { items };
}

/** The plan as text: used by `dryRun` and as the tool's no-dialog fallback. */
function modelPlanText(plan, kind = 'trim') {
  const cap = CAPABILITY[kind];
  const lines = plan.items.map((item) => {
    const parts = [`第 ${item.group.label} 轮`, `${item.planned.shadowed.length} 个节点`, `约 ${item.tokens} token`];
    if (item.facts.wrote.length > 0) parts.push(`写过 ${item.facts.wrote.join('、')}`);
    return `- ${parts.join(' · ')}`;
  });
  return `计划（未写入，${cap.noun}）：\n${lines.join('\n')}`;
}

/**
 * Human-facing detail for the confirmation card.
 *
 * A delete card shows the question and the answer verbatim-ish: those are
 * exactly what disappears, so the user must see them before agreeing. A trim
 * card shows them too, but its closing line promises they survive.
 */
function modelPlanDetail(plan, reason, kind = 'trim') {
  const cap = CAPABILITY[kind];
  const lines = [];
  if (typeof reason === 'string' && reason.trim() !== '') {
    lines.push(`理由：${clip(reason, 600)}`, '');
  }
  lines.push(`建议${cap.noun}：`);
  for (const item of plan.items) {
    const parts = [`第 ${item.group.label} 轮`, `${item.planned.shadowed.length} 个节点`, `约 ${item.tokens} token`];
    if (item.facts.wrote.length > 0) parts.push(`写过 ${item.facts.wrote.join('、')}`);
    lines.push(`- ${parts.join(' · ')}`);
    if (item.q !== '') lines.push(`  问：${item.q}`);
    if (item.a !== '') lines.push(`  答：${item.a}`);
  }
  lines.push('');
  lines.push(kind === 'delete'
    ? '确认后：这一轮的提问与回答一起从模型上下文中移除，只留一行占位说明。'
    : '确认后：这些工具调用过程不再进入后续请求，提问与最终回答保留。');
  lines.push('此操作不可撤销（日志仍在，但表面不会再展开）。');
  return lines.join('\n');
}

/** A range proposal: resolves both ends and prices the whole span. */
function modelCompressPlan(ctx, session, fromLabel, toLabel, summary) {
  if (fromLabel > toLabel) {
    return { error: `compress 的范围必须满足 from <= to（当前是第 ${fromLabel} 轮 → 第 ${toLabel} 轮）。` };
  }
  const { turns } = describeTurns(session);
  const log = logEvents(session);
  const trims = trimmerIndex(log);
  const plan = surfacePlan(session);
  const blocked = transactionBlocker(log);
  if (blocked) return { error: blocked };
  const from = findTurn(session, plan.index.nodes, { turn: fromLabel }, log, trims);
  if (!from) return { error: `没有找到第 ${fromLabel} 轮（可能已被移除或压缩）；先用 list 确认。` };
  const to = findTurn(session, plan.index.nodes, { turn: toLabel }, log, trims);
  if (!to) return { error: `没有找到第 ${toLabel} 轮（可能已被移除或压缩）；先用 list 确认。` };
  if (from.label > to.label) {
    return { error: `compress 的范围必须满足 from <= to（当前是第 ${from.label} 轮 → 第 ${to.label} 轮）。` };
  }
  const lastLabel = lastTurnLabel(turns);
  const protectedHit = from.label > lastLabel - MODEL_RECENT_PROTECTED
    ? from
    : to.label > lastLabel - MODEL_RECENT_PROTECTED
      ? to
      : null;
  if (protectedHit) {
    return { error: `第 ${protectedHit.label} 轮属于最近 ${MODEL_RECENT_PROTECTED} 轮，插件保护它不被模型压缩。` };
  }
  const planned = planCompress(session, plan, from, to, trims, summary, { log });
  if (planned.error) return { error: planned.error };
  const rows = turns
    .filter((row) => row.label >= from.label && row.label <= to.label
      && !row.removed && !row.compressed)
    .map((row) => ({
      label: row.label,
      user: clip(row.user),
      assistant: clip(row.assistant),
    }));
  return {
    from,
    to,
    planned,
    summary: planned.summary,
    sourceChars: planned.sourceChars,
    summaryChars: planned.summaryChars,
    contentChars: planned.contentChars,
    tokens: shadowedTokens(ctx, session, planned.shadowed, log),
    rows,
  };
}

/** The range plan as text for `dryRun`. */
function modelCompressPlanText(plan) {
  const range = turnRangeText(plan.from.label, plan.to.label);
  return `计划（未写入，压缩）：\n` +
    `- ${range} · ${plan.rows.length} 轮 · ${plan.planned.shadowed.length} 个表面节点 · ` +
    `约 ${plan.tokens} token · 原文约 ${plan.sourceChars} 字符 → 摘要 ${plan.summaryChars} 字符\n` +
    `- 摘要：${clip(plan.summary, 300)}`;
}

/** Human-facing detail for the compress confirmation card. */
function modelCompressDetail(plan, reason) {
  const lines = [];
  if (typeof reason === 'string' && reason.trim() !== '') {
    lines.push(`理由：${clip(reason, 600)}`, '');
  }
  const range = turnRangeText(plan.from.label, plan.to.label);
  lines.push(
    `建议压缩：${range}（${plan.rows.length} 轮 · ${plan.planned.shadowed.length} 个表面节点 · ` +
      `约 ${plan.tokens} token · 原文约 ${plan.sourceChars} 字符 → 摘要 ${plan.summaryChars} 字符）`,
  );
  for (const row of plan.rows) {
    lines.push(`- 第 ${row.label} 轮`);
    if (row.user !== '') lines.push(`  问：${row.user}`);
    if (row.assistant !== '') lines.push(`  答：${row.assistant}`);
  }
  lines.push('');
  lines.push(`摘要（${plan.summaryChars} 字）：`);
  lines.push(clip(plan.summary, 800));
  lines.push('');
  lines.push('确认后：这些轮次的提问、回答与工具过程一起从模型上下文中移除，只保留这段摘要。');
  lines.push('此操作不可撤销（日志仍在，但表面不会再展开）。');
  return lines.join('\n');
}

/**
 * The model-facing compress action.
 *
 * Its own tool and its own third switch: allowing a model to compress does not
 * imply allowing it to delete, and vice versa.
 */
async function runCompressAction(ctx, exec, args, mode, session) {
  if (!args || args.action === 'list') return { text: modelTurnList(session, 'compress') };
  if (args.action !== 'compress') {
    throw new Error(`未知 action：${String(args.action)}（可用 list / compress）`);
  }
  const from = args.from;
  const to = args.to;
  if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to)) {
    throw new Error('compress 需要整数 from 和 to（先用 list 取得轮次号）');
  }
  if (from > to) throw new Error('compress 的范围必须满足 from <= to');
  if (typeof args.summary !== 'string' || args.summary.trim() === '') {
    throw new Error('compress 需要非空的 summary 摘要正文');
  }

  const plan = modelCompressPlan(ctx, session, from, to, args.summary);
  if (plan.error) throw new Error(plan.error);
  if (args.dryRun === true) return { text: modelCompressPlanText(plan) };

  const write = () => compressTurns(session, {
    fromUserSeq: plan.from.userSeq,
    toUserSeq: plan.to.userSeq,
    summary: plan.summary,
  }, {
    ctx,
    commandId: undefined,
    turn: openTurnNumber(logEvents(session)),
    by: BY_MODEL,
  }).text;

  if (mode === MODE_DIRECT) return { text: write() };

  const questions = typeof ctx.get === 'function' ? ctx.get('userQuestions') : undefined;
  if (!questions || typeof questions.ask !== 'function') {
    throw new Error(
      '无法弹出确认卡片（本组合没有 userQuestions 服务）：请改用面板压缩，'
      + '或在面板把开关设为「直接压缩」。',
    );
  }
  const answer = await askCompressConfirmation(questions, exec, plan, args.reason);
  if (answer.kind === 'feedback') {
    return {
      text: `用户没有确认，并给出了意见（本次未做任何修改）：${answer.text}\n`
        + '请按这条意见重新判断；不要重复提议同一范围。',
    };
  }
  if (answer.kind === 'timeout') return { text: '用户没有在 10 分钟内确认，本次压缩已放弃。' };
  if (answer.kind !== 'confirm') return { text: '用户取消了本次压缩，未做任何修改。' };
  return { text: write() };
}

/**
 * Show the proposal as a question card and read the decision.
 *
 * The platform's question card always offers a free-text answer next to the
 * options, which is exactly the three-way choice asked for: an option confirms,
 * an option cancels, and typing anything is feedback the model must re-plan
 * with. A skipped answer arrives as an EMPTY selection with no text — that is
 * treated as cancel, never as consent.
 */
async function askQuestionCard(questions, exec, question, confirm, noun) {
  const controls = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controls.abort();
  }, CONFIRM_TIMEOUT_MS);
  const forward = () => controls.abort();
  if (exec.signal && typeof exec.signal.addEventListener === 'function') {
    exec.signal.addEventListener('abort', forward);
  }
  try {
    const answer = await questions.ask({
      questions: [question],
      ...(exec.agent === undefined ? {} : { agent: exec.agent }),
      signal: controls.signal,
    });
    const item = (answer.answers || []).find((entry) => entry && Array.isArray(entry.selected)) || {};
    const custom = typeof item.custom === 'string' ? item.custom.trim() : '';
    if (custom !== '') return { kind: 'feedback', text: custom };
    if ((item.selected || []).includes(confirm)) return { kind: 'confirm' };
    return { kind: 'cancel' };
  } catch (error) {
    if (timedOut) return { kind: 'timeout' };
    const code = error && error.code;
    if (code === 'DELEGATED_CALLER') {
      throw new Error(`子代理里无法弹出确认卡片：请在主会话里${noun}，或把开关设为「直接${noun}」。`);
    }
    if (code === 'NO_PROVIDER') {
      throw new Error(`没有可用的确认界面（没有客户端接收提问）：请用面板${noun}。`);
    }
    if (code === 'ASK_ABORTED') return { kind: 'cancel' };
    throw error;
  } finally {
    clearTimeout(timer);
    if (exec.signal && typeof exec.signal.removeEventListener === 'function') {
      exec.signal.removeEventListener('abort', forward);
    }
  }
}

async function askConfirmation(questions, exec, plan, reason, kind = 'trim') {
  const cap = CAPABILITY[kind];
  const confirm = `确认${cap.noun}`;
  const labels = plan.items.map((item) => item.group.label).join('、');
  const question = {
    id: `${cap.action}-${plan.items.map((item) => item.group.userSeq).join('-')}`,
    header: `确认${cap.noun}`,
    question: kind === 'delete'
      ? `按建议删除第 ${labels} 轮的问答？`
      : `按建议修剪第 ${labels} 轮的上下文？`,
    detail: modelPlanDetail(plan, reason, kind),
    options: [
      {
        label: confirm,
        description: kind === 'delete'
          ? '写入压缩事务；这一轮的提问与回答都不再进入后续请求'
          : '写入压缩事务；这些工具过程不再进入后续请求',
      },
      { label: '取消', description: '不做任何修改' },
    ],
  };
  return askQuestionCard(questions, exec, question, confirm, cap.noun);
}

async function askCompressConfirmation(questions, exec, plan, reason) {
  const confirm = '确认压缩';
  const range = turnRangeText(plan.from.label, plan.to.label);
  const question = {
    id: `compress-${plan.from.userSeq}-${plan.to.userSeq}`,
    header: '确认压缩',
    question: `按建议把${range}压缩为摘要？`,
    detail: modelCompressDetail(plan, reason),
    options: [
      { label: confirm, description: '写入压缩事务；这些轮次只保留一段摘要' },
      { label: '取消', description: '不做任何修改' },
    ],
  };
  return askQuestionCard(questions, exec, question, confirm, '压缩');
}

/**
 * Write the planned transactions, one atomic batch each.
 *
 * Both writers re-plan against the CURRENT surface for every target, which is
 * what makes a confirmation taken minutes ago safe: if the target moved or a
 * bracket opened while the card was up, that target fails and says why instead
 * of writing a span computed from a stale surface.
 */
function modelApply(ctx, session, plan, kind = 'trim') {
  const write = kind === 'delete' ? deleteTurn : trimTools;
  const results = [];
  for (const item of plan.items) {
    const log = logEvents(session);
    const result = write(session, { userSeq: item.group.userSeq }, {
      ctx,
      commandId: undefined,
      turn: openTurnNumber(log),
      by: BY_MODEL,
    });
    results.push(result.kind === 'success' ? result.text : `第 ${item.group.label} 轮失败：${result.text}`);
  }
  return results.join('\n');
}
