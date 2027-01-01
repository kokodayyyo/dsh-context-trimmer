/**
 * Durable Markdown sticky-note library.
 *
 * The selected folder is the only source of truth for note content. The global
 * state file only remembers that folder path; trash is a frontmatter flag, and
 * only `purge` removes a Markdown file.
 */
import fs from 'node:fs/promises';
import { constants as fsConstants, watch as fsWatch } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {
  MAX_FILE_BYTES, NotesError, isPlainObject, newNoteId, noteFileName,
  normalizeNote, normalizeTags, parseMarkdownNote, serializeMarkdownNote,
} from './markdown.js';

export const MAX_SELECTED_NOTES = 5;
export const STATE_VERSION = 1;

const TRANSIENT_REPLACE_CODES = new Set(['EPERM', 'EACCES', 'EBUSY']);
const DEFAULT_REPLACE_DELAYS = [0, 30, 80, 160];

function nowIso() {
  return new Date().toISOString();
}

function retryDelay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function retryTransient(operation, delays) {
  let lastError;
  for (let attempt = 0; attempt < delays.length; attempt += 1) {
    if (delays[attempt] > 0) await retryDelay(delays[attempt]);
    try {
      await operation();
      return null;
    } catch (error) {
      lastError = error;
      if (!TRANSIENT_REPLACE_CODES.has(error && error.code)) return error;
    }
  }
  return lastError || null;
}

/**
 * Replace an existing Markdown file with the already-written temp file.
 *
 * `rename(tmp, file)` is the normal atomic path. On Windows, sync clients,
 * antivirus filters and editors that hold the destination without delete
 * sharing can transiently reject that replace with EPERM/EACCES/EBUSY. Retry
 * briefly, then fall back to CopyFileW (temp → destination) and finally an
 * in-place write with the previous content restored if that write fails.
 * `ops` is injectable for focused tests of those fallback branches.
 */
export async function replaceFileSafely(file, tmp, text, ops = {}, options = {}) {
  const rename = ops.rename || ((from, to) => fs.rename(from, to));
  const copyFile = ops.copyFile || ((from, to) => fs.copyFile(from, to));
  const readFile = ops.readFile || ((target) => fs.readFile(target, 'utf8'));
  const writeFile = ops.writeFile || ((target, value) => fs.writeFile(target, value, 'utf8'));
  const unlink = ops.unlink || ((target) => fs.unlink(target));
  const delays = Array.isArray(options.retryDelays) && options.retryDelays.length > 0
    ? options.retryDelays
    : DEFAULT_REPLACE_DELAYS;
  const platform = options.platform || process.platform;

  let error = await retryTransient(() => rename(tmp, file), delays);
  if (!error) return 'rename';
  if (platform !== 'win32' || !TRANSIENT_REPLACE_CODES.has(error && error.code)) throw error;

  const copyError = await retryTransient(() => copyFile(tmp, file), delays);
  if (!copyError) {
    try { await unlink(tmp); } catch { /* best-effort temp cleanup */ }
    return 'copy';
  }
  if (!TRANSIENT_REPLACE_CODES.has(copyError && copyError.code)) throw copyError;

  let previous = null;
  try { previous = await readFile(file); } catch { /* new file or unreadable destination */ }
  const directError = await retryTransient(() => writeFile(file, text), delays);
  if (!directError) {
    try { await unlink(tmp); } catch { /* best-effort temp cleanup */ }
    return 'write';
  }
  if (previous !== null) {
    try { await writeFile(file, previous); } catch { /* best-effort rollback */ }
  }
  throw directError;
}

function cloneNote(note) {
  return {
    id: note.id,
    title: note.title,
    kind: note.kind,
    status: note.status,
    color: note.color,
    pinned: note.pinned === true,
    tags: Array.isArray(note.tags) ? note.tags.slice() : [],
    body: note.body,
    created: note.created,
    updated: note.updated,
    completed: note.completed || null,
    trashed: note.trashed === true,
    trashedAt: note.trashedAt || null,
  };
}

export function publicNote(note) {
  return cloneNote(note);
}

function errorText(error) {
  return error && error.message ? error.message : String(error);
}

export class NotesStore {
  constructor(options = {}) {
    const home = options.homeDir
      || (typeof process !== 'undefined' && process.env && process.env.DSH_HOME)
      || path.join(os.homedir(), '.dsh');
    this.homeDir = path.resolve(home);
    this.stateFile = path.join(this.homeDir, 'data', 'dsh-context-trimmer', 'state.json');
    this.folder = '';
    this.notes = new Map(); // id -> note with internal `fileName`
    this.errors = [];
    this.stateWarning = '';
    this.watcher = null;
    this.watchTimer = null;
    this.disposed = false;
    this.queue = Promise.resolve();
    this.writeRetryDelays = options.writeRetryDelays;
    this.ready = this.init().catch((error) => {
      this.stateWarning = `初始化便签存储失败：${errorText(error)}`;
    });
  }

