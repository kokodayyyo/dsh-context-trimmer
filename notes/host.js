/**
 * Host wiring for the notes feature: Markdown store, browser API, per-session
 * selection projection and the forced runtime context. The trimmer's command
 * handler only calls the small facade returned here.
 */
import { NotesError, isPlainObject } from './markdown.js';
import { NotesStore, MAX_SELECTED_NOTES, STATE_VERSION } from './store.js';
import {
  NoteSelectionReader, normalizeNoteIds, noteSelectionProjection, setNotesSuccessText,
} from './selection.js';

export const NOTES_API_PREFIX = '/api/context-trimmer/notes';
export const NOTES_CONTEXT_NAME = 'context-trimmer:notes';
export const NOTES_CONTEXT_ORDER = 300;
export const MAX_API_BODY_BYTES = 256 * 1024;
export const NOTE_TOOL = 'write_note';

function json(value, status = 200) {
  return Response.json(value, { status, headers: { 'cache-control': 'no-store' } });
}

function apiError(error, fallbackStatus = 500) {
  if (error instanceof NotesError || (error && error.name === 'NotesError')) {
    return json({ ok: false, error: { code: error.code || 'notes-error', message: error.message } }, 400);
  }
  if (typeof console !== 'undefined') console.error('[context-trimmer:notes]', error);
  return json({ ok: false, error: { code: 'internal', message: error && error.message ? error.message : '内部错误' } }, fallbackStatus);
}

async function readJsonBody(request) {
  let text;
  try {
    text = await request.text();
  } catch {
    throw new NotesError('无法读取请求内容', 'bad-request');
  }
  if (Buffer.byteLength(text, 'utf8') > MAX_API_BODY_BYTES) {
    throw new NotesError('请求内容过大', 'body-too-large');
  }
  if (text.trim() === '') return {};
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    throw new NotesError('请求不是合法 JSON', 'bad-json');
  }
  if (!isPlainObject(value)) throw new NotesError('请求必须是 JSON 对象', 'bad-request');
  return value;
}

function route(name, handler) {
  return {
    path: `${NOTES_API_PREFIX}/${name}`,
    methods: ['POST'],
    requestBody: 'buffered',
    async fetch(request) {
      try {
        const body = await readJsonBody(request);
        return json({ ok: true, ...(await handler(body)) });
      } catch (error) {
        return apiError(error);
      }
    },
  };
}

export function notesRoutes(store) {
  return [
    route('list', async () => {
      return await store.snapshot();
    }),
    route('save', async (body) => {
      if (!isPlainObject(body.note)) throw new NotesError('缺少 note 对象', 'bad-request');
      const expectedUpdated = typeof body.expectedUpdated === 'string' ? body.expectedUpdated : undefined;
      const note = await store.saveNote(body.note, { expectedUpdated });
      return { note };
    }),
    route('trash', async (body) => {
      if (typeof body.id !== 'string') throw new NotesError('缺少便签 id', 'bad-request');
      const note = await store.trashNote(body.id);
      return { note };
    }),
    route('restore', async (body) => {
      if (typeof body.id !== 'string') throw new NotesError('缺少便签 id', 'bad-request');
      const note = await store.restoreNote(body.id);
      return { note };
    }),
    route('purge', async (body) => {
      if (typeof body.id !== 'string') throw new NotesError('缺少便签 id', 'bad-request');
      const removed = await store.purgeNote(body.id);
      return { removed };
    }),
    route('folder', async (body) => {
      const hasPath = Object.prototype.hasOwnProperty.call(body, 'path');
      if (!hasPath) return await store.snapshot();
      return await store.setFolder(body.path);
    }),
  ];
}

/**
 * Create the notes feature for one Host plugin instance. All optional DSH
 * services are wired with `ctx.inject` so a composition without a browser
 * connection (or without systemPrompt) still loads the trimmer.
 */
