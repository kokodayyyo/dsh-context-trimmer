/**
 * Sticky notes reusable UI controls: status tags, search highlighting, icons and
 * the clickable/draggable pill switch shared by board cards, archive sidebar,
 * global search and the editor modal.
 */
window.__ModuleLoader__.load({
  id: '@local/dsh-context-trimmer',
  chunk: 'client.notes.ui.js',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const { useRef, useState } = React;

    function statusTag(status) {
          const done = status === 'completed';
          return h('span', { className: 'status-tag ' + (done ? 'completed' : 'todo') }, done ? '【已完成】' : '【待办】');
        }
        function highlightText(text, q) {
          const raw = String(text == null ? '' : text);
          const needle = String(q || '').toLowerCase();
          if (!needle) return raw;
          const lower = raw.toLowerCase();
          const out = [];
          let from = 0;
          let idx = lower.indexOf(needle, from);
          while (idx !== -1) {
            if (idx > from) out.push(raw.slice(from, idx));
            out.push(h('mark', { key: `m-${out.length}` }, raw.slice(idx, idx + needle.length)));
            from = idx + needle.length;
            idx = lower.indexOf(needle, from);
          }
          if (from < raw.length) out.push(raw.slice(from));
          return out.length ? out : raw;
        }

    const ICON_PATHS = {
          note: [['path', { d: 'M15.5 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V8.5L15.5 3Z' }], ['path', { d: 'M15 3v6h6' }]],
          search: [['circle', { cx: 11, cy: 11, r: 7 }], ['path', { d: 'm20 20-3.5-3.5' }]],
          x: [['path', { d: 'M18 6 6 18M6 6l12 12' }]],
          plus: [['path', { d: 'M12 5v14M5 12h14' }]],
          sidebar: [['rect', { width: 18, height: 18, x: 3, y: 3, rx: 3 }], ['path', { d: 'M15 3v18' }]],
          moon: [['path', { d: 'M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z' }]],
          sun: [['circle', { cx: 12, cy: 12, r: 4 }], ['path', { d: 'M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l1.41 1.41M19.07 4.93l1.41 1.41' }]],
          pin: [['path', { d: 'M12 17v5M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z' }]],
          expand: [['path', { d: 'M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7' }]],
          trash: [['path', { d: 'M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6' }]],
          folder: [['path', { d: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z' }]],
        };
        function Icon({ name, size = 15, style }) {
          const paths = ICON_PATHS[name] || [];
          return h('svg', { className: 'svg-icon', viewBox: '0 0 24 24', style: { width: size, height: size, ...(style || {}) }, 'aria-hidden': 'true' },
            paths.map(([tag, props], index) => h(tag, { key: index, ...props })));
        }
    
        /* ------------------------------------------------------ status switch UI */
        function StatusSwitch({ status, onChange, compact = false, style }) {
          const isDone = status === 'completed';
          const ref = useRef(null);
          const drag = useRef(null);
          const [dragPct, setDragPct] = useState(null);
          function onPointerDown(event) {
            if (event.button !== undefined && event.button !== 0) return;
            event.stopPropagation();
            if (event.preventDefault) event.preventDefault();
            drag.current = { startX: event.clientX || 0, moved: false };
            try { if (event.currentTarget && event.currentTarget.setPointerCapture) event.currentTarget.setPointerCapture(event.pointerId); } catch { /* ignore */ }
          }
          function onPointerMove(event) {
            const d = drag.current;
            if (!d) return;
            const dx = (event.clientX || 0) - d.startX;
            if (Math.abs(dx) > 6) d.moved = true;
            const width = Math.max(40, ((ref.current && ref.current.clientWidth) || 100) / 2);
            const base = isDone ? 100 : 0;
            setDragPct(Math.max(0, Math.min(100, base + (dx / width) * 100)));
          }
          function finish(event) {
            const d = drag.current;
            if (!d) return;
            drag.current = null;
            const dx = (event.clientX || d.startX) - d.startX;
            setDragPct(null);
            if (d.moved) {
              const target = dx > 12 ? 'completed' : dx < -12 ? 'todo' : status;
              if (target !== status) onChange(target);
            } else {
              onChange(isDone ? 'todo' : 'completed');
            }
          }
          return h('div', {
            ref, role: 'switch', 'aria-checked': isDone ? 'true' : 'false',
            className: 'status-switch' + (isDone ? ' is-completed' : '') + (compact ? ' compact' : ''),
            title: '点击或左右拖动切换待办/已完成',
            style,
            onPointerDown, onPointerMove, onPointerUp: finish, onPointerCancel: finish,
            onClick: (event) => { if (event && event.stopPropagation) event.stopPropagation(); },
            onKeyDown: (event) => {
              if (event && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); onChange(isDone ? 'todo' : 'completed'); }
            },
            tabIndex: 0,
          },
            h('span', { className: 'status-thumb', style: dragPct !== null ? { transition: 'none', transform: `translateX(${dragPct}%)` } : undefined }),
            h('span', { className: 'status-opt opt-todo' }, !isDone ? h('span', { className: 'mini-dot' }) : null, '待办'),
            h('span', { className: 'status-opt opt-done' }, isDone ? '✓ 已完成' : '已完成'),
          );
        }

    return { statusTag, highlightText, Icon, StatusSwitch };
  },
});