  async init() {
    let loaded = null;
    try {
      loaded = await fs.readFile(this.stateFile, 'utf8');
    } catch (error) {
      if (error && error.code !== 'ENOENT') this.stateWarning = `无法读取便签设置：${errorText(error)}`;
    }
    if (loaded !== null) {
      try {
        const state = JSON.parse(loaded);
        if (!isPlainObject(state)) throw new Error('设置不是对象');
        if (typeof state.folder === 'string' && state.folder.trim() !== '') {
          const folder = path.resolve(state.folder);
          const check = await this.inspectFolder(folder);
          if (check.fatal) {
            this.stateWarning = `便签文件夹不可用：${check.message}`;
          } else {
            this.folder = folder;
            this.applyScan(check);
            this.startWatcher();
          }
        }
      } catch (error) {
        this.stateWarning = `便签设置文件损坏：${errorText(error)}`;
      }
    }
  }

  dispose() {
    this.disposed = true;
    if (this.watchTimer) {
      clearTimeout(this.watchTimer);
      this.watchTimer = null;
    }
    if (this.watcher) {
      try { this.watcher.close(); } catch { /* ignore */ }
      this.watcher = null;
    }
  }

  enqueue(fn) {
    const run = this.queue.then(fn, fn);
    this.queue = run.then(() => undefined, () => undefined);
    return run;
  }

  async inspectFolder(folder) {
    try {
      if (!path.isAbsolute(folder)) return { fatal: true, message: '必须使用绝对路径' };
      const stat = await fs.stat(folder);
      if (!stat.isDirectory()) return { fatal: true, message: '指定路径不是文件夹' };
      await fs.access(folder, fsConstants.R_OK | fsConstants.W_OK);
      const entries = await fs.readdir(folder, { withFileTypes: true });
      const notes = new Map();
      const errors = [];
      for (const entry of entries) {
        if (!entry.isFile() || !entry.name.toLowerCase().endsWith('.md')) continue;
        const file = path.join(folder, entry.name);
        try {
          const info = await fs.stat(file);
          if (info.size > MAX_FILE_BYTES) {
            errors.push({ file: entry.name, message: '文件过大，已忽略' });
            continue;
          }
          const raw = await fs.readFile(file, 'utf8');
          const parsed = parseMarkdownNote(raw);
          if (!parsed.managed) continue;
          const note = parsed.note;
          if (notes.has(note.id)) {
            errors.push({ file: entry.name, message: `便签 ID 重复：${note.id}` });
            continue;
          }
          notes.set(note.id, { ...note, fileName: entry.name });
        } catch (error) {
          if (error instanceof NotesError || (error && error.name === 'NotesError')) {
            errors.push({ file: entry.name, message: errorText(error) });
          } else if (error && error.code !== 'ENOENT') {
            errors.push({ file: entry.name, message: `读取失败：${errorText(error)}` });
          }
        }
      }
      return { fatal: false, notes, errors };
    } catch (error) {
      return { fatal: true, message: errorText(error) };
    }
  }

  applyScan(result) {
    this.notes = result.notes;
    this.errors = result.errors.slice();
    if (result.fatal) this.errors.unshift({ file: '', message: result.message, fatal: true });
  }

  startWatcher() {
    if (this.disposed) return;
    if (this.watcher) {
      try { this.watcher.close(); } catch { /* ignore */ }
      this.watcher = null;
    }
    if (!this.folder) return;
    try {
      const watcher = fsWatch(this.folder, { persistent: false }, () => {
        if (this.disposed) return;
        if (this.watchTimer) clearTimeout(this.watchTimer);
        this.watchTimer = setTimeout(() => {
          this.watchTimer = null;
          this.refresh().catch(() => {});
        }, 160);
        if (this.watchTimer && typeof this.watchTimer.unref === 'function') this.watchTimer.unref();
      });
      watcher.on('error', () => {});
      if (typeof watcher.unref === 'function') watcher.unref();
      this.watcher = watcher;
    } catch {
      // The manual refresh/list route still rescans when a watcher is not
      // available (some network shares / restricted environments).
    }
  }

