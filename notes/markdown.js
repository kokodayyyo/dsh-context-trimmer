/**
 * Markdown note files for the sticky-notes feature.
 *
 * One note is one `.md` file. The frontmatter is deliberately small and fixed;
 * the body is the canonical Markdown content (checklists, fenced code and
 * blockquotes stay Markdown instead of being mirrored into structured fields).
 */
import * as yaml from 'js-yaml';
import { randomUUID } from 'node:crypto';

export const NOTE_FORMAT_VERSION = 1;
export const MAX_TITLE_CHARS = 200;
export const MAX_BODY_CHARS = 8000;
export const MAX_TAGS = 30;
export const MAX_TAG_CHARS = 40;
export const MAX_NOTE_ID_CHARS = 80;
export const MAX_FILE_BYTES = 1024 * 1024;

export const NOTE_KINDS = ['text', 'checklist', 'code', 'quote'];
export const NOTE_COLORS = ['yellow', 'mint', 'blue', 'coral', 'lavender', 'frost'];
export const NOTE_STATUSES = ['todo', 'completed'];

export class NotesError extends Error {
  constructor(message, code = 'notes-error') {
    super(message);
    this.name = 'NotesError';
    this.code = code;
  }
}

export function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function normalizeLineEndings(value) {
  return String(value === undefined || value === null ? '' : value).replace(/\r\n?/g, '\n');
}

export function newNoteId() {
  return `n-${randomUUID().replace(/-/g, '').slice(0, 12)}`;
}

export function slugifyTitle(title) {
  const slug = String(title || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/g, '');
  return slug || 'note';
}

export function noteFileName(note) {
  return `${slugifyTitle(note.title)}--${note.id}.md`;
}

export function normalizeTags(value) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new NotesError('tags 必须是字符串数组', 'invalid-tags');
  const seen = new Set();
  const tags = [];
  for (const raw of value) {
    if (typeof raw !== 'string') throw new NotesError('tags 必须是字符串数组', 'invalid-tags');
    let tag = raw.trim().replace(/^#+/, '').replace(/\s+/g, ' ');
    if (tag === '') continue;
    if (tag.length > MAX_TAG_CHARS) throw new NotesError(`单个标签不能超过 ${MAX_TAG_CHARS} 个字符`, 'invalid-tags');
    if (seen.has(tag)) continue;
    seen.add(tag);
    tags.push(tag);
    if (tags.length > MAX_TAGS) throw new NotesError(`标签不能超过 ${MAX_TAGS} 个`, 'invalid-tags');
  }
  return tags;
}

function normalizeKind(value, fallback) {
  if (value === undefined || value === null || value === '') return fallback;
  if (!NOTE_KINDS.includes(value)) throw new NotesError(`未知便签类型：${String(value)}`, 'invalid-kind');
  return value;
}

function normalizeStatus(value, fallback) {
  if (value === undefined || value === null || value === '') return fallback;
  if (!NOTE_STATUSES.includes(value)) throw new NotesError(`未知便签状态：${String(value)}`, 'invalid-status');
  return value;
}

function normalizeColor(value, fallback) {
  if (value === undefined || value === null || value === '') return fallback;
  if (!NOTE_COLORS.includes(value)) throw new NotesError(`未知便签颜色：${String(value)}`, 'invalid-color');
  return value;
}

function normalizeBoolean(value, fallback) {
  if (value === undefined || value === null) return fallback;
  if (typeof value !== 'boolean') throw new NotesError('布尔字段格式错误', 'invalid-boolean');
  return value;
}

function normalizedIso(value, fallback, field) {
  if (value === undefined || value === null || value === '') return fallback;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? fallback : value.toISOString();
  if (typeof value !== 'string') throw new NotesError(`${field} 必须是 ISO 时间字符串`, 'invalid-date');
  return value;
}

function validateTitle(title) {
  if (typeof title !== 'string') throw new NotesError('标题必须是字符串', 'invalid-title');
  const normalized = normalizeLineEndings(title).replace(/[\t ]+$/gm, '');
  if (normalized.length > MAX_TITLE_CHARS) throw new NotesError(`标题不能超过 ${MAX_TITLE_CHARS} 个字符`, 'title-too-long');
  if (normalized.includes('\u0000')) throw new NotesError('标题包含非法字符', 'invalid-title');
  return normalized;
}

export function validateBody(body) {
  if (typeof body !== 'string') throw new NotesError('正文必须是 Markdown 字符串', 'invalid-body');
  const normalized = normalizeLineEndings(body);
  if (normalized.length > MAX_BODY_CHARS) throw new NotesError(`正文不能超过 ${MAX_BODY_CHARS} 个字符`, 'body-too-long');
  if (normalized.includes('\u0000')) throw new NotesError('正文包含非法字符', 'invalid-body');
  return normalized;
}

/**
 * Normalize a candidate note for writing. Missing fields inherit from `base`
 * (existing note) or take defaults (new note). The returned object is plain
 * JSON suitable for the cache and for serializing to Markdown.
 */
