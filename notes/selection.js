/**
 * Per-session note-selection state.
 *
 * The durable record is a normal `command/run` row appended by executing
 * `/trim_context {"action":"set_notes","ids":[...]}`. A fork copies the event
 * prefix, so reading the projection over ALL events (including inherited ones)
 * makes a child inherit its parent's selection at the fork point. Unlike the
 * model switches, this state deliberately does not use `ownEvents()`.
 */
import { z } from 'zod';
import { MAX_SELECTED_NOTES } from './store.js';

export const NOTE_SELECTION_PROJECTION_KEY = 'contextTrimmerNoteSelection';

const NOTE_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/;

/**
 * Normalize an ids array. Returns null for anything malformed; an empty array
 * is valid and means "inject nothing".
 */
export function normalizeNoteIds(value) {
  if (!Array.isArray(value)) return null;
  if (value.length > MAX_SELECTED_NOTES) return null;
  const seen = new Set();
  const ids = [];
  for (const raw of value) {
    if (typeof raw !== 'string') return null;
    const id = raw.trim();
    if (id === '' || id.length > 80 || !NOTE_ID_RE.test(id)) return null;
    if (seen.has(id)) continue;
    seen.add(id);
    ids.push(id);
  }
  if (ids.length > MAX_SELECTED_NOTES) return null;
  return ids;
}

/**
 * Parse one session event.
 * @returns {string[] | null | undefined} ids for a valid set_notes command,
 *   null for a set_notes command with invalid ids, undefined for unrelated rows.
 */
export function parseSetNotesEvent(event) {
  if (!event || event.type !== 'command/run') return undefined;
  const data = event.data || {};
  if (data.name !== 'trim_context' || typeof data.args !== 'string') return undefined;
  let parsed;
  try {
    parsed = JSON.parse(data.args);
  } catch {
    return undefined;
  }
  if (!parsed || parsed.action !== 'set_notes') return undefined;
  return normalizeNoteIds(parsed.ids);
}

function sameIds(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) if (a[i] !== b[i]) return false;
  return true;
}

/**
 * Host-only DSH session projection. Its transition folds every committed event
 * (including the fork-inherited prefix). `init` intentionally ignores
 * `inheritedEventCount` for that reason.
 */
export const noteSelectionProjection = {
  key: NOTE_SELECTION_PROJECTION_KEY,
  stateVersion: 1,
  stateSchema: z.object({ ids: z.array(z.string()).max(MAX_SELECTED_NOTES) }).strict(),
  init: () => ({ ids: [] }),
  apply(state, event) {
    const ids = parseSetNotesEvent(event);
    if (!Array.isArray(ids)) return state;
    if (sameIds(state.ids, ids)) return state;
    return { ids };
  },
};

/**
 * Prefer the registered DSH projection; fall back to an incremental full-log
 * scan when the service is absent or not registered yet (offline test benches,
 * isolated compositions).
 */
export class NoteSelectionReader {
  constructor() {
    this.projection = null;
    this.cache = new WeakMap();
  }

  attachProjection(handle) {
    this.projection = handle;
    return () => {
      if (this.projection === handle) this.projection = null;
    };
  }

  get(session) {
    if (!session) return [];
    if (this.projection) {
      try {
        const state = this.projection.stateOf(session);
        if (state && Array.isArray(state.ids)) return state.ids.slice();
      } catch {
        // fall through to the raw scan
      }
    }
    return this.scan(session);
  }

  scan(session) {
    if (!session) return [];
    const seq = typeof session.seq === 'number' ? session.seq : null;
    const cached = this.cache.get(session);
    if (cached && cached.seq === seq) return cached.ids.slice();
    let ids = [];
    let events = null;
    if (cached && seq !== null && cached.seq !== null && seq >= cached.seq
      && typeof session.snapshotEvents === 'function') {
      try {
        events = session.snapshotEvents(cached.seq);
        ids = cached.ids.slice();
      } catch {
        events = null;
        ids = [];
      }
    }
    if (events === null) {
      ids = [];
      if (typeof session.snapshotEvents === 'function') {
        try { events = session.snapshotEvents(0); } catch { events = []; }
      } else {
        events = Array.isArray(session.events) ? session.events : [];
      }
    }
    for (const event of events || []) {
      const parsed = parseSetNotesEvent(event);
      if (Array.isArray(parsed)) ids = parsed;
    }
    if (seq !== null) this.cache.set(session, { seq, ids: ids.slice() });
    return ids;
  }
}

export function setNotesSuccessText(ids) {
  if (!ids || ids.length === 0) return '已清空本会话的注入便签；下一次模型请求生效。';
  return `已设置本会话的注入便签（${ids.length}/${MAX_SELECTED_NOTES}）；下一次模型请求生效。`
    + '缺失或处于垃圾桶中的便签会在注入时跳过。';
}