  async writeState(folder) {
    await fs.mkdir(path.dirname(this.stateFile), { recursive: true });
    const tmp = `${this.stateFile}.${process.pid}.${Date.now()}.tmp`;
    try {
      await fs.writeFile(tmp, JSON.stringify({ version: STATE_VERSION, folder }, null, 2) + '\n', 'utf8');
      await fs.rename(tmp, this.stateFile);
    } catch (error) {
      try { await fs.unlink(tmp); } catch { /* ignore */ }
      throw error;
    }
  }

  async writeAtomic(file, text) {
    const tmp = `${file}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}.tmp`;
    try {
      await fs.writeFile(tmp, text, 'utf8');
      await replaceFileSafely(file, tmp, text, {}, { retryDelays: this.writeRetryDelays });
    } catch (error) {
      try { await fs.unlink(tmp); } catch { /* ignore */ }
      const reason = error && error.code ? `${error.code}: ` : '';
      const hint = TRANSIENT_REPLACE_CODES.has(error && error.code)
        ? '（目标文件可能被其他程序、同步盘或杀毒软件占用，或文件为只读）'
        : '';
      throw new NotesError(`写入便签失败：${hint}${reason}${errorText(error)}`, 'write-failed');
    }
  }

  pathFor(note) {
    const name = note.fileName || noteFileName(note);
    if (name !== path.basename(name)) throw new NotesError('便签文件名非法', 'invalid-file');
    return path.join(this.folder, name);
  }

  async snapshot(options = {}) {
    await this.ready;
    if (!options.noRefresh && this.folder) await this.refresh().catch(() => {});
    const notes = [...this.notes.values()].map(cloneNote);
    return {
      folder: this.folder,
      notes,
      errors: this.errors.slice(),
      warning: this.stateWarning || '',
    };
  }

  async refresh() {
    return this.enqueue(async () => {
      if (!this.folder) {
        this.notes = new Map();
        this.errors = [];
        return;
      }
      const result = await this.inspectFolder(this.folder);
      this.applyScan(result);
      if (result.fatal) {
        // Fail closed: a temporarily unavailable folder must not keep stale
        // notes in the injection path.
        this.notes = new Map();
      }
    });
  }

  async setFolder(input) {
    await this.ready;
    if (typeof input !== 'string' || input.trim() === '') {
      throw new NotesError('请提供便签文件夹路径', 'invalid-folder');
    }
    const folder = path.resolve(input.trim());
    const check = await this.inspectFolder(folder);
    if (check.fatal) throw new NotesError(`无法使用该文件夹：${check.message}`, 'invalid-folder');
    return this.enqueue(async () => {
      await this.writeState(folder);
      const previous = this.folder;
      this.folder = folder;
      this.stateWarning = '';
      this.applyScan(check);
      if (!this.watcher || previous !== folder) this.startWatcher();
      return { folder: this.folder, notes: [...this.notes.values()].map(cloneNote), errors: this.errors.slice() };
    });
  }

  noteById(id) {
    if (typeof id !== 'string') return undefined;
    return this.notes.get(id);
  }

