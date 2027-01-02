/**
 * Sticky notes client entry (package-local DSH client chunk root).
 *
 * This file is intentionally wiring only:
 *   styles  → client.notes.styles.js      scoped Memoir CSS + inject styles
 *   shared  → client.notes.shared.js      API client + pure helpers
 *   ui      → client.notes.ui.js          icons, status pill, highlight/tag
 *   data    → client.notes.data.js        useNotesWorkspace state/actions hook
 *   cards   → client.notes.cards.js       board + trash note cards
 *   modals  → client.notes.modals.js      editor, folder and purge modals
 *   page    → client.notes.page.js        notes page composition
 *   inject  → client.notes.inject.js      session-side injection selector
 */
window.__ModuleLoader__.load({
  id: '@local/dsh-context-trimmer',
  chunk: 'client.notes.js',
  deps: [
    './client.notes.styles.js',
    './client.notes.shared.js',
    './client.notes.ui.js',
    './client.notes.data.js',
    './client.notes.cards.js',
    './client.notes.modals.js',
    './client.notes.page.js',
    './client.notes.inject.js',
  ],
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const page = require('./client.notes.page.js');
    const inject = require('./client.notes.inject.js');
    const shared = require('./client.notes.shared.js');
    const PANEL_ID = shared.PANEL_ID;

    function NotesIcon(props) {
      const size = props && typeof props.size === 'number' ? props.size : 16;
      return h('svg', {
        width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true',
      },
        h('path', { d: 'M15.5 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L15.5 3Z' }),
        h('path', { d: 'M15 3v6h6' }),
        h('path', { d: 'M8 13h8M8 17h5' }),
      );
    }

    function registerNotesUi(ctx) {
      const disposers = [];
      const workspaceRef = { current: null };
      const Page = (props) => h(page.NotesPage, { ...props, ctx, workspaceRef });
      const slots = ctx && ctx.slots;
      if (!slots || typeof slots.inject !== 'function' || typeof slots.register !== 'function') return () => {};
      // The folder chooser lives in the optional client uiWorkspace service. It
      // is not a required plugin dependency, but capturing it through inject
      // guarantees the native dialog is reachable once the workspace UI loads.
      if (typeof ctx.inject === 'function') {
        try {
          const disposeWorkspace = ctx.inject(['uiWorkspace'], (scope) => {
            workspaceRef.current = scope && scope.uiWorkspace ? scope.uiWorkspace : null;
            if (scope && typeof scope.effect === 'function') {
              scope.effect(() => () => { workspaceRef.current = null; });
            }
          });
          if (typeof disposeWorkspace === 'function') disposers.push(disposeWorkspace);
        } catch { /* pickFolder falls back to ctx.get/ctx.uiWorkspace and reports a clear error */ }
      }
      disposers.push(slots.inject('sidebar.panellist', () => slots.register({
        name: 'sidebar.panellist',
        id: PANEL_ID,
        order: 19,
        label: () => '便签',
      }, NotesIcon)));
      disposers.push(slots.inject('main', () => slots.register({
        name: 'main',
        key: PANEL_ID,
        label: () => '便签',
      }, Page)));
      return () => {
        for (const dispose of disposers) {
          try { if (typeof dispose === 'function') dispose(); } catch { /* ignore */ }
        }
      };
    }

    return {
      registerNotesUi,
      NotesPage: page.NotesPage,
      NotesInjectSection: inject.NotesInjectSection,
      __injectTest: inject.__test,
      __modalTest: page.__modalTest,
      NotesIcon,
      __test: {
        parseTagsText: shared.parseTagsText,
        parseChecklistItems: shared.parseChecklistItems,
        checklistToMarkdown: shared.checklistToMarkdown,
      previewPlain: shared.previewPlain,
      apiUrl: shared.apiUrl,
      parseTasks: shared.parseTasks,
      parseCodeBody: shared.parseCodeBody,
      comparePinnedFirst: shared.comparePinnedFirst,
      pinnedFirst: shared.pinnedFirst,
      ARCHIVE_PAGE_SIZE: shared.ARCHIVE_PAGE_SIZE,
      compareCompleted: shared.compareCompleted,
      archiveSlice: shared.archiveSlice,
      },
    };
  },
});