export function normalizeNote(input, base = null, now = new Date().toISOString()) {
  if (!isPlainObject(input)) throw new NotesError('便签数据格式错误', 'invalid-note');
  const source = base || {};
  const id = input.id === undefined || input.id === null || input.id === ''
    ? (source.id || newNoteId())
    : String(input.id);
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(id) || id.length > MAX_NOTE_ID_CHARS) {
    throw new NotesError('便签 ID 格式非法', 'invalid-id');
  }
  const title = validateTitle(input.title !== undefined ? input.title : (source.title || ''));
  const kind = normalizeKind(input.kind, source.kind || 'text');
  const status = normalizeStatus(input.status, source.status || 'todo');
  const color = normalizeColor(input.color, source.color || 'yellow');
  const pinned = normalizeBoolean(input.pinned, source.pinned === true);
  const tags = input.tags !== undefined ? normalizeTags(input.tags) : (source.tags || []);
  const trashed = base === null
    ? false
    : (input.trashed === undefined ? source.trashed === true : normalizeBoolean(input.trashed, false));
  const trashedAt = base === null
    ? null
    : normalizedIso(input.trashedAt !== undefined ? input.trashedAt : source.trashedAt, null, 'trashedAt');
  const created = base === null
    ? now
    : normalizedIso(input.created !== undefined ? input.created : source.created, now, 'created');
  const updated = input.updated === undefined ? now : normalizedIso(input.updated, now, 'updated');
  const body = validateBody(input.body !== undefined ? input.body : (source.body !== undefined ? source.body : ''));
  const completed = status === 'completed'
    ? normalizedIso(input.completed !== undefined ? input.completed : source.completed, now, 'completed')
    : null;
  return {
    id, title, kind, status, color, pinned, tags, body,
    created, updated, completed, trashed, trashedAt,
  };
}

export function noteToFrontmatter(note) {
  return {
    dsh_note: NOTE_FORMAT_VERSION,
    version: NOTE_FORMAT_VERSION,
    id: note.id,
    title: note.title,
    kind: note.kind,
    status: note.status,
    color: note.color,
    pinned: note.pinned === true,
    trashed: note.trashed === true,
    trashedAt: note.trashedAt || null,
    tags: Array.isArray(note.tags) ? note.tags : [],
    created: note.created,
    completed: note.completed || null,
    updated: note.updated,
  };
}

export function serializeMarkdownNote(note) {
  const front = yaml.dump(noteToFrontmatter(note), {
    schema: yaml.JSON_SCHEMA,
    lineWidth: -1,
    noRefs: true,
    sortKeys: false,
    quotingType: '"',
  }).replace(/\n+$/g, '');
  return `---\n${front}\n---\n${note.body}`;
}

/**
 * Parse one file.
 *
 * @returns {{managed: boolean, note?: object}}
 *   `managed: false` means the file is ordinary Markdown that this plugin must
 *   leave alone (no `dsh_note` marker). A managed file with invalid
 *   frontmatter throws NotesError; callers report it and keep the file intact.
 */
export function parseMarkdownNote(text, now = new Date().toISOString()) {
  let raw = normalizeLineEndings(text);
  if (raw.charCodeAt(0) === 0xFEFF) raw = raw.slice(1);
  if (!/^---[ \t]*\n/.test(raw)) return { managed: false };
  const rest = raw.replace(/^---[ \t]*\n/, '');
  const closing = /\n---[ \t]*(?:\n|$)/.exec(rest);
  if (!closing) {
    if (/\bdsh_note\s*:/.test(rest.slice(0, 600))) {
      throw new NotesError('frontmatter 缺少结束分隔线', 'invalid-frontmatter');
    }
    return { managed: false };
  }
  const front = rest.slice(0, closing.index);
  const body = rest.slice(closing.index + closing[0].length);
  let meta;
  try {
    meta = yaml.load(front, { schema: yaml.JSON_SCHEMA });
  } catch (error) {
    if (/\bdsh_note\s*:/.test(front.slice(0, 600))) {
      throw new NotesError(`frontmatter 不是合法 YAML：${error && error.message ? error.message : error}`, 'invalid-frontmatter');
    }
    return { managed: false };
  }
  if (!isPlainObject(meta)) return { managed: false };
  if (meta.dsh_note !== NOTE_FORMAT_VERSION && meta.dsh_note !== true) return { managed: false };

  if (typeof meta.id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(meta.id)) {
    throw new NotesError('便签 frontmatter 的 id 缺失或格式非法', 'invalid-id');
  }
  const note = normalizeNote({
    id: meta.id,
    title: meta.title === undefined || meta.title === null ? '' : meta.title,
    kind: meta.kind,
    status: meta.status,
    color: meta.color,
    pinned: meta.pinned,
    tags: meta.tags,
    trashed: meta.trashed,
    trashedAt: meta.trashedAt,
    created: meta.created,
    updated: meta.updated,
    completed: meta.completed,
    body,
  }, {
    id: meta.id,
    title: '',
    kind: 'text',
    status: 'todo',
    color: 'yellow',
    pinned: false,
    tags: [],
    trashed: false,
    trashedAt: null,
    created: meta.created,
    updated: meta.updated,
    completed: null,
    body,
  }, now);
  // `normalizeNote` keeps `updated` from input when present; for a file that
  // omitted it, fall back to now so the UI still has a stable timestamp.
  if (meta.updated === undefined || meta.updated === null || meta.updated === '') note.updated = now;
  if (meta.created === undefined || meta.created === null || meta.created === '') note.created = now;
  return { managed: true, note };
}
