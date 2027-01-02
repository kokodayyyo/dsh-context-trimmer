/**
 * Sticky notes shared layer: palette/type metadata, same-origin API client and
 * pure formatting/Markdown helpers. No React and no DOM in this chunk.
 */
window.__ModuleLoader__.load({
  id: '@local/dsh-context-trimmer',
  chunk: 'client.notes.shared.js',
  factory() {
    const PANEL_ID = 'context-trimmer-notes';
    const API = 'api/context-trimmer/notes/';
    const MAX_SELECTED = 5;
    const COLOR_META = [
      { key: 'yellow', name: '奶油黄', usage: '默认 · 灵感' },
      { key: 'mint', name: '薄荷绿', usage: '清单 · 待办' },
      { key: 'blue', name: '海盐蓝', usage: '代码 · 资料' },
      { key: 'coral', name: '樱花粉', usage: '紧急 · 置顶' },
      { key: 'lavender', name: '烟霞紫', usage: '会议 · 复盘' },
      { key: 'frost', name: '云朵白', usage: '极简 · 摘录' },
    ];
    const TYPE_META = [
      { key: 'text', label: '文本' },
      { key: 'checklist', label: '清单' },
      { key: 'code', label: '代码' },
      { key: 'quote', label: '引用' },
    ];
    const TOOL_MODE_LABEL = { off: '关', ask: '需确认', direct: '直接' };

function sget(ctx, name) {
      if (!ctx) return undefined;
      try {
        if (typeof ctx.get === 'function') {
          const viaGet = ctx.get(name);
          if (viaGet !== undefined) return viaGet;
        }
      } catch { /* fall back to the injected service property below */ }
      try { return ctx[name]; } catch { return undefined; }
    }
    function errText(err) { return String((err && err.message) || err); }
    function timeMs(value) {
      if (!value) return 0;
      if (typeof value === 'number') return value;
      const t = new Date(value).getTime();
      return Number.isFinite(t) ? t : 0;
    }
    function detectTheme() {
      try {
        const root = document.documentElement;
        const attr = (root && root.getAttribute('data-theme')) || (document.body && document.body.getAttribute('data-theme'));
        if (attr === 'dark' || attr === 'light') return attr;
        if ((root && root.classList.contains('dark')) || (document.body && document.body.classList.contains('dark'))) return 'dark';
        if (typeof window.matchMedia === 'function' && window.matchMedia('(prefers-color-scheme: dark)').matches) return 'dark';
      } catch { /* default light */ }
      return 'light';
    }

    function apiUrl(name) {
      const root = typeof document !== 'undefined' ? document.baseURI : '';
      if (!root) return '/' + API + name;
      try {
        const base = new URL(root);
        if (!base.pathname.endsWith('/')) base.pathname += '/';
        return new URL(API + name, base).href;
      } catch {
        return '/' + API + name;
      }
    }

    async function notesApi(name, args) {
      if (typeof fetch !== 'function') throw new Error('浏览器不支持 fetch');
      let res;
      try {
        res = await fetch(apiUrl(name), {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(args || {}),
        });
      } catch (err) {
        throw new Error('便签服务请求失败：' + errText(err));
      }
      let payload = null;
      try { payload = await res.json(); } catch { /* non-JSON error */ }
      if (!res.ok || (payload && payload.ok === false)) {
        const detail = payload && payload.error && (payload.error.message || payload.error.code);
        throw new Error(detail || `便签服务返回 ${res.status}`);
      }
      return payload || {};
    }

    /* ------------------------------------------------------------ formatting */
    const pad2 = (n) => String(n).padStart(2, '0');
    function formatClock(value) {
      const ms = timeMs(value);
      if (!ms) return '';
      const d = new Date(ms);
      return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
    }
    function getDayGroupLabel(value) {
      const ms = timeMs(value);
      if (!ms) return '';
      const now = new Date();
      const d = new Date(ms);
      const t0 = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
      const t1 = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
      const day = 86400e3;
      const diff = Math.round((t0 - t1) / day);
      return diff <= 0 ? '今天' : diff === 1 ? '昨天' : `${d.getMonth() + 1}月${d.getDate()}日`;
    }
    function formatShortTime(value) {
      const ms = timeMs(value);
      if (!ms) return '';
      if (Date.now() - ms >= 0 && Date.now() - ms < 2 * 60e3) return '刚刚';
      return `${getDayGroupLabel(ms)} ${formatClock(ms)}`;
    }
    function basename(folder) {
      if (!folder) return '';
      const parts = String(folder).replace(/[\\/]+$/, '').split(/[\\/]/).filter(Boolean);
      return parts[parts.length - 1] || String(folder);
    }

    /* ---------------------------------------------------------- note helpers */
    function noteTags(note) { return Array.isArray(note && note.tags) ? note.tags : []; }
    function parseTasks(body) {
      const items = [];
      for (const line of String(body || '').split(/\r?\n/)) {
        const m = /^\s*[-*+]\s+\[([ xX])\]\s?(.*)$/.exec(line);
        if (m) items.push({ done: m[1].toLowerCase() === 'x', text: m[2] });
        else if (line.trim() !== '') items.push({ done: false, text: line.trim() });
      }
      return items;
    }
    function serializeTasks(items) {
      return items.map((item) => `- [${item.done ? 'x' : ' '}] ${String(item.text == null ? '' : item.text).replace(/\r?\n/g, ' ')}`).join('\n');
    }
    // Code notes keep the reference editor's "说明 + 代码片段" shape inside one
    // Markdown body: optional prose followed by a fenced code block.
    function parseCodeBody(body) {
      const raw = String(body || '');
      const match = /^([\s\S]*?)```[^\n]*\r?\n([\s\S]*?)(?:\r?\n)?```\s*$/.exec(raw);
      if (!match) return { intro: '', code: raw };
      return { intro: match[1].replace(/\s+$/, ''), code: match[2] };
    }
    function composeCodeBody(intro, code) {
      const lead = String(intro == null ? '' : intro).replace(/\s+$/, '');
      const snippet = String(code == null ? '' : code);
      if (!lead) return snippet;
      return `${lead}\n\`\`\`\n${snippet}${snippet.endsWith('\n') ? '' : '\n'}\`\`\``;
    }
    // Backward-compatible helpers kept for the existing synthetic test hook.
    function parseTagsText(text) {
      const seen = new Set();
      const out = [];
      for (const raw of String(text || '').split(/[\s,，、]+/)) {
        const tag = raw.trim().replace(/^#+/, '').replace(/\s+/g, ' ');
        if (!tag || seen.has(tag)) continue;
        seen.add(tag);
        out.push(tag.slice(0, 40));
        if (out.length >= 30) break;
      }
      return out;
    }
    function parseChecklistItems(body) {
      const items = parseTasks(body);
      return items.length ? items : [{ done: false, text: '' }];
    }
    function checklistToMarkdown(items) { return serializeTasks(items); }
    function previewPlain(body, maxLen) {
      const flat = String(body || '').replace(/\s+/g, ' ').trim();
      return flat.length > maxLen ? flat.slice(0, maxLen - 1) + '…' : flat;
    }
function plainText(note) {
      if (!note) return '';
      if (note.kind === 'checklist') return parseTasks(note.body).map((item) => `${item.done ? '☑' : '☐'} ${item.text}`).join(' · ');
      return String(note.body || '');
    }

    /** Comparator fragment: pinned notes sort before unpinned notes. */
    function comparePinnedFirst(a, b) {
      return Number(Boolean(b && b.pinned === true)) - Number(Boolean(a && a.pinned === true));
    }

    /** Wrap an existing comparator so pinned notes move to the front, otherwise keeping its order. */
    function pinnedFirst(compare) {
      return (a, b) => comparePinnedFirst(a, b) || (typeof compare === 'function' ? compare(a, b) : 0);
    }

    const ARCHIVE_PAGE_SIZE = 20;

    /** Completed archive ordering is strictly by completion time; pinned is a board-only concept. */
    function compareCompleted(a, b, sort = 'desc') {
      const diff = timeMs((a && (a.completed || a.created)) || '') - timeMs((b && (b.completed || b.created)) || '');
      return sort === 'asc' ? diff : -diff;
    }

    /** Slice one page of the completed archive and report the next page limit. */
    function archiveSlice(items, limit, pageSize = ARCHIVE_PAGE_SIZE) {
      const list = Array.isArray(items) ? items : [];
      const step = Number.isSafeInteger(pageSize) && pageSize > 0 ? pageSize : ARCHIVE_PAGE_SIZE;
      const requested = Number.isFinite(limit) && limit > 0 ? Math.floor(limit) : step;
      const visible = list.slice(0, requested);
      return { visible, loaded: visible.length, total: list.length, hasMore: visible.length < list.length, nextLimit: requested + step };
    }
    function statusLabel(status) { return status === 'completed' ? '已完成' : '待办'; }

    return {
      PANEL_ID, API, MAX_SELECTED, COLOR_META, TYPE_META, TOOL_MODE_LABEL,
      sget, errText, timeMs, detectTheme, apiUrl, notesApi,
      formatClock, getDayGroupLabel, formatShortTime, basename,
      noteTags, parseTasks, serializeTasks, parseCodeBody, composeCodeBody,
      parseTagsText, parseChecklistItems, checklistToMarkdown, previewPlain, plainText, statusLabel,
      comparePinnedFirst, pinnedFirst,
      ARCHIVE_PAGE_SIZE, compareCompleted, archiveSlice,
    };
  },
});
