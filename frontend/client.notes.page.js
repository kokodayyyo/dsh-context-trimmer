/**
 * Sticky notes page renderer ("拾贴 Memoir").
 *
 * Composes the floating glass topbar, global search dropdown, fixed responsive
 * note board, archive sidebar and modal layer. State/actions come from the
 * workspace hook; cards and modals are separate chunks.
 */
window.__ModuleLoader__.load({
  id: '@local/dsh-context-trimmer',
  chunk: 'client.notes.page.js',
  deps: [
    './client.notes.styles.js',
    './client.notes.shared.js',
    './client.notes.ui.js',
    './client.notes.data.js',
    './client.notes.cards.js',
    './client.notes.modals.js',
  ],
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const {
      timeMs, plainText, noteTags, statusLabel, getDayGroupLabel, basename, comparePinnedFirst, pinnedFirst,
      ARCHIVE_PAGE_SIZE, compareCompleted, archiveSlice,
      formatClock, formatShortTime,
    } = require('./client.notes.shared.js');
    const { Icon, StatusSwitch, statusTag, highlightText } = require('./client.notes.ui.js');
    const { useNotesWorkspace } = require('./client.notes.data.js');
    const { BoardNoteCard, TrashNoteCard } = require('./client.notes.cards.js');
    const modalExports = require('./client.notes.modals.js');
    const { EditorModal, FolderModal, PurgeModal } = modalExports;
    const { NOTES_CSS } = require('./client.notes.styles.js');

    function NotesPage({ ctx, workspaceRef }) {
      const workspace = useNotesWorkspace(ctx, workspaceRef);
      const {
        theme, toggleTheme, loading, loadError, retryLoad,
        folder, folderDraft, setFolderDraft, folderOpen, folderBusy, folderError, fileErrors, serverWarning,
        notes, view, switchView,
        sidebarOpen, sidebarQuery, setSidebarQuery, sidebarSort, toggleSidebarSort, toggleSidebar, closeSidebar, clearSidebarSearch,
        searchQuery, setSearchQuery, searchOpen, applySearchOpen, clearSearch, searchWrapRef, searchInputRef, sidebarInputRef,
        draft, saveError, updateDraft, openEditor, closeEditor,
        toast, undoToast,
        confirmPurge, purgeBusy, openPurgeConfirm, closePurgeConfirm, confirmPurgeNow,
        pickFolder, applyFolderPath, openFolderModal, closeFolderModal,
        createNewNote, moveToTrash, restoreFromTrash, applyStatus, changeColor, togglePin, toggleCardCheck,
        rootRef, rootWidth,
      } = workspace;
      const [archiveLimit, setArchiveLimit] = React.useState(ARCHIVE_PAGE_SIZE);

  /* ------------------------------------------------------------ derived UI */
        const displayNotes = notes.map((note) => (draft && draft.id === note.id ? { ...note, ...draft } : note));
        const todoNotes = displayNotes.filter((n) => !n.trashed && n.status === 'todo')
          .sort(pinnedFirst((a, b) => timeMs(b.created) - timeMs(a.created)));
        const completedAll = displayNotes.filter((n) => !n.trashed && n.status === 'completed');
        const trashNotes = displayNotes.filter((n) => n.trashed === true)
          .sort((a, b) => timeMs(b.trashedAt || b.updated) - timeMs(a.trashedAt || a.updated));
  
        const trimmedSearch = searchQuery.trim();
        const sq = trimmedSearch.toLowerCase();
        const searchMatches = displayNotes.filter((n) => !n.trashed)
          .sort((a, b) => {
            if (a.status !== b.status) return a.status === 'todo' ? -1 : 1;
            const time = timeMs(b.completed || b.created) - timeMs(a.completed || a.created);
            // Pinning is a board-only behavior: completed search hits stay time-ordered.
            return a.status === 'todo' ? (comparePinnedFirst(a, b) || time) : time;
          })
          .filter((n) => !sq || `${statusLabel(n.status)} ${n.title || ''} ${plainText(n)} ${noteTags(n).map((t) => '#' + t).join(' ')}`.toLowerCase().includes(sq));
        const searchTodoCount = searchMatches.filter((n) => n.status === 'todo').length;
        const searchDoneCount = searchMatches.length - searchTodoCount;
  
        const sidebarQ = sidebarQuery.trim().toLowerCase();
        const sortedCompleted = completedAll.slice().sort((a, b) => compareCompleted(a, b, sidebarSort));
        const sidebarFiltered = sidebarQ
          ? sortedCompleted.filter((n) => `${n.title || ''} ${plainText(n)} ${noteTags(n).map((t) => '#' + t).join(' ')}`.toLowerCase().includes(sidebarQ))
          : sortedCompleted;
        const archivePage = archiveSlice(sidebarFiltered, archiveLimit);
        const sidebarVisible = archivePage.visible;
        const sidebarGroups = [];
        let lastGroup = '';
        for (const note of sidebarVisible) {
          const group = getDayGroupLabel(note.completed || note.created);
          if (group !== lastGroup) { sidebarGroups.push({ key: 'g-' + group + '-' + sidebarGroups.length, label: group }); lastGroup = group; }
          sidebarGroups.push({ key: note.id, note });
        }
        const sidebarHint = sidebarQ
          ? `命中 ${sidebarFiltered.length} / ${completedAll.length} 条`
          : (sidebarSort === 'desc' ? '按完成时间倒序' : '按完成时间正序');
  
        const folderLabel = folder ? basename(folder) : '选择文件夹';
        const rootClass = 'ctr-notes-root'
          + (view === 'board' && sidebarOpen ? ' is-sidebar-open' : '')
          + (rootWidth > 0 && rootWidth < 1080 ? ' is-narrow' : '')
          + (rootWidth > 0 && rootWidth < 760 ? ' is-compact' : '');
  
        function renderTopbar() {
          return h('header', { className: 'topbar' },
            h('div', { className: 'topbar-left' },
              h('div', { className: 'brand' },
                h('div', { className: 'brand-mark' }, h(Icon, { name: 'note', size: 14, style: { strokeWidth: 2.3 } })),
                h('span', { className: 'brand-name-text' }, '拾贴 Memoir'),
              ),
              h('div', { className: 'divider-v' }),
              h('nav', { className: 'nav-tabs', 'aria-label': '便签视图' },
                h('button', { type: 'button', className: 'nav-tab' + (view === 'board' ? ' active' : ''), 'data-view': 'board', onClick: () => switchView('board') }, '便签板'),
                h('button', { type: 'button', className: 'nav-tab' + (view === 'trash' ? ' active' : ''), 'data-view': 'trash', onClick: () => switchView('trash') }, '垃圾桶', trashNotes.length > 0 ? h('span', { className: 'popup-badge' }, String(trashNotes.length)) : null),
              ),
            ),
            h('div', { className: 'global-search-wrap', ref: searchWrapRef },
              h('div', { className: 'global-search-box' },
                h(Icon, { name: 'search', size: 14.5 }),
                h('input', {
                  ref: searchInputRef, id: 'globalSearchInput', type: 'text', value: searchQuery, placeholder: '全局搜索待办与已完成（试试“设计”或“上线”）…', autoComplete: 'off',
                  'aria-label': '全局搜索待办与已完成', onFocus: () => applySearchOpen(true),
                  onChange: (event) => { setSearchQuery(event && event.target ? event.target.value : ''); applySearchOpen(true); },
                }),
                h('button', { type: 'button', id: 'globalSearchClear', className: 'clear-btn' + (searchQuery ? ' show' : ''), title: '清空', 'aria-label': '清空全局搜索', onClick: clearSearch }, h(Icon, { name: 'x', size: 11, style: { strokeWidth: 2.4 } })),
                !searchQuery ? h('span', { className: 'kbd kbd-hint' }, '⌘K') : null,
              ),
              h('div', { className: 'global-search-dropdown' + (searchOpen ? ' open' : ''), 'aria-label': '全局搜索结果' },
                h('div', { className: 'gs-header' },
                  h('span', null, sq
                    ? ['搜索 “', h('strong', { key: 'q' }, trimmedSearch), '” · 共 ', h('strong', { key: 'n' }, String(searchMatches.length)), ` 条（待办 ${searchTodoCount} / 已完成 ${searchDoneCount}）`]
                    : ['全部便签速览 · 共 ', h('strong', { key: 'n' }, String(searchMatches.length)), ` 条（待办 ${searchTodoCount} / 已完成 ${searchDoneCount}）`]),
                  h('span', { className: 'kbd' }, '点击条目打开弹窗'),
                ),
                h('div', { className: 'gs-list' },
                  searchMatches.length === 0
                    ? h('div', { className: 'gs-empty' }, '未在「待办」或「已完成」中找到相关便签')
                    : searchMatches.map((note) => h('div', { key: note.id, className: 'gs-item', 'data-gs-id': note.id, onClick: () => openEditor(note) },
                        statusTag(note.status),
                        h('div', { className: 'gs-item-main' },
                          h('div', { className: 'gs-item-title-row' },
                            h('span', { className: 'gs-color-dot', style: { background: `var(--note-${note.color || 'yellow'}-dot)` } }),
                            h('span', { className: 'gs-item-title' }, highlightText(note.title || '无标题便签', sq)),
                          ),
                          h('div', { className: 'gs-item-excerpt' }, highlightText(plainText(note), sq)),
                        ),
                        h('div', { className: 'gs-item-actions' },
                          h('button', {
                            type: 'button', className: 'gs-flip-btn' + (note.status === 'completed' ? ' to-todo' : ''), title: '快捷转换状态',
                            'data-gs-flip': note.id,
                            onClick: (event) => { if (event) event.stopPropagation(); applyStatus(note.id, note.status === 'todo' ? 'completed' : 'todo'); },
                          }, note.status === 'completed' ? '转为待办' : '标为完成'),
                        ),
                      )),
                ),
              ),
            ),
            h('div', { className: 'topbar-right' },
              h('button', { type: 'button', className: 'sidebar-toggle-btn folder-toggle', title: folder || '选择便签文件夹', 'aria-label': '便签文件夹', onClick: openFolderModal },
                h(Icon, { name: 'folder', size: 14 }),
                h('span', { className: 'folder-label' }, folderLabel),
              ),
              h('button', { type: 'button', className: 'sidebar-toggle-btn' + (view === 'board' && sidebarOpen ? ' active' : ''), id: 'sidebarToggleBtn', title: '展开/收起已完成侧栏', onClick: toggleSidebar },
                h(Icon, { name: 'sidebar', size: 14 }),
                h('span', null, '已完成'),
                h('span', { className: 'count-pill' }, String(completedAll.length)),
              ),
              h('button', { type: 'button', className: 'icon-btn', id: 'themeToggle', title: '切换亮/暗主题', 'aria-label': '切换亮/暗主题', onClick: toggleTheme },
                h(Icon, { name: theme === 'dark' ? 'sun' : 'moon', size: 15 }),
              ),
              h('button', { type: 'button', className: 'btn-primary', id: 'addNoteBtn', onClick: createNewNote },
                h(Icon, { name: 'plus', size: 13, style: { strokeWidth: 2.5 } }),
                '新建',
              ),
            ),
          );
        }
  
        function renderEmptyHint(extraButton) {
          let icon = '🎉';
          let lines;
          if (view === 'trash') {
            icon = '🗑️';
            lines = ['垃圾桶是空的。', h('br', { key: 'br' }), '删除的便签会先来到这里，可恢复或彻底删除。'];
          } else if (completedAll.length === 0) {
            icon = '📝';
            lines = ['还没有便签。', h('br', { key: 'br' }), '点击右上角「新建」记下第一条吧。'];
          } else {
            lines = ['当前待办便签已全部完成！', h('br', { key: 'br' }), '点击右上角「新建」或从右侧已完成侧栏滑回。'];
          }
          return h('div', { className: 'board-empty-hint' },
            h('div', { style: { fontSize: '28px' } }, icon),
            h('div', null, ...lines),
            extraButton || null,
          );
        }
  
        function renderBoardView() {
          const list = view === 'trash' ? trashNotes : todoNotes;
          return h('main', { className: 'view active', id: 'view-board' },
            h('div', { className: 'board-stage', id: 'boardStage' },
              loading
                ? h('div', { className: 'board-empty-hint' }, h('div', { style: { fontSize: '28px' } }, '🗒️'), h('div', null, '正在读取便签…'))
                : loadError
                  ? h('div', { className: 'board-empty-hint' },
                      h('div', { style: { fontSize: '28px' } }, '⚠️'),
                      h('div', null, loadError),
                      h('button', { type: 'button', className: 'btn-primary', style: { borderRadius: '10px' }, onClick: retryLoad }, '重试'),
                    )
                  : list.length === 0
                    ? renderEmptyHint()
                    : list.map((note) => (view === 'trash'
                      ? h(TrashNoteCard, { key: note.id, note, onRestore: (id) => restoreFromTrash(id), onPurge: openPurgeConfirm })
                      : h(BoardNoteCard, {
                          key: note.id, note, onOpen: openEditor, onStatus: (id, target) => applyStatus(id, target),
                          onColor: changeColor, onPin: togglePin, onDelete: (id) => moveToTrash(id), onToggleCheck: toggleCardCheck,
                        }))),
            ),
          );
        }
  
        function renderSidebar() {
          return h('aside', { className: 'completed-sidebar', id: 'completedSidebar', 'aria-label': '已完成便签侧栏' },
            h('div', { className: 'sidebar-head' },
              h('div', { className: 'sidebar-title-wrap' },
                h('span', { className: 'status-tag completed' }, '【已完成】'),
                h('span', null, '归档侧栏'),
                h('span', { className: 'popup-badge' }, String(completedAll.length)),
              ),
              h('div', { className: 'sidebar-head-actions' },
                h('button', { type: 'button', className: 'sort-btn', id: 'sidebarSortBtn', title: '切换完成时间排序', onClick: () => { setArchiveLimit(ARCHIVE_PAGE_SIZE); toggleSidebarSort(); } }, h('span', null, sidebarSort === 'desc' ? '最新优先 ↓' : '最早优先 ↑')),
                h('button', { type: 'button', className: 'icon-btn', style: { width: 28, height: 28 }, id: 'sidebarCloseBtn', title: '收起', 'aria-label': '收起已完成侧栏', onClick: closeSidebar }, h(Icon, { name: 'x', size: 14 })),
              ),
            ),
            h('div', { className: 'sidebar-search-wrap' },
              h('div', { className: 'sidebar-search-box' },
                h(Icon, { name: 'search', size: 13.5 }),
                h('input', {
                  ref: sidebarInputRef, id: 'sidebarSearchInput', type: 'text', value: sidebarQuery, placeholder: '仅搜索已完成侧栏…', autoComplete: 'off', 'aria-label': '仅搜索已完成侧栏',
                  onChange: (event) => { setArchiveLimit(ARCHIVE_PAGE_SIZE); setSidebarQuery(event && event.target ? event.target.value : ''); },
                }),
                h('button', { type: 'button', id: 'sidebarSearchClear', className: 'clear-btn' + (sidebarQuery ? ' show' : ''), title: '清空', 'aria-label': '清空已完成侧栏搜索', onClick: () => { setArchiveLimit(ARCHIVE_PAGE_SIZE); clearSidebarSearch(); } }, h(Icon, { name: 'x', size: 10.5, style: { strokeWidth: 2.5 } })),
              ),
              h('div', { className: 'sidebar-search-meta' },
                h('span', { className: 'scope-chip' }, '● 仅搜已完成（点击卡片可编辑）'),
                h('span', { id: 'sidebarFilterHint' }, sidebarHint),
              ),
            ),
            h('div', { className: 'sidebar-list', id: 'sidebarList' },
              completedAll.length === 0
                ? h('div', { className: 'sidebar-empty' }, '暂无已完成便签。', h('br'), '把任意便签滑到「已完成」就会按时间收录在此。')
                : sidebarFiltered.length === 0
                  ? h('div', { className: 'sidebar-empty' }, '已完成侧栏中未找到', h('br'), '匹配 “', h('strong', null, sidebarQuery.trim()), '” 的条目。')
                  : sidebarGroups.map((entry) => {
                      if (entry.label !== undefined) return h('div', { key: entry.key, className: 'date-group-label' }, entry.label);
                      const note = entry.note;
                      return h('div', { key: entry.key, className: 'completed-card', 'data-cid': note.id, 'data-color': note.color || 'yellow' },
                        h('div', { className: 'cc-body', title: '点击弹出居中编辑弹窗', onClick: () => openEditor(note) },
                          h('div', { className: 'cc-top' },
                            h('div', { className: 'cc-title' }, highlightText(note.title || '无标题便签', sidebarQ)),
                            h('button', { type: 'button', className: 'cc-del-btn', title: '删除', 'aria-label': `删除便签：${note.title || '无标题便签'}`, onClick: (event) => { if (event) event.stopPropagation(); moveToTrash(note.id); } }, h(Icon, { name: 'x', size: 13 })),
                          ),
                          h('div', { className: 'cc-excerpt' }, highlightText(plainText(note), sidebarQ)),
                          h('div', { className: 'cc-time-row' },
                            h('span', null, '完成于 ' + (formatClock(note.completed || note.created) || '—')),
                            h('span', null, noteTags(note).slice(0, 2).map((tag) => '#' + tag).join(' ')),
                          ),
                        ),
                        h('div', { className: 'cc-footer' },
                          h('span', { style: { fontSize: '10.5px', color: 'var(--n-sub)', fontWeight: 580 } }, '灵活切换'),
                          h(StatusSwitch, { status: note.status, compact: true, onChange: (target) => applyStatus(note.id, target) }),
                        ),
                      );
                    }),
              archivePage.hasMore
                ? h('button', {
                    type: 'button', className: 'sidebar-load-more', id: 'sidebarLoadMore',
                    title: '加载更多已完成便签',
                    onClick: () => setArchiveLimit(archivePage.nextLimit),
                  }, `加载更多（已显示 ${archivePage.loaded} / ${archivePage.total}）`)
                : null,
            ),
          );
        }
      return h('div', { ref: rootRef, className: rootClass, 'data-theme': theme },
        h('style', null, NOTES_CSS),
        h('div', { className: 'ctr-board-scroll' },
          renderTopbar(),
          renderBoardView(),
        ),
        renderSidebar(),
        draft
          ? h(EditorModal, {
              key: draft.id, draft, saveError, onChange: updateDraft,
              onStatus: (target) => applyStatus(draft.id, target),
              onColor: (color) => changeColor(draft.id, color),
              onPin: () => togglePin(draft.id),
              onDelete: () => moveToTrash(draft.id),
              onClose: closeEditor,
            })
          : null,
        folderOpen
          ? h(FolderModal, {
              folder, folderDraft, folderError, folderBusy, serverWarning, fileErrors,
              onDraftChange: setFolderDraft, onPick: pickFolder, onApply: applyFolderPath, onClose: closeFolderModal,
            })
          : null,
        confirmPurge
          ? h(PurgeModal, { note: confirmPurge, busy: purgeBusy, onCancel: closePurgeConfirm, onConfirm: confirmPurgeNow })
          : null,
        h('div', { className: 'toast' + (toast ? ' show' : '') + (toast && toast.kind === 'error' ? ' is-error' : ''), id: 'toast', role: 'status' },
          h('span', { id: 'toastText' }, toast ? toast.message : ''),
          toast && toast.undo ? h('button', { type: 'button', className: 'toast-undo', id: 'toastUndo', onClick: undoToast }, '撤销') : null,
        ),
      );
    }

    return { NotesPage, __modalTest: modalExports.__test };
  },
});