export function createNotesFeature(ctx) {
  const store = new NotesStore();
  const selection = new NoteSelectionReader();
  let disposed = false;
  const extraCleanups = [];
  let projectionHandle = null;

  // Registration is asynchronous; reads fall back to the incremental log scan
  // until the projected unit is ready (offline benches never get a projection).
  if (ctx && typeof ctx.inject === 'function') {
    try {
      ctx.inject(['sessionProjections'], async (scope) => {
        if (!scope || !scope.sessionProjections || typeof scope.sessionProjections.register !== 'function') return;
        try {
          const handle = await scope.sessionProjections.register(noteSelectionProjection);
          if (disposed) {
            try { await handle.dispose?.(); } catch { /* ignore */ }
            return;
          }
          projectionHandle = handle;
          if (handle && typeof handle.stateOf === 'function') {
            const detach = selection.attachProjection(handle);
            const cleanup = () => {
              detach();
              projectionHandle = null;
              try {
                const pending = handle.dispose?.();
                if (pending && typeof pending.catch === 'function') pending.catch(() => {});
              } catch { /* ignore */ }
            };
            if (typeof scope.effect === 'function') scope.effect(() => cleanup);
            else extraCleanups.push(cleanup);
          }
        } catch (error) {
          if (typeof console !== 'undefined') console.error('[context-trimmer:notes] projection registration failed', error);
        }
      });
    } catch { /* an offline ctx may have a minimal inject */ }

    try {
      ctx.inject(['systemPrompt'], (scope) => {
        const service = scope && scope.systemPrompt;
        if (!service || typeof service.context !== 'function') return;
        const register = () => service.context({
          name: NOTES_CONTEXT_NAME,
          order: NOTES_CONTEXT_ORDER,
          required: true,
          interpolate: false,
          text: (context) => {
            try {
              const session = context && (context.agent?.session || context.session);
              if (!session) return '';
              return store.injectionText(selection.get(session));
            } catch {
              return '';
            }
          },
        });
        if (typeof scope.effect === 'function') scope.effect(() => register());
        else register();
      });
    } catch { /* ignore */ }

    try {
      ctx.inject(['connection'], (scope) => {
        const fetchService = scope && scope.connection && scope.connection.fetch;
        if (!fetchService || typeof fetchService.register !== 'function') return;
        const registerAll = () => {
          const disposers = [];
          for (const definition of notesRoutes(store)) {
            try {
              const dispose = fetchService.register(definition);
              if (typeof dispose === 'function') disposers.push(dispose);
            } catch (error) {
              if (typeof console !== 'undefined') console.error('[context-trimmer:notes] route registration failed', error);
            }
          }
          return () => {
            for (const dispose of disposers) {
              try { dispose(); } catch { /* ignore */ }
            }
          };
        };
        if (typeof scope.effect === 'function') scope.effect(registerAll);
        else extraCleanups.push(registerAll());
      });
    } catch { /* ignore */ }
  }

  function setSessionNotes(session, payload) {
    const ids = normalizeNoteIds(payload && payload.ids);
    if (ids === null) {
      throw new NotesError(`set_notes 需要 ids 数组：最多 ${MAX_SELECTED_NOTES} 个合法便签 ID`, 'invalid-selection');
    }
    return { ids, text: setNotesSuccessText(ids) };
  }

  function injectionInfo(session) {
    const ids = selection.get(session);
    const rows = ids.map((id) => {
      const note = store.noteById(id);
      return {
        id,
        title: note ? (note.title || '未命名便签') : '',
        trashed: Boolean(note && note.trashed),
        missing: !note,
      };
    });
    return {
      max: MAX_SELECTED_NOTES,
      ids,
      notes: rows,
      folderConfigured: Boolean(store.folder),
      warning: store.stateWarning || '',
    };
  }

  return {
    store,
    selection,
    ready: () => store.ready,
    hasFolder: () => Boolean(store.folder),
    getFolder: () => store.folder,
    setSessionNotes,
    injectionInfo,
    selectionIds: (session) => selection.get(session),
    planAgentWrite: (args) => store.planAgentWrite(args),
    commitAgentWrite: (plan) => store.commitAgentWrite(plan),
    dispose() {
      if (disposed) return;
      disposed = true;
      store.dispose();
      try { selection.attachProjection(null); } catch { /* ignore */ }
      for (const cleanup of extraCleanups.splice(0)) {
        try { cleanup(); } catch { /* ignore */ }
      }
      try {
        const pending = projectionHandle && projectionHandle.dispose?.();
        if (pending && typeof pending.catch === 'function') pending.catch(() => {});
      } catch { /* ignore */ }
      projectionHandle = null;
    },
  };
}

export { NotesError, NotesStore, MAX_SELECTED_NOTES, STATE_VERSION };
