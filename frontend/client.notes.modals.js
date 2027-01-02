/**
 * Sticky notes modal layer: the theme-colored centered editor, folder setup and
 * permanent-delete confirmation. All are controlled components; workspace IO
 * stays in client.notes.data.js.
 */
window.__ModuleLoader__.load({
  id: '@local/dsh-context-trimmer',
  chunk: 'client.notes.modals.js',
  deps: ['./client.notes.shared.js', './client.notes.ui.js'],
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const { useEffect, useRef, useState } = React;
    let MarkdownText = null;
    let MarkdownDelegateProvider = null;
    try {
      const primitives = require('@deepseek-ai/dsh-client-ui-primitives/client');
      if (primitives && primitives.MarkdownText) MarkdownText = primitives.MarkdownText;
      if (primitives && primitives.MarkdownDelegateProvider) MarkdownDelegateProvider = primitives.MarkdownDelegateProvider;
    } catch { /* fallback below */ }
    const MARKDOWN_LABELS = {
      code: { copyLabel: '复制代码', copiedLabel: '已复制' },
      footnotes: '脚注',
    };
    const {
      COLOR_META, TYPE_META, noteTags, parseTasks, serializeTasks,
      parseCodeBody, composeCodeBody, formatShortTime,
    } = require('./client.notes.shared.js');
    const { Icon, StatusSwitch, statusTag } = require('./client.notes.ui.js');

    function defaultEditorMode(draft) {
      const title = String((draft && draft.title) || '').trim();
      const body = String((draft && draft.body) || '').trim();
      return title === '' && body === '' ? 'edit' : 'read';
    }

    function ReadMarkdown({ text, variant }) {
      if (!MarkdownText) {
        return h('pre', { className: 'note-read-fallback' }, text);
      }
      const body = h('div', { className: 'note-read-markdown' },
        h(MarkdownText, { text, labels: MARKDOWN_LABELS, variant: variant || 'body', omitHtml: true }),
      );
      if (!MarkdownDelegateProvider) return body;
      return h(MarkdownDelegateProvider, {
        openExternalLink: (href) => {
          if (typeof window !== 'undefined' && typeof window.open === 'function') {
            window.open(href, '_blank', 'noopener,noreferrer');
          }
        },
      }, body);
    }

    function EditorModal({ draft, saveError, onChange, onStatus, onColor, onPin, onDelete, onClose }) {
      const [mode, setMode] = useState(() => defaultEditorMode(draft));
      const [tagInput, setTagInput] = useState('');
      const [newTaskText, setNewTaskText] = useState('');
      const titleInputRef = useRef(null);
      const addInputRef = useRef(null);
      const isRead = mode === 'read';

      useEffect(() => {
        if (isRead) return undefined;
        const timer = setTimeout(() => {
          try { if (titleInputRef.current) titleInputRef.current.focus(); } catch { /* ignore */ }
        }, 140);
        return () => clearTimeout(timer);
      }, [isRead]);

      function changeKind(nextKind) {
        if (!draft || draft.kind === nextKind) return;
        let body = draft.body || '';
        if (nextKind === 'checklist') {
          const sourceText = draft.kind === 'code'
            ? (() => { const parsed = parseCodeBody(body); return [parsed.intro, parsed.code].filter(Boolean).join('\n'); })()
            : body;
          const lines = sourceText.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
          const items = lines.length ? lines.map((text) => ({ done: false, text })) : [{ done: false, text: '' }];
          body = serializeTasks(items);
        } else if (draft.kind === 'checklist') {
          body = parseTasks(draft.body).map((item) => item.text).join('\n');
        } else if (draft.kind === 'code' && nextKind !== 'code') {
          const parsed = parseCodeBody(draft.body);
          body = [parsed.intro, parsed.code].filter(Boolean).join('\n');
        }
        onChange({ kind: nextKind, body }, { immediate: true });
        setNewTaskText('');
      }

      function addTaskFromInput() {
        const text = newTaskText.trim();
        if (!text) return;
        const items = parseTasks(draft.body);
        items.push({ done: false, text });
        onChange({ body: serializeTasks(items) }, { immediate: true });
        setNewTaskText('');
      }
      function updateTaskText(index, text) {
        const items = parseTasks(draft.body);
        if (index < 0 || index >= items.length) return;
        items[index].text = text;
        onChange({ body: serializeTasks(items) });
      }
      function toggleModalTask(index) {
        const items = parseTasks(draft.body);
        if (index < 0 || index >= items.length) return;
        items[index].done = !items[index].done;
        onChange({ body: serializeTasks(items) }, { immediate: true });
      }
      function removeModalTask(index) {
        const items = parseTasks(draft.body);
        items.splice(index, 1);
        onChange({ body: serializeTasks(items) }, { immediate: true });
      }
      function addTagFromInput() {
        const raw = tagInput.trim();
        if (!raw) return;
        const value = raw.replace(/^#+/, '').trim();
        if (!value) return;
        const tags = noteTags(draft);
        if (!tags.includes(value)) onChange({ tags: [...tags, value] }, { immediate: true });
        setTagInput('');
      }
      function removeTag(index) {
        onChange({ tags: noteTags(draft).filter((_, i) => i !== index) }, { immediate: true });
      }

      const tasks = draft.kind === 'checklist' ? parseTasks(draft.body) : [];
      const doneCount = tasks.filter((item) => item.done).length;
      return h('div', {
        className: 'modal-backdrop open', id: 'editorBackdrop', 'aria-hidden': 'false',
      },
        h('div', { className: 'editor-modal note-editor-modal', id: 'editorModal', role: 'dialog', 'aria-modal': 'true', 'aria-label': isRead ? '阅读便签' : '编辑便签', 'data-color': draft.color || 'yellow', 'data-mode': mode },
          h('div', { className: 'modal-head' },
            h('div', { className: 'modal-head-left' },
              statusTag(draft.status),
              h('div', { className: 'modal-swatches', id: 'modalSwatches' }, COLOR_META.map((c) =>
                h('button', {
                  key: c.key, type: 'button', className: 'swatch-dot' + (draft.color === c.key ? ' active' : ''),
                  style: { background: `var(--note-${c.key}-dot)` }, title: c.name, 'aria-label': `颜色：${c.name}`, 'data-mcolor': c.key,
                  onClick: () => onColor(c.key),
                }))),
            ),
            h('div', { className: 'modal-head-right' },
              h('div', { className: 'note-mode-switch', role: 'group', 'aria-label': '便签模式' },
                h('button', {
                  type: 'button', className: 'note-mode-btn' + (isRead ? ' active' : ''), 'aria-pressed': isRead ? 'true' : 'false',
                  title: '阅读模式：渲染 Markdown', onClick: () => setMode('read'),
                }, '阅读'),
                h('button', {
                  type: 'button', className: 'note-mode-btn' + (!isRead ? ' active' : ''), 'aria-pressed': !isRead ? 'true' : 'false',
                  title: '编辑模式：显示 Markdown 原始标记', onClick: () => setMode('edit'),
                }, '编辑'),
              ),
              draft.status === 'completed'
                ? null
                : h('button', { type: 'button', className: 'icon-btn', id: 'modalPinBtn', title: draft.pinned ? '取消置顶' : '置顶', style: { width: 30, height: 30, color: draft.pinned ? 'var(--n-dot)' : undefined }, onClick: onPin }, h(Icon, { name: 'pin', size: 14.5 })),
              h('button', { type: 'button', className: 'icon-btn', id: 'modalCloseBtn', title: '关闭弹窗 (ESC)', 'aria-label': '关闭便签弹窗', style: { width: 30, height: 30 }, onClick: onClose }, h(Icon, { name: 'x', size: 16 })),
            ),
          ),
          h('div', { className: 'modal-ctrl-strip' },
            h('div', { style: { display: 'flex', alignItems: 'center', gap: '10px' } },
              h(StatusSwitch, { status: draft.status, onChange: onStatus, style: { width: '168px', height: '32px' } }),
              h('span', { style: { fontFamily: 'var(--font-mono)', fontSize: '10.8px', color: 'var(--n-sub)' } }, draft.status === 'completed'
                ? `完成于 ${formatShortTime(draft.completed || new Date().toISOString())}`
                : `创建于 ${formatShortTime(draft.created)}`),
            ),
            isRead
              ? null
              : h('div', { className: 'type-tabs', id: 'modalTypeTabs', role: 'tablist', 'aria-label': '便签类型' }, TYPE_META.map((type) =>
                  h('button', { key: type.key, type: 'button', role: 'tab', 'aria-selected': draft.kind === type.key ? 'true' : 'false', className: 'type-tab' + (draft.kind === type.key ? ' active' : ''), 'data-type': type.key, onClick: () => changeKind(type.key) }, type.label))),
          ),
          h('div', { className: 'modal-body' },
            isRead
              ? h(React.Fragment, null,
                  h('h2', { className: 'note-read-title' }, draft.title || '未命名便签'),
                  draft.kind === 'checklist'
                    ? h('div', { className: 'note-read-checklist' },
                        h('div', { className: 'mc-progress' }, `清单进度：${doneCount} / ${tasks.length}`),
                        tasks.map((item, idx) => h('div', { key: idx, className: 'note-read-check-item' + (item.done ? ' done' : '') },
                          h('span', { className: 'check-box', 'aria-hidden': 'true', style: { marginTop: 0, ...(item.done ? { background: 'var(--n-dot)', borderColor: 'var(--n-dot)' } : {}) } },
                            item.done ? h('svg', { viewBox: '0 0 12 12', fill: 'none', style: { opacity: 1, transform: 'scale(1)' } }, h('path', { d: 'M2.5 6.2 5 8.6 9.6 3.5', strokeLinecap: 'round', strokeLinejoin: 'round' })) : null,
                          ),
                          h('span', { className: 'note-read-check-text' }, item.text || '（空项）'),
                        )),
                      )
                    : h('div', { className: 'note-read-body' + (draft.kind === 'quote' ? ' is-quote' : '') },
                        String(draft.body || '').trim() !== ''
                          ? h(ReadMarkdown, { text: draft.body || '', variant: 'body' })
                          : h('div', { className: 'note-read-empty' }, '暂无内容，点击「编辑」开始记录。'),
                      ),
                )
              : h(React.Fragment, null,
                  h('input', {
                    ref: titleInputRef, type: 'text', className: 'modal-title-input', id: 'modalTitleInput', placeholder: '输入便签标题…', value: draft.title || '', maxLength: 200, 'aria-label': '便签标题',
                    onChange: (event) => onChange({ title: event && event.target ? event.target.value : '' }),
                  }),
                  draft.kind === 'checklist'
                    ? h('div', { className: 'modal-checklist', id: 'modalChecklist' },
                        h('div', { className: 'mc-progress', id: 'mcProgress' }, `清单进度：${doneCount} / ${tasks.length}`),
                        tasks.map((item, idx) => h('div', { key: idx, className: 'mc-item' + (item.done ? ' done' : ''), 'data-idx': idx },
                          h('span', { className: 'check-box', 'data-mc-toggle': idx, style: { marginTop: 0, cursor: 'pointer', ...(item.done ? { background: 'var(--n-dot)', borderColor: 'var(--n-dot)' } : {}) }, onClick: () => toggleModalTask(idx) },
                            h('svg', { viewBox: '0 0 12 12', fill: 'none', style: item.done ? { opacity: 1, transform: 'scale(1)' } : undefined }, h('path', { d: 'M2.5 6.2 5 8.6 9.6 3.5', strokeLinecap: 'round', strokeLinejoin: 'round' })),
                          ),
                          h('input', { type: 'text', value: item.text, placeholder: '输入待办项…', 'aria-label': `清单项 ${idx + 1}`, onChange: (event) => updateTaskText(idx, event && event.target ? event.target.value : '') }),
                          h('button', { type: 'button', className: 'mc-del', title: '移除该项', 'aria-label': `移除清单项 ${idx + 1}`, 'data-mc-del': idx, onClick: () => removeModalTask(idx) }, h(Icon, { name: 'x', size: 13 })),
                        )),
                        h('div', { className: 'mc-add-row' },
                          h('input', {
                            ref: addInputRef, type: 'text', className: 'mc-add-input', id: 'mcAddInput', placeholder: '输入新的清单项，按回车添加…', value: newTaskText, 'aria-label': '添加新的清单项',
                            onChange: (event) => setNewTaskText(event && event.target ? event.target.value : ''),
                            onKeyDown: (event) => { if (event && event.key === 'Enter') { event.preventDefault(); addTaskFromInput(); } },
                          }),
                          h('button', { type: 'button', className: 'btn-primary', id: 'mcAddBtn', style: { height: '36px', borderRadius: '10px' }, onClick: addTaskFromInput }, '添加'),
                        ),
                      )
                    : draft.kind === 'code'
                      ? (() => {
                          const parsed = parseCodeBody(draft.body);
                          return h('div', { className: 'modal-code-wrap', style: { display: 'flex', flexDirection: 'column', gap: '10px' } },
                            h('textarea', {
                              className: 'modal-textarea', id: 'modalContentInput', placeholder: '补充代码说明…', value: parsed.intro, maxLength: 7900, 'aria-label': '便签代码说明', style: { minHeight: '66px' },
                              onChange: (event) => onChange({ body: composeCodeBody(event && event.target ? event.target.value : '', parsed.code) }),
                            }),
                            h('textarea', {
                              className: 'modal-code-textarea', id: 'modalCodeInput', spellCheck: false, placeholder: '// 在此粘贴或编辑代码片段…', value: parsed.code, maxLength: 8000, 'aria-label': '便签代码片段',
                              onChange: (event) => onChange({ body: composeCodeBody(parsed.intro, event && event.target ? event.target.value : '') }),
                            }),
                          );
                        })()
                      : draft.kind === 'quote'
                        ? h('div', { className: 'modal-quote-wrap' },
                            h('textarea', {
                              className: 'modal-textarea', id: 'modalQuoteInput', placeholder: '输入摘录或引用金句…', value: draft.body || '', maxLength: 8000, 'aria-label': '便签引用正文',
                              onChange: (event) => onChange({ body: event && event.target ? event.target.value : '' }),
                            }),
                          )
                        : h('textarea', {
                            className: 'modal-textarea', id: 'modalContentInput', placeholder: '在这里写下详细内容…', value: draft.body || '', maxLength: 8000, 'aria-label': '便签正文',
                            onChange: (event) => onChange({ body: event && event.target ? event.target.value : '' }),
                          }),
                ),
            isRead
              ? (noteTags(draft).length > 0 ? h('div', { className: 'modal-tags-editor is-read', id: 'modalTagsEditor' },
                  noteTags(draft).map((tag, idx) => h('span', { key: idx, className: 'modal-tag-chip' }, '#' + tag)),
                ) : null)
              : h('div', { className: 'modal-tags-editor', id: 'modalTagsEditor' },
                  noteTags(draft).map((tag, idx) => h('span', { key: idx, className: 'modal-tag-chip' },
                    '#' + tag,
                    h('button', { type: 'button', title: '删除标签', 'aria-label': `删除标签 #${tag}`, 'data-rm-tag': idx, onClick: () => removeTag(idx) }, '×'),
                  )),
                  h('input', {
                    type: 'text', className: 'modal-tag-input', id: 'modalTagInput', placeholder: '+ 标签（回车）', value: tagInput, 'aria-label': '添加标签',
                    onChange: (event) => setTagInput(event && event.target ? event.target.value : ''),
                    onKeyDown: (event) => { if (event && event.key === 'Enter') { event.preventDefault(); addTagFromInput(); } },
                  }),
                ),
          ),
          h('div', { className: 'modal-foot' },
            h('div', { className: 'modal-foot-left' },
              h('button', { type: 'button', className: 'btn-danger-ghost', id: 'modalDeleteBtn', title: '移入垃圾桶，可在垃圾桶恢复', onClick: onDelete }, h(Icon, { name: 'trash', size: 13.5 }), '删除'),
              h('span', { title: saveError || '改动实时保存', style: saveError ? { color: '#DC2626' } : undefined }, saveError ? `● 保存失败：${saveError}` : '● 改动实时保存'),
            ),
            h('button', { type: 'button', className: 'btn-primary', id: 'modalDoneBtn', style: { borderRadius: '10px' }, onClick: onClose }, '完成并关闭'),
          ),
        ),
      );
    }

    function FolderModal({ folder, folderDraft, folderError, folderBusy, serverWarning, fileErrors, onDraftChange, onPick, onApply, onClose }) {
      return h('div', {
        className: 'modal-backdrop open', id: 'folderBackdrop', 'aria-hidden': 'false',
        onClick: (event) => { if (event && event.target === event.currentTarget) onClose(); },
      },
        h('div', { className: 'editor-modal folder-modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': '设置便签文件夹', 'data-color': 'yellow' },
          h('div', { className: 'modal-head' },
            h('div', { className: 'folder-head-title' },
              h('span', { className: 'folder-head-mark' }, h(Icon, { name: 'folder', size: 15, style: { strokeWidth: 2 } })),
              '拾贴 Memoir · 便签文件夹',
            ),
            h('div', { className: 'modal-head-right' },
              folder ? h('button', { type: 'button', className: 'icon-btn', title: '关闭', 'aria-label': '关闭文件夹设置', style: { width: 30, height: 30 }, onClick: onClose }, h(Icon, { name: 'x', size: 16 })) : null,
            ),
          ),
          h('div', { className: 'modal-body' },
            h('div', { className: 'folder-lead' },
              h('h3', null, folder ? '更换便签文件夹' : '先指定一个便签文件夹'),
              h('p', null, '每张便签都会保存为这个文件夹里的一个 Markdown 文件。你选中的便签还会在对应会话中注入；使用前必须先指定文件夹。'),
            ),
            h('label', { className: 'folder-field-label', htmlFor: 'ctr-notes-folder-input' }, '文件夹绝对路径'),
            h('input', {
              id: 'ctr-notes-folder-input', className: 'folder-input', type: 'text', value: folderDraft, placeholder: '例如 D:\\notes 或 /home/me/notes', 'aria-label': '便签文件夹绝对路径', autoComplete: 'off',
              onChange: (event) => onDraftChange(event && event.target ? event.target.value : ''),
              onKeyDown: (event) => { if (event && event.key === 'Enter') { event.preventDefault(); onApply(); } },
            }),
            folder ? h('div', { className: 'folder-current' }, '当前使用：' + folder) : null,
            h('div', { className: 'folder-note' }, '只管理带 dsh_note 标记的 Markdown 便签；文件夹里的其他文件不会被改动。删除会先进入垃圾桶，只有「彻底删除」才会移除对应 .md 文件。'),
            folderError ? h('div', { className: 'folder-alert', role: 'alert' }, folderError) : null,
            serverWarning ? h('div', { className: 'folder-alert is-warn' }, serverWarning) : null,
            fileErrors.length > 0
              ? h('div', { className: 'folder-alert is-warn' }, `以下 ${fileErrors.length} 个便签文件未被加载：`, h('br'), fileErrors.slice(0, 6).map((entry) => `${entry.file || '文件夹'}：${entry.message}`).join('；') + (fileErrors.length > 6 ? '；…' : ''))
              : null,
          ),
          h('div', { className: 'modal-foot' },
            h('div', { className: 'modal-foot-left' }, h('span', null, folder ? '📁 ' + folder : '尚未设置便签文件夹')),
            h('div', { className: 'folder-foot-right' },
              h('button', { type: 'button', className: 'folder-btn-ghost', disabled: folderBusy, onClick: onPick }, h(Icon, { name: 'folder', size: 13 }), '选择文件夹…'),
              h('button', { type: 'button', className: 'folder-btn-primary', disabled: folderBusy || !folderDraft.trim(), onClick: onApply }, folderBusy ? '检查中…' : '使用这个文件夹'),
            ),
          ),
        ),
      );
    }

    function PurgeModal({ note, busy, onCancel, onConfirm }) {
      return h('div', {
        className: 'modal-backdrop open', id: 'purgeBackdrop', 'aria-hidden': 'false',
        onClick: (event) => { if (event && event.target === event.currentTarget) onCancel(); },
      },
        h('div', { className: 'editor-modal confirm-modal', role: 'alertdialog', 'aria-modal': 'true', 'aria-label': '确认彻底删除便签', 'data-color': 'coral' },
          h('div', { className: 'modal-head' },
            h('div', { className: 'modal-head-left' }, h('span', { className: 'status-tag todo' }, '【彻底删除】'), h('span', { style: { fontSize: '12px', color: 'var(--n-sub)' } }, '删除 Markdown 文件')),
            h('button', { type: 'button', className: 'icon-btn', title: '取消', 'aria-label': '取消彻底删除', disabled: busy, style: { width: 30, height: 30 }, onClick: onCancel }, h(Icon, { name: 'x', size: 16 })),
          ),
          h('div', { className: 'modal-body' },
            h('div', { className: 'confirm-title' }, '彻底删除这张便签？'),
            h('div', { className: 'confirm-text' }, '将永久删除《', h('b', null, note.title || '无标题便签'), '》对应的 Markdown 文件，无法恢复。普通「删除」只会先移入垃圾桶。'),
          ),
          h('div', { className: 'modal-foot' },
            h('div', { className: 'modal-foot-left' }, h('span', null, '此操作不可撤销')),
            h('div', { className: 'folder-foot-right' },
              h('button', { type: 'button', className: 'folder-btn-ghost', disabled: busy, onClick: onCancel }, '取消'),
              h('button', { type: 'button', className: 'btn-danger-solid', disabled: busy, onClick: onConfirm }, h(Icon, { name: 'trash', size: 13 }), busy ? '删除中…' : '彻底删除'),
            ),
          ),
        ),
      );
    }

    return {
      EditorModal, FolderModal, PurgeModal,
      __test: { defaultEditorMode, EditorModal, FolderModal, PurgeModal, ReadMarkdown, __hasMarkdownText: () => Boolean(MarkdownText) },
    };
  },
});