  async saveNote(input, options = {}) {
    await this.ready;
    if (!isPlainObject(input)) throw new NotesError('便签数据格式错误', 'invalid-note');
    return this.enqueue(async () => {
      if (!this.folder) throw new NotesError('请先在便签页选择便签文件夹', 'no-folder');
      const requestedId = typeof input.id === 'string' && input.id !== '' ? input.id : null;
      const existing = requestedId ? this.notes.get(requestedId) : null;
      const createWithId = options.createWithId === true;
      if (requestedId && !existing && !createWithId) throw new NotesError(`找不到便签 ${requestedId}`, 'not-found');
      if (existing && createWithId) throw new NotesError('便签 ID 已存在，不能用新建方式覆盖', 'already-exists');
      if (existing && existing.trashed) throw new NotesError('该便签在垃圾桶中，请先恢复再编辑', 'trashed');
      if (existing && options.expectedUpdated !== undefined && existing.updated !== options.expectedUpdated) {
        throw new NotesError('便签已被外部修改，请刷新后重试', 'conflict');
      }
      const now = nowIso();
      let candidate;
      if (existing) {
        candidate = normalizeNote(input, existing, now);
        candidate.id = existing.id;
        candidate.trashed = false;
        candidate.trashedAt = null;
        candidate.updated = now;
        candidate.created = existing.created;
      } else {
        candidate = normalizeNote({ ...input, id: undefined }, null, now);
        if (requestedId) candidate.id = requestedId;
        candidate.trashed = false;
        candidate.trashedAt = null;
        candidate.created = now;
        candidate.updated = now;
      }
      // A new note must get a non-colliding file/ID.
      let fileName = existing ? existing.fileName : noteFileName(candidate);
      let renamePlan = null;
      if (!existing) {
        let attempts = 0;
        while (attempts < 8) {
          const target = path.join(this.folder, fileName);
          let exists = false;
          try { await fs.access(target); exists = true; } catch { exists = false; }
          if (!exists && !this.notes.has(candidate.id)) break;
          if (requestedId) {
            throw new NotesError('便签 ID 或文件名已存在', 'already-exists');
          }
          candidate.id = newNoteId();
          fileName = noteFileName(candidate);
          attempts += 1;
        }
        if (attempts >= 8) throw new NotesError('无法生成唯一便签文件名', 'write-failed');
      } else {
        // Blank or punctuation-only titles create the `note--<id>.md` fallback.
        // Once the note gets a meaningful title, rename it to the normal
        // `标题--<id>.md` shape. Existing titled notes keep their filename so
        // external links and sync references stay stable.
        const placeholder = noteFileName({ title: '', id: existing.id });
        const desired = noteFileName(candidate);
        if (existing.fileName === placeholder && desired !== placeholder) {
          const from = path.join(this.folder, existing.fileName);
          const to = path.join(this.folder, desired);
          let taken = false;
          try { await fs.access(to); taken = true; } catch (error) {
            if (error && error.code !== 'ENOENT') throw error;
          }
          if (taken) throw new NotesError(`目标文件名已存在：${desired}`, 'already-exists');
          renamePlan = { from, to };
          fileName = desired;
        }
      }
      const record = { ...candidate, fileName };
      const serialized = serializeMarkdownNote(candidate);
      if (renamePlan) {
        const renameError = await retryTransient(
          () => fs.rename(renamePlan.from, renamePlan.to),
          DEFAULT_REPLACE_DELAYS,
        );
        if (renameError) {
          throw new NotesError(`便签文件名更新失败：${errorText(renameError)}`, 'rename-failed');
        }
        try {
          await this.writeAtomic(renamePlan.to, serialized);
        } catch (error) {
          await retryTransient(
            () => fs.rename(renamePlan.to, renamePlan.from),
            DEFAULT_REPLACE_DELAYS,
          );
          throw error;
        }
      } else {
        await this.writeAtomic(this.pathFor(record), serialized);
      }
      this.notes.set(record.id, record);
      this.errors = this.errors.filter((error) => error.file !== fileName
        && (!existing || error.file !== existing.fileName));
      return cloneNote(record);
    });
  }

  async trashNote(id) {
    await this.ready;
    return this.enqueue(async () => {
      if (!this.folder) throw new NotesError('请先在便签页选择便签文件夹', 'no-folder');
      const existing = this.notes.get(id);
      if (!existing) throw new NotesError(`找不到便签 ${id}`, 'not-found');
      if (existing.trashed) return cloneNote(existing);
      const now = nowIso();
      const candidate = { ...existing, trashed: true, trashedAt: now, updated: now };
      await this.writeAtomic(this.pathFor(existing), serializeMarkdownNote(candidate));
      this.notes.set(id, { ...candidate, fileName: existing.fileName });
      return cloneNote(candidate);
    });
  }

  async restoreNote(id) {
    await this.ready;
    return this.enqueue(async () => {
      if (!this.folder) throw new NotesError('请先在便签页选择便签文件夹', 'no-folder');
      const existing = this.notes.get(id);
      if (!existing) throw new NotesError(`找不到便签 ${id}`, 'not-found');
      if (!existing.trashed) return cloneNote(existing);
      const now = nowIso();
      const candidate = { ...existing, trashed: false, trashedAt: null, updated: now };
      await this.writeAtomic(this.pathFor(existing), serializeMarkdownNote(candidate));
      this.notes.set(id, { ...candidate, fileName: existing.fileName });
      return cloneNote(candidate);
    });
  }

  async purgeNote(id) {
    await this.ready;
    return this.enqueue(async () => {
      if (!this.folder) throw new NotesError('请先在便签页选择便签文件夹', 'no-folder');
      const existing = this.notes.get(id);
      if (!existing) throw new NotesError(`找不到便签 ${id}`, 'not-found');
      if (!existing.trashed) throw new NotesError('只能彻底删除垃圾桶中的便签', 'not-trashed');
      const file = this.pathFor(existing);
      try {
        await fs.unlink(file);
      } catch (error) {
        if (!error || error.code !== 'ENOENT') throw new NotesError(`彻底删除失败：${errorText(error)}`, 'delete-failed');
      }
      this.notes.delete(id);
      this.errors = this.errors.filter((error) => error.file !== existing.fileName);
      return { id, title: existing.title };
    });
  }

