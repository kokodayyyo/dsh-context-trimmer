/**
 * Session-scoped controls rendered inside the trimmer sidebar: pick up to five
 * notes for forced injection and cycle the model's write_note mode. Full-page
 * editing/trash UI lives in the other notes chunks.
 */
window.__ModuleLoader__.load({
  id: '@local/dsh-context-trimmer',
  chunk: 'client.notes.inject.js',
  deps: ['./client.notes.shared.js', './client.notes.styles.js'],
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const { useState, useEffect, useRef, useCallback } = React;
    const { MAX_SELECTED, TOOL_MODE_LABEL, notesApi, errText, plainText } = require('./client.notes.shared.js');
    const { INJECT_CSS } = require('./client.notes.styles.js');

    const SEARCH_LIMIT = 10;

    function noteRecency(note) {
      return String((note && (note.updated || note.created)) || '');
    }

    function noteSearchFields(note) {
      const title = String((note && note.title) || '');
      const body = String(plainText(note) || '');
      const tags = Array.isArray(note && note.tags) ? note.tags.map((tag) => String(tag)) : [];
      return { title, body, tags };
    }

    function noteSnippet(note, query, limit = 84) {
      const { body, tags } = noteSearchFields(note);
      const flat = body.replace(/\s+/g, ' ').trim();
      const tokens = String(query || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
      const matchingTags = tags.filter((tag) => tokens.some((token) => tag.toLowerCase().includes(token)));
      const tagPrefix = matchingTags.map((tag) => '#' + tag).join(' ');
      if (flat === '') return tagPrefix || tags.map((tag) => '#' + tag).join(' ');
      let index = -1;
      for (const token of tokens) {
        index = flat.toLowerCase().indexOf(token);
        if (index !== -1) break;
      }
      if (index === -1) {
        const bodyPart = flat.length > limit ? flat.slice(0, limit - 1) + '…' : flat;
        return tagPrefix ? tagPrefix + (bodyPart ? ' · ' + bodyPart : '') : bodyPart;
      }
      const start = Math.max(0, index - 24);
      const end = Math.min(flat.length, start + limit);
      let snippet = flat.slice(start, end);
      if (start > 0) snippet = '…' + snippet;
      if (end < flat.length) snippet += '…';
      return snippet;
    }

    /**
     * Candidate rows for the injection search dropdown.
     *
     * Empty query = the 10 most recently updated available notes. A query is
     * split on whitespace; every token must appear somewhere, while title
     * matches outrank tag and body matches. Trashed and already-selected notes
     * never appear.
     */
    function noteSearchRows(notes, selectedIds, query, limit = SEARCH_LIMIT) {
      const selected = new Set(Array.isArray(selectedIds) ? selectedIds : []);
      const available = (Array.isArray(notes) ? notes : [])
        .filter((note) => note && !note.trashed && !selected.has(note.id));
      const maxRows = Number.isSafeInteger(limit) && limit > 0 ? limit : SEARCH_LIMIT;
      const tokens = String(query || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
      const byRecent = (a, b) => noteRecency(b).localeCompare(noteRecency(a));
      if (tokens.length === 0) {
        return available.slice().sort(byRecent).slice(0, maxRows).map((note) => ({
          id: note.id,
          title: note.title || '未命名便签',
          snippet: noteSnippet(note, ''),
          updated: noteRecency(note),
        }));
      }
      const scored = [];
      for (const note of available) {
        const fields = noteSearchFields(note);
        const title = fields.title.toLowerCase();
        const body = fields.body.toLowerCase();
        const tags = fields.tags.map((tag) => tag.toLowerCase());
        const haystack = [title, body, ...tags].join('\n');
        if (!tokens.every((token) => haystack.includes(token))) continue;
        let score = 0;
        for (const token of tokens) {
          if (title === token) score += 120;
          else if (title.startsWith(token)) score += 70;
          else if (title.includes(token)) score += 50;
          if (tags.some((tag) => tag === token)) score += 35;
          else if (tags.some((tag) => tag.includes(token))) score += 25;
          if (body.startsWith(token)) score += 15;
          else if (body.includes(token)) score += 10;
        }
        scored.push({ note, score });
      }
      scored.sort((a, b) => (b.score - a.score) || byRecent(a.note, b.note));
      return scored.slice(0, maxRows).map(({ note }) => ({
        id: note.id,
        title: note.title || '未命名便签',
        snippet: noteSnippet(note, query),
        updated: noteRecency(note),
      }));
    }

function NotesInjectSection(props) {
      const { ctx, host, usingHost, run, busy: parentBusy, onChanged, onCycleNoteTool, noteStatus, noteMode } = props;
      const [open, setOpen] = useState(true);
      const [library, setLibrary] = useState({ loading: true, folder: '', notes: [], loadError: '' });
      const [query, setQuery] = useState('');
      const [searchOpen, setSearchOpen] = useState(false);
      const [busy, setBusy] = useState(false);
      const [msg, setMsg] = useState(null);
      const alive = useRef(true);

      const loadLibrary = useCallback(async () => {
        try {
          const res = await notesApi('list', {});
          if (!alive.current) return;
          setLibrary({
            loading: false, folder: typeof res.folder === 'string' ? res.folder : '',
            notes: Array.isArray(res.notes) ? res.notes : [], loadError: '',
          });
        } catch (err) {
          if (alive.current) setLibrary((prev) => ({ ...prev, loading: false, loadError: errText(err) }));
        }
      }, []);

      useEffect(() => {
        alive.current = true;
        if (open) loadLibrary();
        return () => { alive.current = false; };
      }, [open, loadLibrary]);

      const injection = host && host.noteInjection && typeof host.noteInjection === 'object' ? host.noteInjection : null;
      const ids = injection && Array.isArray(injection.ids) ? injection.ids : [];
      const max = injection && Number.isInteger(injection.max) && injection.max > 0 ? injection.max : MAX_SELECTED;
      const hostRows = injection && Array.isArray(injection.notes) ? injection.notes : [];
      const selected = ids.map((id) => {
        const fromHost = hostRows.find((row) => row && row.id === id);
        const fromLib = library.notes.find((note) => note.id === id);
        return {
          id,
          title: (fromHost && fromHost.title) || (fromLib && fromLib.title) || '未命名便签',
          trashed: Boolean((fromHost && fromHost.trashed) || (fromLib && fromLib.trashed)) || (!fromHost && !fromLib),
          missing: Boolean((fromHost && fromHost.missing) || (!fromHost && !fromLib)),
        };
      });
      const selectedSet = new Set(ids);
      const hasAvailable = library.notes.some((note) => !note.trashed && !selectedSet.has(note.id));
      const rows = noteSearchRows(library.notes, ids, query, SEARCH_LIMIT);
      const searching = query.trim() !== '';
      const folderConfigured = Boolean(library.folder || (injection && injection.folderConfigured));

      async function applyIds(nextIds, okText) {
        if (busy || parentBusy) return;
        if (nextIds.length > max) { setMsg({ kind: 'warn', text: `最多选择 ${max} 个注入便签。` }); return; }
        setBusy(true);
        setMsg(null);
        try {
          const res = await run('/trim_context ' + JSON.stringify({ action: 'set_notes', ids: nextIds }));
          if (res && res.matched === false) throw new Error('Host 没有注册 /trim_context 命令');
          setMsg({ kind: 'ok', text: okText || '已更新当前会话的注入便签；下一次模型请求生效。' });
          if (typeof onChanged === 'function') onChanged();
        } catch (err) {
          setMsg({ kind: 'err', text: '更新注入失败：' + errText(err) });
        } finally {
          setBusy(false);
        }
      }

      function add(id) {
        if (ids.includes(id)) return;
        if (ids.length >= max) { setMsg({ kind: 'warn', text: `最多选择 ${max} 个注入便签。` }); return; }
        setSearchOpen(false);
        setQuery('');
        applyIds([...ids, id]);
      }
      function remove(id) { applyIds(ids.filter((x) => x !== id)); }

      const modeLabel = TOOL_MODE_LABEL[noteMode || 'off'] || '关';
      const canCycle = Boolean(noteStatus) && !busy && !parentBusy;
      return h('div', { className: 'ctr-inj' },
        h('style', null, INJECT_CSS),
        h('div', { className: 'ctr-inj-head' },
          h('button', {
            type: 'button', className: 'ctr-inj-toggle', 'aria-expanded': open ? 'true' : 'false',
            onClick: () => { setOpen((value) => !value); setSearchOpen(false); },
          }, (open ? '▾ ' : '▸ ') + '便签注入'),
          h('span', { className: 'ctr-inj-badge', title: '当前会话强制注入的便签数量（最多 5 个）' }, `${ids.length}/${max}`),
          h('button', { type: 'button', className: 'ctr-inj-refresh', title: '刷新便签库', onClick: loadLibrary }, '刷新'),
        ),
        open ? h(React.Fragment, null,
          h('div', { className: 'ctr-inj-note' }, '每个会话独立选择；fork 出的分支会继承当前选中集合。选中的便签会在每轮作为运行时上下文注入。'),
          !usingHost || !injection
            ? h('div', { className: 'ctr-inj-note' }, 'Host 尚未返回便签注入状态；请确认插件 Host 半部分已重启加载。')
            : null,
          selected.length > 0
            ? h('div', { className: 'ctr-inj-selected' }, selected.map((row) => h('div', { key: row.id, className: 'ctr-inj-item' },
                h('span', { className: 'ctr-inj-item-title', title: row.id }, row.title),
                row.missing ? h('span', { className: 'ctr-inj-item-state' }, '找不到') : row.trashed ? h('span', { className: 'ctr-inj-item-state' }, '垃圾桶中') : null,
                h('button', { type: 'button', className: 'ctr-inj-mini', disabled: busy || parentBusy, onClick: () => remove(row.id) }, '移除'),
              )))
            : h('div', { className: 'ctr-inj-note' }, '尚未选择注入便签（0 个 = 不注入）。'),
          !folderConfigured
            ? h('div', { className: 'ctr-inj-note' }, '还没有指定便签文件夹。请先在左侧栏打开「便签」，选择一个用于保存 Markdown 便签的文件夹。')
            : library.loadError
              ? h('div', { className: 'ctr-inj-error' }, '读取便签库失败：' + library.loadError)
              : h(React.Fragment, null,
                  library.loading ? h('div', { className: 'ctr-inj-note' }, '正在读取便签库…') : null,
                  ids.length < max
                    ? h('div', {
                        className: 'ctr-inj-search-wrap',
                        onBlur: (event) => {
                          const next = event && event.relatedTarget;
                          if (!event || !event.currentTarget || !next || !event.currentTarget.contains(next)) {
                            setSearchOpen(false);
                          }
                        },
                      },
                        h('input', {
                          className: 'ctr-inj-search', type: 'search', value: query, placeholder: '搜索可添加的便签…', 'aria-label': '搜索可添加的便签',
                          'aria-expanded': searchOpen ? 'true' : 'false',
                          onFocus: () => setSearchOpen(true),
                          onClick: () => setSearchOpen(true),
                          onChange: (event) => {
                            setQuery(event && event.target ? event.target.value : '');
                            setSearchOpen(true);
                          },
                          onKeyDown: (event) => {
                            if (event && event.key === 'Escape') setSearchOpen(false);
                          },
                        }),
                        searchOpen && !library.loading
                          ? h('div', { className: 'ctr-inj-dropdown', role: 'listbox', 'aria-label': '可添加的便签' },
                              h('div', { className: 'ctr-inj-dropdown-head' },
                                searching ? '匹配便签 · 最多 10 个' : '近期便签 · 最近 10 个'),
                              rows.length > 0
                                ? rows.map((note) => h('button', {
                                    key: note.id, type: 'button', role: 'option', 'aria-selected': 'false',
                                    className: 'ctr-inj-option', disabled: busy || parentBusy,
                                    title: '设为当前会话的注入便签',
                                    onMouseDown: (event) => { if (event && event.preventDefault) event.preventDefault(); },
                                    onClick: () => add(note.id),
                                  },
                                    h('span', { className: 'ctr-inj-option-title' }, note.title),
                                    note.snippet ? h('span', { className: 'ctr-inj-option-snippet' }, note.snippet) : null
                                  ))
                                : h('div', { className: 'ctr-inj-dropdown-empty' },
                                    hasAvailable ? '没有匹配的便签。' : (library.notes.filter((n) => !n.trashed).length === 0 ? '便签库还是空的，请到「便签」页新建。' : '没有更多可添加的便签。')
                                  )
                            )
                          : null,
                      )
                    : h('div', { className: 'ctr-inj-note' }, '已达到 5 个上限；移除一个后才能继续添加。'),
                ),
          h('div', { className: 'ctr-inj-hr' }),
          h('div', { className: 'ctr-inj-head' },
            h('button', {
              type: 'button', className: 'ctr-inj-mode' + (noteMode === 'ask' ? ' is-ask' : noteMode === 'direct' ? ' is-direct' : ''),
              role: 'switch', 'aria-checked': noteMode === 'off' ? 'false' : 'true',
              'aria-label': '模型写便签：' + modeLabel + '（点击切换）',
              disabled: !canCycle || !noteStatus,
              title: !noteStatus ? 'Host 没有返回写便签开关状态（Host 可能还是旧版本）' : noteMode === 'direct'
                ? '模型可以直接新建或更新便签；不会删除便签，也不会改变注入选择。'
                : noteMode === 'ask'
                  ? '模型提议新建或更新便签前会弹出确认卡片。'
                  : '模型看不到 write_note；点击切换为需确认。',
              onClick: () => { if (typeof onCycleNoteTool === 'function') onCycleNoteTool(); },
            }, `模型便签 · ${modeLabel}`),
            h('span', { className: 'ctr-inj-note' }, '不提供删除工具'),
          ),
          msg ? h('div', { className: msg.kind === 'err' ? 'ctr-inj-error' : msg.kind === 'warn' ? 'ctr-inj-warn' : 'ctr-inj-ok', role: 'status' }, msg.text) : null,
          injection && injection.warning ? h('div', { className: 'ctr-inj-warn' }, injection.warning) : null,
        ) : null,
      );
    }

    return { NotesInjectSection, __test: { noteSearchRows, noteSnippet } };
  },
});
