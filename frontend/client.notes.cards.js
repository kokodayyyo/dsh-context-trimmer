/**
 * Sticky note cards: the todo-board card (header swatches/actions, rich body,
 * status pill) and the trash variant (read-only body, restore/purge bar).
 */
window.__ModuleLoader__.load({
  id: '@local/dsh-context-trimmer',
  chunk: 'client.notes.cards.js',
  deps: ['./client.notes.shared.js', './client.notes.ui.js'],
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const { COLOR_META, formatShortTime, noteTags, parseTasks, parseCodeBody } = require('./client.notes.shared.js');
    const { Icon, StatusSwitch } = require('./client.notes.ui.js');

function cardBody(note, interactive, onToggleCheck) {
      if (note.kind === 'checklist') {
        const items = parseTasks(note.body);
        return h('div', { className: 'checklist' },
          items.slice(0, 5).map((item, idx) => h('div', {
            key: idx,
            className: 'check-item' + (item.done ? ' done' : '') + (interactive ? '' : ' is-readonly'),
            'data-action': interactive ? 'check' : undefined,
            onClick: interactive ? (event) => { if (event && event.stopPropagation) event.stopPropagation(); onToggleCheck(note.id, idx); } : undefined,
          },
            h('span', { className: 'check-box' },
              h('svg', { viewBox: '0 0 12 12', fill: 'none' }, h('path', { d: 'M2.5 6.2 5 8.6 9.6 3.5', strokeLinecap: 'round', strokeLinejoin: 'round' })),
            ),
            h('span', { className: 'check-label' }, item.text),
          )),
          items.length > 5 ? h('span', { style: { fontSize: '11px', color: 'var(--n-sub)' } }, `… 还有 ${items.length - 5} 项，点击查看全部`) : null,
        );
      }
      if (note.kind === 'code') {
        const parsed = parseCodeBody(note.body);
        return h('div', { style: { display: 'flex', flexDirection: 'column', gap: '8px' } },
          parsed.intro ? h('div', { className: 'note-content' }, parsed.intro) : null,
          h('pre', { className: 'code-snippet' }, parsed.code || ''),
        );
      }
      if (note.kind === 'quote') return h('blockquote', { className: 'quote-block' }, note.body || '');
      return h('div', { className: 'note-content' }, note.body || '');
    }

    function BoardNoteCard({ note, onOpen, onStatus, onColor, onPin, onDelete, onToggleCheck }) {
      const tags = noteTags(note);
      return h('article', { className: 'sticky-note' + (note.pinned ? ' pinned' : ''), 'data-id': note.id, 'data-color': note.color || 'yellow' },
        h('div', { className: 'note-header' },
          h('div', { className: 'note-swatches' }, COLOR_META.map((c) =>
            h('button', {
              key: c.key, type: 'button', className: 'swatch-dot' + (note.color === c.key ? ' active' : ''),
              style: { background: `var(--note-${c.key}-dot)` }, title: `切换为${c.name}`, 'aria-label': `切换为${c.name}`, 'data-action': 'color', 'data-color': c.key,
              onClick: (event) => { if (event && event.stopPropagation) event.stopPropagation(); onColor(note.id, c.key); },
            }))),
          h('div', { className: 'note-actions' },
            h('button', { type: 'button', className: 'note-btn', title: '弹出居中编辑弹窗', 'data-action': 'expand', onClick: (event) => { if (event) event.stopPropagation(); onOpen(note); } }, h(Icon, { name: 'expand', size: 12.5 })),
            h('button', { type: 'button', className: 'note-btn' + (note.pinned ? ' is-pinned' : ''), title: note.pinned ? '取消置顶' : '置顶', 'data-action': 'pin', onClick: (event) => { if (event) event.stopPropagation(); onPin(note.id); } }, h(Icon, { name: 'pin', size: 13 })),
            h('button', { type: 'button', className: 'note-btn', title: '删除便签', 'data-action': 'delete', onClick: (event) => { if (event) event.stopPropagation(); onDelete(note.id); } }, h(Icon, { name: 'x', size: 13 })),
          ),
        ),
        h('div', { className: 'note-click-area', title: '点击弹出居中编辑弹窗', onClick: () => onOpen(note) },
          h('span', { className: 'edit-pill-hint' }, '编辑 ↗'),
          h('div', { className: 'note-body' },
            h('div', { className: 'note-title' }, note.title || '无标题便签'),
            cardBody(note, true, onToggleCheck),
          ),
          h('div', { className: 'note-meta-row' },
            h('div', { className: 'note-tags' }, tags.map((tag, idx) => h('span', { key: idx, className: 'tag-pill' }, '#' + tag))),
            h('span', { className: 'note-time' }, formatShortTime(note.created)),
          ),
        ),
        h('div', { className: 'note-status-bar' }, h(StatusSwitch, { status: note.status, onChange: (target) => onStatus(note.id, target) })),
      );
    }

    function TrashNoteCard({ note, onRestore, onPurge }) {
      const tags = noteTags(note);
      return h('article', { className: 'sticky-note is-trash', 'data-id': note.id, 'data-color': note.color || 'yellow' },
        h('div', { className: 'note-header' },
          h('div', { className: 'note-swatches is-static' }, COLOR_META.map((c) =>
            h('span', { key: c.key, className: 'swatch-dot' + (note.color === c.key ? ' active' : ''), style: { background: `var(--note-${c.key}-dot)` } }))),
          h('div', { className: 'note-actions' }, h('span', { className: 'note-trash-label' }, h(Icon, { name: 'trash', size: 11.5 }), '垃圾桶')),
        ),
        h('div', { className: 'note-click-area' },
          h('div', { className: 'note-body' },
            h('div', { className: 'note-title' }, note.title || '无标题便签'),
            cardBody(note, false, null),
          ),
          h('div', { className: 'note-meta-row' },
            h('div', { className: 'note-tags' }, tags.map((tag, idx) => h('span', { key: idx, className: 'tag-pill' }, '#' + tag))),
            h('span', { className: 'note-time' }, formatShortTime(note.trashedAt || note.updated || note.created)),
          ),
        ),
        h('div', { className: 'trash-actions' },
          h('button', { type: 'button', className: 'trash-btn restore', title: '恢复便签到原有状态', onClick: () => onRestore(note.id) }, '恢复'),
          h('button', { type: 'button', className: 'trash-btn purge', title: '彻底删除对应 Markdown 文件', onClick: () => onPurge(note) }, '彻底删除'),
        ),
      );
    }

    return { BoardNoteCard, TrashNoteCard };
  },
});
