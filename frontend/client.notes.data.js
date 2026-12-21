/**
 * Sticky notes workspace hook (data/actions layer).
 *
 * Owns folder state, the Markdown-backed note list, serialized autosave queue,
 * per-session UI state (view/search/sidebar/theme), modal/trash actions, toast
 * undo and global shortcuts. Rendering lives in client.notes.page.js and the
 * dedicated cards/modals chunks.
 */
window.__ModuleLoader__.load({
  id: '@local/dsh-context-trimmer',
  chunk: 'client.notes.data.js',
  deps: ['./client.notes.shared.js'],
  factory(require) {
    const React = require('react');
    const { useState, useEffect, useRef } = React;
    const { COLOR_META, errText, detectTheme, notesApi, noteTags, parseTasks, serializeTasks, sget } = require('./client.notes.shared.js');

  function useNotesWorkspace(ctx, workspaceRef) {
        const [theme, setTheme] = useState(detectTheme);
        const [loading, setLoading] = useState(true);
        const [loadError, setLoadError] = useState('');
        const [folder, setFolderState] = useState('');
        const [folderDraft, setFolderDraft] = useState('');
        const [folderOpen, setFolderOpenState] = useState(false);
        const [folderBusy, setFolderBusy] = useState(false);
        const [folderError, setFolderError] = useState('');
        const [fileErrors, setFileErrors] = useState([]);
        const [serverWarning, setServerWarning] = useState('');
        const [notes, setNotesState] = useState([]);
        const [view, setView] = useState('board');
        const [sidebarOpen, setSidebarOpen] = useState(() => { try { return window.innerWidth >= 1080; } catch { return true; } });
        const [sidebarQuery, setSidebarQuery] = useState('');
        const [sidebarSort, setSidebarSort] = useState('desc');
        const [searchQuery, setSearchQuery] = useState('');
        const [searchOpen, setSearchOpenState] = useState(false);
        const [draft, setDraftState] = useState(null);
        const [saveError, setSaveError] = useState('');
        const [toast, setToastState] = useState(null);
        const [confirmPurge, setConfirmPurgeState] = useState(null);
        const [purgeBusy, setPurgeBusy] = useState(false);
        const [rootWidth, setRootWidth] = useState(() => { try { return window.innerWidth; } catch { return 1440; } });
  
        const rootRef = useRef(null);
        const sidebarTouchedRef = useRef(false);
        const aliveRef = useRef(true);
        const notesRef = useRef([]);
        const folderRef = useRef('');
        const folderOpenRef = useRef(false);
        const draftRef = useRef(null);
        const dirtyRef = useRef(false);
        const toastRef = useRef(null);
        const toastTimerRef = useRef(null);
        const searchOpenRef = useRef(false);
        const confirmRef = useRef(null);
        const purgeBusyRef = useRef(false);
        const versionsRef = useRef(new Map());
        const seqRef = useRef(new Map());
        const timersRef = useRef(new Map());
        const saveChainRef = useRef(Promise.resolve());
        const pendingSavesRef = useRef(0);
        const creatingRef = useRef(false);
        const toastSeqRef = useRef(0);
        const searchWrapRef = useRef(null);
        const searchInputRef = useRef(null);
        const sidebarInputRef = useRef(null);
  
        function applyNotes(next) { notesRef.current = next; setNotesState(next); }
        function applyFolder(next) { folderRef.current = next; setFolderState(next); }
        function applyDraft(next) { draftRef.current = next; setDraftState(next); }
        function applySearchOpen(next) { searchOpenRef.current = next; setSearchOpenState(next); }
        function applyFolderOpen(next) { folderOpenRef.current = next; setFolderOpenState(next); }
        function applyConfirmPurge(next) { confirmRef.current = next; setConfirmPurgeState(next); }
        function setDirtyFlag(next) { dirtyRef.current = next; }
        function clearTimer(id) {
          const timer = timersRef.current.get(id);
          if (timer) { clearTimeout(timer); timersRef.current.delete(id); }
        }
        function bumpSeq(id) {
          const next = (seqRef.current.get(id) || 0) + 1;
          seqRef.current.set(id, next);
          return next;
        }
        function showToast(message, undo = null, kind = 'normal', duration) {
          toastSeqRef.current += 1;
          const next = { id: toastSeqRef.current, message, undo: typeof undo === 'function' ? undo : null, kind };
          toastRef.current = next;
          setToastState(next);
          if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
          toastTimerRef.current = setTimeout(() => {
            if (toastRef.current && toastRef.current.id === next.id) { toastRef.current = null; setToastState(null); }
          }, duration || (next.undo ? 3600 : 2000));
        }
        function dismissToast() {
          if (toastTimerRef.current) { clearTimeout(toastTimerRef.current); toastTimerRef.current = null; }
          toastRef.current = null;
          setToastState(null);
        }
        function undoToast() {
          const current = toastRef.current;
          if (!current || !current.undo) return;
          dismissToast();
          try { Promise.resolve(current.undo()).catch(() => {}); } catch { /* ignore */ }
        }
  
        function enqueueTask(task) {
          const previous = saveChainRef.current;
          const next = (async () => { try { await previous; } catch { /* previous failure does not block later work */ } return task(); })();
          saveChainRef.current = next.catch(() => {});
          return next;
        }
  
        function notePayload(note) {
          return {
            id: note.id, title: note.title || '', kind: note.kind || 'text', status: note.status || 'todo',
            color: note.color || 'yellow', pinned: note.pinned === true, tags: noteTags(note).slice(), body: note.body || '',
          };
        }
  
        function applySaved(id, snapshotSeq, saved, wasEditing) {
          versionsRef.current.set(id, saved.updated);
          let canonical;
          if (draftRef.current && draftRef.current.id === id) {
            const currentDraft = draftRef.current;
            if ((seqRef.current.get(id) || 0) === snapshotSeq) {
              const replacement = { ...saved, tags: noteTags(saved).slice() };
              draftRef.current = replacement;
              setDraftState(replacement);
              setDirtyFlag(false);
              canonical = replacement;
            } else {
              const merged = {
                ...currentDraft, updated: saved.updated, created: saved.created,
                completed: saved.status === currentDraft.status ? saved.completed : currentDraft.completed,
                trashed: saved.trashed === true, trashedAt: saved.trashedAt || null,
              };
              draftRef.current = merged;
              setDraftState(merged);
              canonical = merged;
            }
          } else {
            const current = notesRef.current.find((n) => n.id === id);
            if (current && (seqRef.current.get(id) || 0) !== snapshotSeq) {
              canonical = {
                ...current, updated: saved.updated, created: saved.created,
                completed: saved.status === current.status ? saved.completed : current.completed,
              };
            } else {
              canonical = { ...saved, tags: noteTags(saved).slice() };
            }
          }
          const list = notesRef.current;
          const index = list.findIndex((n) => n.id === id);
          if (index === -1) applyNotes([canonical, ...list]);
          else { const next = list.slice(); next[index] = canonical; applyNotes(next); }
        }
  
        function saveNote(id, options = {}) {
          pendingSavesRef.current += 1;
          let tracked;
          const queued = enqueueTask(async () => {
            const editingNow = draftRef.current && draftRef.current.id === id;
            const source = editingNow ? draftRef.current : notesRef.current.find((n) => n.id === id);
            if (!source || source.trashed) return null;
            const snapshotSeq = seqRef.current.get(id) || 0;
            const res = await notesApi('save', { note: notePayload(source), expectedUpdated: versionsRef.current.get(id) });
            if (aliveRef.current) { applySaved(id, snapshotSeq, res.note, editingNow); setSaveError(''); }
            return res.note;
          });
          tracked = queued.then((value) => { pendingSavesRef.current -= 1; return value; }, (error) => {
            pendingSavesRef.current -= 1;
            const message = errText(error);
            if (aliveRef.current) {
              setSaveError(message);
              if (!options.silentError) showToast('保存失败：' + message, null, 'error', 4500);
            }
            throw error;
          });
          saveChainRef.current = tracked.catch(() => {});
          return tracked;
        }
  
        function updateDraft(patch, options = {}) {
          const current = draftRef.current;
          if (!current) return;
          const partial = typeof patch === 'function' ? patch(current) : patch;
          const next = { ...current, ...partial };
          bumpSeq(current.id);
          draftRef.current = next;
          setDraftState(next);
          setDirtyFlag(true);
          setSaveError('');
          if (options.immediate) {
            clearTimer(current.id);
            saveNote(current.id).catch(() => {});
          } else {
            clearTimer(current.id);
            const timer = setTimeout(() => { timersRef.current.delete(current.id); saveNote(current.id).catch(() => {}); }, options.delay || 420);
            timersRef.current.set(current.id, timer);
          }
        }
  
        function updateCanonical(id, patch, options = {}) {
          const current = notesRef.current.find((n) => n.id === id);
          if (!current) return Promise.resolve(null);
          const partial = typeof patch === 'function' ? patch(current) : patch;
          const next = { ...current, ...partial };
          bumpSeq(id);
          applyNotes(notesRef.current.map((n) => (n.id === id ? next : n)));
          if (options.immediate === false) return Promise.resolve(next);
          clearTimer(id);
          return saveNote(id).catch(() => null);
        }
  
        function getEffectiveNote(id) {
          if (draftRef.current && draftRef.current.id === id) return draftRef.current;
          return notesRef.current.find((n) => n.id === id) || null;
        }
  
        /* ------------------------------------------------------------ server IO */
        function hydrateFromResponse(res, resetVersions = true) {
          const list = Array.isArray(res.notes) ? res.notes : [];
          applyFolder(typeof res.folder === 'string' ? res.folder : '');
          if (resetVersions) versionsRef.current = new Map(list.map((n) => [n.id, n.updated]));
          else for (const n of list) versionsRef.current.set(n.id, n.updated);
          applyNotes(list);
          setFileErrors(Array.isArray(res.errors) ? res.errors : []);
          setServerWarning(typeof res.warning === 'string' ? res.warning : '');
        }
  
        async function reloadFromServer(silent = true) {
          if (!aliveRef.current) return;
          if (draftRef.current || pendingSavesRef.current > 0 || folderOpenRef.current || confirmRef.current || creatingRef.current) return;
          if (!folderRef.current) return;
          try {
            const res = await notesApi('list', {});
            if (!aliveRef.current || draftRef.current || pendingSavesRef.current > 0 || folderOpenRef.current || confirmRef.current) return;
            hydrateFromResponse(res, true);
          } catch (err) {
            if (!silent && aliveRef.current) showToast('刷新便签失败：' + errText(err), null, 'error', 4000);
          }
        }
  
        async function pickFolder() {
          if (folderBusy) return;
          const workspace = (workspaceRef && workspaceRef.current) || sget(ctx, 'uiWorkspace');
          if (!workspace || typeof workspace.pickDirectory !== 'function') {
            setFolderError('当前环境没有可用的文件夹选择器；请直接输入文件夹绝对路径。');
            return;
          }
          setFolderError('');
          try {
            const picked = await workspace.pickDirectory();
            if (picked) { updateFolderDraft(String(picked)); setFolderError(''); }
          } catch (err) {
            setFolderError('选择文件夹失败：' + errText(err));
          }
        }
  
        async function applyFolderPath() {
          if (folderBusy) return;
          const target = folderDraft.trim();
          if (!target) { setFolderError('请先填写或选择一个便签文件夹。'); return; }
          setFolderBusy(true);
          setFolderError('');
          try {
            await saveChainRef.current.catch(() => {});
            const res = await notesApi('folder', { path: target });
            if (!aliveRef.current) return;
            seqRef.current = new Map();
            for (const timer of timersRef.current.values()) clearTimeout(timer);
            timersRef.current.clear();
            hydrateFromResponse(res, true);
            const resolved = typeof res.folder === 'string' ? res.folder : target;
            setFolderDraft(resolved);
            applyFolderOpen(false);
            setLoadError('');
            setLoading(false);
            setView('board');
            if (Array.isArray(res.errors) && res.errors.length > 0) showToast(`已设置文件夹，但有 ${res.errors.length} 个文件未能读取`, null, 'error', 4500);
            else showToast('便签文件夹已设置');
          } catch (err) {
            setFolderError(errText(err));
          } finally {
            if (aliveRef.current) setFolderBusy(false);
          }
        }
  
        async function createNewNote() {
          if (!folderRef.current) { setFolderDraft(''); setFolderError(''); applyFolderOpen(true); return; }
          if (creatingRef.current) return;
          creatingRef.current = true;
          setView('board');
          applySearchOpen(false);
          const color = COLOR_META[notesRef.current.length % COLOR_META.length].key;
          pendingSavesRef.current += 1;
          try {
            const res = await enqueueTask(() => notesApi('save', {
              note: { title: '', kind: 'text', status: 'todo', color, pinned: false, tags: ['待办'], body: '' },
            }));
            const saved = { ...res.note, tags: noteTags(res.note).slice() };
            versionsRef.current.set(saved.id, saved.updated);
            seqRef.current.set(saved.id, 0);
            applyNotes([saved, ...notesRef.current.filter((n) => n.id !== saved.id)]);
            openEditor(saved);
          } catch (err) {
            if (aliveRef.current) showToast('新建便签失败：' + errText(err), null, 'error', 4500);
          } finally {
            pendingSavesRef.current -= 1;
            creatingRef.current = false;
          }
        }
  
        async function moveToTrash(id) {
          const source = getEffectiveNote(id);
          if (!source) return;
          clearTimer(id);
          if (draftRef.current && draftRef.current.id === id) setDirtyFlag(false);
          try {
            await saveChainRef.current.catch(() => {});
            const res = await notesApi('trash', { id });
            if (!aliveRef.current) return;
            versionsRef.current.set(id, res.note.updated);
            seqRef.current.set(id, 0);
            if (draftRef.current && draftRef.current.id === id) {
              applyDraft(null); setSaveError(''); setDirtyFlag(false);
            }
            const list = notesRef.current;
            const index = list.findIndex((n) => n.id === id);
            const next = list.slice();
            if (index >= 0) next[index] = { ...res.note };
            else next.push({ ...res.note });
            applyNotes(next);
            showToast('已移入垃圾桶', () => restoreFromTrash(id, { silent: true }));
          } catch (err) {
            if (aliveRef.current) showToast('移入垃圾桶失败：' + errText(err), null, 'error', 4500);
          }
        }
  
        async function restoreFromTrash(id, options = {}) {
          try {
            const res = await notesApi('restore', { id });
            if (!aliveRef.current) return null;
            versionsRef.current.set(id, res.note.updated);
            seqRef.current.set(id, 0);
            const list = notesRef.current;
            const index = list.findIndex((n) => n.id === id);
            const next = list.slice();
            if (index >= 0) next[index] = { ...res.note };
            else next.push({ ...res.note });
            applyNotes(next);
            if (!options.silent) showToast('已恢复便签');
            return res.note;
          } catch (err) {
            if (aliveRef.current) showToast('恢复失败：' + errText(err), null, 'error', 4500);
            return null;
          }
        }
  
        async function confirmPurgeNow() {
          const target = confirmRef.current;
          if (!target || purgeBusyRef.current) return;
          purgeBusyRef.current = true;
          setPurgeBusy(true);
          try {
            await saveChainRef.current.catch(() => {});
            await notesApi('purge', { id: target.id });
            if (!aliveRef.current) return;
            clearTimer(target.id);
            versionsRef.current.delete(target.id);
            seqRef.current.delete(target.id);
            applyConfirmPurge(null);
            applyNotes(notesRef.current.filter((n) => n.id !== target.id));
            showToast('已彻底删除便签');
          } catch (err) {
            if (aliveRef.current) showToast('彻底删除失败：' + errText(err), null, 'error', 4500);
          } finally {
            purgeBusyRef.current = false;
            if (aliveRef.current) setPurgeBusy(false);
          }
        }
  
        function applyStatus(id, target, options = {}) {
          const source = getEffectiveNote(id);
          if (!source || source.status === target) return;
          const previousStatus = source.status;
          const patch = { status: target, completed: target === 'completed' ? new Date().toISOString() : null };
          const editing = draftRef.current && draftRef.current.id === id;
          if (editing) updateDraft(patch, { immediate: true });
          else {
            updateCanonical(id, patch);
            if (target === 'completed') setSidebarOpen(true);
          }
          if (!options.silent) {
            const message = target === 'completed' ? '已移至「已完成」侧栏' : '已转回「待办」便签板';
            showToast(message, () => applyStatus(id, previousStatus, { silent: true }));
          }
        }
  
        function changeColor(id, color) {
          const editing = draftRef.current && draftRef.current.id === id;
          if (editing) updateDraft({ color }, { immediate: true });
          else updateCanonical(id, { color });
        }
  
        function togglePin(id) {
          const source = getEffectiveNote(id);
          if (!source) return;
          const next = !(source.pinned === true);
          const editing = draftRef.current && draftRef.current.id === id;
          if (editing) updateDraft({ pinned: next }, { immediate: true });
          else updateCanonical(id, { pinned: next });
          showToast(next ? '已置顶便签' : '已取消置顶');
        }
  
        function toggleCardCheck(id, index) {
          const source = getEffectiveNote(id);
          if (!source || source.kind !== 'checklist') return;
          const items = parseTasks(source.body);
          if (index < 0 || index >= items.length) return;
          items[index].done = !items[index].done;
          const body = serializeTasks(items);
          const editing = draftRef.current && draftRef.current.id === id;
          if (editing) updateDraft({ body }, { immediate: true });
          else updateCanonical(id, { body });
        }
  
        /* ------------------------------------------------------------ modal crud */
        function openEditor(noteOrId) {
          const found = typeof noteOrId === 'string' ? notesRef.current.find((n) => n.id === noteOrId) : noteOrId;
          if (!found || found.trashed) return;
          const canonical = notesRef.current.find((n) => n.id === found.id);
          if (!canonical) return;
          if (!versionsRef.current.has(canonical.id)) versionsRef.current.set(canonical.id, canonical.updated);
          const next = { ...canonical, tags: noteTags(canonical).slice() };
          applyDraft(next);
          setSaveError('');
          setDirtyFlag(false);
          applySearchOpen(false);
        }
  
        async function closeEditor() {
          const current = draftRef.current;
          if (!current) return;
          const id = current.id;
          clearTimer(id);
          if (dirtyRef.current) {
            try { await saveNote(id); } catch { return; }
          }
          if (draftRef.current && draftRef.current.id === id) {
            applyDraft(null); setSaveError(''); setDirtyFlag(false);
          }
        }
  
        function clearSearch() {
          setSearchQuery('');
          if (searchInputRef.current) { try { searchInputRef.current.focus(); } catch { /* ignore */ } }
          applySearchOpen(true);
        }
        function toggleTheme() {
          const next = theme === 'dark' ? 'light' : 'dark';
          setTheme(next);
          showToast(next === 'dark' ? '已切换暗夜模式' : '已切换纸感亮色');
        }
        function switchView(next) {
          setView(next);
          applySearchOpen(false);
        }
        function toggleSidebar() {
          sidebarTouchedRef.current = true;
          if (view === 'board') setSidebarOpen((value) => !value);
          else { setView('board'); setSidebarOpen(true); }
        }
        function closeSidebar() { sidebarTouchedRef.current = true; setSidebarOpen(false); }
        function toggleSidebarSort() { setSidebarSort((value) => (value === 'desc' ? 'asc' : 'desc')); }
        function clearSidebarSearch() {
          setSidebarQuery('');
          if (sidebarInputRef.current) { try { sidebarInputRef.current.focus(); } catch { /* ignore */ } }
        }
        function openFolderModal() {
          setFolderDraft(folderRef.current || '');
          setFolderError('');
          applyFolderOpen(true);
        }
        function closeFolderModal() {
          if (folderBusy) return;
          if (!folderRef.current) return;
          applyFolderOpen(false);
          setFolderError('');
        }
        function openPurgeConfirm(note) { applyConfirmPurge(note); }
        function closePurgeConfirm() { if (!purgeBusyRef.current) applyConfirmPurge(null); }
  
        function retryLoad() {
          setLoadError('');
          setLoading(true);
          notesApi('list', {}).then((res) => {
            if (!aliveRef.current) return;
            hydrateFromResponse(res, true);
            setFolderDraft(typeof res.folder === 'string' ? res.folder : '');
            setLoading(false);
            if (!res.folder) applyFolderOpen(true);
          }).catch((error) => {
            if (aliveRef.current) { setLoadError(errText(error)); setLoading(false); }
          });
        }
  
        /* ---------------------------------------------------------------- effects */
        useEffect(() => {
          aliveRef.current = true;
          let cancelled = false;
          (async () => {
            try {
              const res = await notesApi('list', {});
              if (cancelled || !aliveRef.current) return;
              hydrateFromResponse(res, true);
              setFolderDraft(typeof res.folder === 'string' ? res.folder : '');
              setLoading(false);
              if (!res.folder) applyFolderOpen(true);
              if (Array.isArray(res.errors) && res.errors.length > 0) showToast(`有 ${res.errors.length} 个便签文件未能读取`, null, 'error', 4500);
            } catch (err) {
              if (cancelled || !aliveRef.current) return;
              setLoadError(errText(err));
              setLoading(false);
            }
          })();
          return () => {
            cancelled = true;
            aliveRef.current = false;
            for (const timer of timersRef.current.values()) clearTimeout(timer);
            timersRef.current.clear();
            if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
          };
        }, []);
  
        useEffect(() => {
          const element = rootRef.current;
          if (!element || typeof ResizeObserver === 'undefined') return undefined;
          const observer = new ResizeObserver((entries) => {
            for (const entry of entries) {
              const width = entry && entry.contentRect ? entry.contentRect.width : 0;
              if (width > 0) setRootWidth(width);
            }
          });
          observer.observe(element);
          return () => observer.disconnect();
        }, []);
  
        useEffect(() => {
          if (rootWidth > 0 && rootWidth < 1080 && !sidebarTouchedRef.current) setSidebarOpen(false);
        }, [rootWidth]);
  
        useEffect(() => {
          const refresh = () => {
            try { if (document.visibilityState === 'hidden') return; } catch { /* ignore */ }
            reloadFromServer(true);
          };
          window.addEventListener('focus', refresh);
          const interval = setInterval(refresh, 5000);
          return () => { window.removeEventListener('focus', refresh); clearInterval(interval); };
        }, []);
  
        useEffect(() => {
          const onDocumentClick = (event) => {
            if (searchWrapRef.current && !searchWrapRef.current.contains(event.target)) applySearchOpen(false);
          };
          document.addEventListener('mousedown', onDocumentClick);
          return () => document.removeEventListener('mousedown', onDocumentClick);
        }, []);
  
        useEffect(() => {
          const onKeyDown = (event) => {
            const key = String(event.key || '').toLowerCase();
            if (key === 'escape') {
              if (confirmRef.current) closePurgeConfirm();
              else if (draftRef.current) closeEditor();
              else if (folderOpenRef.current && folderRef.current) closeFolderModal();
              else if (searchOpenRef.current) { applySearchOpen(false); try { searchInputRef.current.blur(); } catch { /* ignore */ } }
            } else if ((event.metaKey || event.ctrlKey) && key === 'k') {
              event.preventDefault();
              applySearchOpen(true);
              try { searchInputRef.current.focus(); } catch { /* ignore */ }
            } else if (event.altKey && key === 'n') {
              event.preventDefault();
              createNewNote();
            }
          };
          window.addEventListener('keydown', onKeyDown);
          return () => window.removeEventListener('keydown', onKeyDown);
        }, [folderBusy]);


      function updateFolderDraft(value) {
        setFolderDraft(typeof value === 'string' ? value : '');
        if (folderError) setFolderError('');
      }

      return {
        theme, toggleTheme,
        loading, loadError, retryLoad,
        folder, folderDraft, setFolderDraft: updateFolderDraft, folderOpen, folderBusy, folderError, fileErrors, serverWarning,
        notes, view, switchView,
        sidebarOpen, sidebarQuery, setSidebarQuery, sidebarSort, toggleSidebarSort, toggleSidebar, closeSidebar, clearSidebarSearch,
        searchQuery, setSearchQuery, searchOpen, applySearchOpen, clearSearch, searchWrapRef, searchInputRef, sidebarInputRef,
        draft, saveError, updateDraft, openEditor, closeEditor,
        toast, undoToast,
        confirmPurge, purgeBusy, openPurgeConfirm, closePurgeConfirm, confirmPurgeNow,
        pickFolder, applyFolderPath, openFolderModal, closeFolderModal,
        createNewNote, moveToTrash, restoreFromTrash,
        applyStatus, changeColor, togglePin, toggleCardCheck,
        rootRef, rootWidth,
      };
    }

    return { useNotesWorkspace };
  },
});