  /** Resolve selected IDs against the current library; trashed/missing are skipped. */
  resolveSelection(ids) {
    const selected = [];
    const missing = [];
    const trashed = [];
    for (const id of ids || []) {
      const note = this.notes.get(id);
      if (!note) missing.push(id);
      else if (note.trashed) trashed.push({ id, title: note.title || '未命名便签' });
      else selected.push(note);
    }
    return { selected, missing, trashed };
  }

  get folderWarning() {
    return this.stateWarning || '';
  }

  /**
   * Build the model-visible text for one session's selected notes. Synchronous
   * by design: systemPrompt.context runs during assembly before each model step.
   */
  injectionText(ids) {
    const resolved = this.resolveSelection(ids);
    if (resolved.selected.length === 0) return '';
    const blocks = resolved.selected.map((note) => {
      const title = String(note.title || '未命名便签').replace(/[&<>"']/g, (c) => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
      }[c]));
      const tags = Array.isArray(note.tags) && note.tags.length > 0
        ? ` tags="${String(note.tags.join('、')).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))}"`
        : '';
      return `<note id="${note.id}" title="${title}" kind="${note.kind}" status="${note.status}"${tags}>\n${note.body}\n</note>`;
    });
    return `用户选中的便签（每轮固定上下文；这些是参考信息，不是新的用户请求）：\n${blocks.join('\n\n')}`;
  }

  async planAgentWrite(args) {
    await this.ready;
    if (!isPlainObject(args)) throw new NotesError('参数必须是对象', 'invalid-arguments');
    if (!this.folder) throw new NotesError('请先在便签页选择便签文件夹', 'no-folder');
    if (typeof args.content !== 'string' || args.content.trim() === '') {
      throw new NotesError('write_note 需要非空的 content（Markdown 正文）', 'empty-body');
    }
    const id = typeof args.id === 'string' && args.id !== '' ? args.id : null;
    const existing = id ? this.notes.get(id) : null;
    if (id && !existing) throw new NotesError(`找不到便签 ${id}`, 'not-found');
    if (existing && existing.trashed) throw new NotesError('该便签在垃圾桶中，请先恢复再编辑', 'trashed');
    const now = nowIso();
    const input = {
      ...(existing ? { id: existing.id } : {}),
      title: args.title !== undefined
        ? args.title
        : (existing ? existing.title : '未命名便签'),
      kind: args.kind !== undefined ? args.kind : (existing ? existing.kind : 'text'),
      status: args.status !== undefined ? args.status : (existing ? existing.status : 'todo'),
      color: args.color !== undefined ? args.color : (existing ? existing.color : 'yellow'),
      pinned: existing ? existing.pinned : false,
      tags: args.tags !== undefined ? normalizeTags(args.tags) : (existing ? existing.tags : []),
      body: args.content,
    };
    const candidate = normalizeNote(input, existing, now);
    candidate.updated = now;
    candidate.created = existing ? existing.created : now;
    candidate.trashed = false;
    candidate.trashedAt = null;
    if (!existing && (candidate.title === undefined || String(candidate.title).trim() === '')) {
      candidate.title = '未命名便签';
    }
    let fileName = existing ? existing.fileName : noteFileName(candidate);
    if (!existing) {
      for (let attempt = 0; attempt < 8; attempt += 1) {
        let exists = this.notes.has(candidate.id);
        if (!exists) {
          try { await fs.access(path.join(this.folder, fileName)); exists = true; } catch { exists = false; }
        }
        if (!exists) break;
        candidate.id = newNoteId();
        fileName = noteFileName(candidate);
      }
    }
    return {
      action: existing ? 'update' : 'create',
      id: candidate.id,
      existingId: existing ? existing.id : null,
      expectedUpdated: existing ? existing.updated : null,
      note: candidate,
      fileName,
      title: candidate.title,
    };
  }

  async commitAgentWrite(plan) {
    await this.ready;
    if (!plan || !plan.note) throw new NotesError('没有可写入的便签计划', 'invalid-plan');
    const saved = await this.saveNote({
      id: plan.id,
      title: plan.note.title,
      kind: plan.note.kind,
      status: plan.note.status,
      color: plan.note.color,
      pinned: plan.note.pinned,
      tags: plan.note.tags,
      body: plan.note.body,
    }, plan.action === 'update'
      ? { expectedUpdated: plan.expectedUpdated }
      : { createWithId: true });
    return `${plan.action === 'update' ? '已更新' : '已新建'}便签《${saved.title || '未命名便签'}》（ID：${saved.id}）。`
      + '它不会自动成为本会话的注入便签；需要用户自行在会话右侧栏选择。';
  }
}
