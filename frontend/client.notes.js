/**
 * Sticky-notes frontend (DSH client chunk).
 *
 * This module owns the global notes page (folder setup, Markdown-backed notes,
 * fixed card grid, editor, trash) and the session-scoped injection selector
 * rendered inside the trimmer sidebar. The trimmer entry only loads this chunk
 * and mounts `NotesInjectSection`; no notes UI lives in the trimmer source.
 */
window.__ModuleLoader__.load({
  id: '@local/dsh-context-trimmer',
  chunk: 'client.notes.js',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const { useState, useEffect, useMemo, useRef, useCallback } = React;

    const PANEL_ID = 'context-trimmer-notes';
    const API = 'api/context-trimmer/notes/';
    const MAX_TITLE = 200;
    const MAX_BODY = 8000;
    const MAX_SELECTED = 5;

    const COLORS = [
      { id: 'yellow', name: '暖黄' },
      { id: 'mint', name: '薄荷' },
      { id: 'blue', name: '雾蓝' },
      { id: 'coral', name: '珊瑚' },
      { id: 'lavender', name: '薰衣草' },
      { id: 'frost', name: '霜白' },
    ];
    const KINDS = [
      { id: 'text', label: '文本' },
      { id: 'checklist', label: '清单' },
      { id: 'code', label: '代码' },
      { id: 'quote', label: '引用' },
    ];
    const KIND_LABEL = Object.fromEntries(KINDS.map((k) => [k.id, k.label]));
    const TOOL_MODE_LABEL = { off: '关', ask: '需确认', direct: '直接' };

    const NOTES_CSS = `
.ctr-notes-root, .ctr-inj { box-sizing: border-box; font-family: var(--dsw-alias-font-sans, "Inter", "Microsoft YaHei", "PingFang SC", system-ui, sans-serif); }
.ctr-notes-root *, .ctr-notes-root *::before, .ctr-notes-root *::after, .ctr-inj *, .ctr-inj *::before, .ctr-inj *::after { box-sizing: border-box; }
.ctr-notes-root {
  --ctr-canvas: var(--dsw-alias-bg-base, #F3F2EE);
  --ctr-surface: var(--dsw-alias-bg-layer-1, #FFFFFF);
  --ctr-ink: var(--dsw-alias-text-primary, #1F1F23);
  --ctr-ink-2: var(--dsw-alias-text-secondary, #5B5B64);
  --ctr-ink-3: var(--dsw-alias-text-muted, #8C8C96);
  --ctr-border: var(--dsw-alias-border-subtle, rgba(24, 24, 27, 0.085));
  --ctr-border-strong: var(--dsw-alias-border-default, rgba(24, 24, 27, 0.15));
  --ctr-accent: var(--dsw-alias-brand-primary, #222226);
  --ctr-accent-ink: #FFFFFF;
  min-height: 100%;
  width: 100%;
  padding: 18px 22px 42px;
  background: var(--ctr-canvas);
  color: var(--ctr-ink);
  overflow: auto;
}
[data-theme="dark"] .ctr-notes-root {
  --ctr-canvas: var(--dsw-alias-bg-base, #121316);
  --ctr-surface: var(--dsw-alias-bg-layer-1, #1C1D22);
  --ctr-ink: var(--dsw-alias-text-primary, #F2F3F5);
  --ctr-ink-2: var(--dsw-alias-text-secondary, #B6B8C0);
  --ctr-ink-3: var(--dsw-alias-text-muted, #8B8E98);
  --ctr-border: var(--dsw-alias-border-subtle, rgba(255, 255, 255, 0.10));
  --ctr-border-strong: var(--dsw-alias-border-default, rgba(255, 255, 255, 0.18));
  --ctr-accent: var(--dsw-alias-brand-primary, #E8EAF0);
  --ctr-accent-ink: #17181B;
}
.ctr-notes-topbar { position: sticky; top: 0; z-index: 4; display: flex; flex-wrap: wrap; align-items: center; gap: 10px; padding: 9px 12px; margin-bottom: 16px; border: 1px solid var(--ctr-border); border-radius: 18px; background: var(--ctr-surface); box-shadow: 0 12px 34px -16px rgba(24, 24, 27, 0.22); }
.ctr-notes-brand { display: flex; align-items: center; gap: 9px; min-width: 155px; }
.ctr-notes-brand-mark { display: inline-flex; align-items: center; justify-content: center; width: 34px; height: 34px; border-radius: 11px; background: linear-gradient(135deg, #F3DE98, #F7C9B8); color: #422006; font-size: 18px; flex: none; }
.ctr-notes-brand-title { font-size: 16px; font-weight: 750; letter-spacing: 0.02em; }
.ctr-notes-brand-sub { max-width: 230px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; margin-top: 2px; font-size: 11px; color: var(--ctr-ink-3); }
.ctr-notes-tabs { display: inline-flex; gap: 3px; padding: 3px; border-radius: 12px; background: color-mix(in srgb, var(--ctr-ink) 6%, transparent); }
.ctr-notes-tab { border: none; border-radius: 9px; padding: 6px 10px; background: transparent; color: var(--ctr-ink-2); font: inherit; font-size: 12px; cursor: pointer; white-space: nowrap; }
.ctr-notes-tab:hover { color: var(--ctr-ink); background: color-mix(in srgb, var(--ctr-ink) 6%, transparent); }
.ctr-notes-tab.is-active { color: var(--ctr-accent-ink); background: var(--ctr-accent); font-weight: 650; }
.ctr-notes-count { display: inline-block; min-width: 17px; margin-left: 4px; padding: 0 5px; border-radius: 99px; font-size: 10px; line-height: 17px; text-align: center; background: color-mix(in srgb, currentColor 14%, transparent); opacity: 0.85; }
.ctr-notes-actions { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; margin-left: auto; }
.ctr-notes-search { width: 170px; min-width: 110px; padding: 7px 10px; border: 1px solid var(--ctr-border); border-radius: 10px; outline: none; background: color-mix(in srgb, var(--ctr-surface) 80%, transparent); color: var(--ctr-ink); font: inherit; font-size: 12px; }
.ctr-notes-search:focus { border-color: var(--ctr-border-strong); box-shadow: 0 0 0 3px color-mix(in srgb, var(--ctr-accent) 14%, transparent); }
.ctr-notes-btn { border: 1px solid var(--ctr-border); border-radius: 10px; padding: 7px 11px; background: var(--ctr-surface); color: var(--ctr-ink); font: inherit; font-size: 12px; cursor: pointer; white-space: nowrap; }
.ctr-notes-btn:hover:not(:disabled) { border-color: var(--ctr-border-strong); background: color-mix(in srgb, var(--ctr-ink) 5%, var(--ctr-surface)); }
.ctr-notes-btn:disabled { opacity: 0.48; cursor: not-allowed; }
.ctr-notes-btn.is-primary { background: var(--ctr-accent); border-color: var(--ctr-accent); color: var(--ctr-accent-ink); font-weight: 650; }
.ctr-notes-btn.is-danger { color: #dc2626; border-color: rgba(220, 38, 38, 0.3); background: transparent; }
.ctr-notes-btn.is-danger:hover:not(:disabled) { background: rgba(220, 38, 38, 0.08); border-color: rgba(220, 38, 38, 0.45); }
.ctr-notes-btn.is-small { padding: 4px 8px; border-radius: 8px; font-size: 11px; }
.ctr-notes-folderbar { display: flex; flex-wrap: wrap; align-items: center; gap: 7px; margin: -8px 0 16px; padding: 10px 12px; border: 1px dashed var(--ctr-border-strong); border-radius: 13px; background: color-mix(in srgb, var(--ctr-surface) 72%, transparent); }
.ctr-notes-folderbar input { flex: 1 1 260px; min-width: 0; padding: 7px 9px; border: 1px solid var(--ctr-border); border-radius: 9px; background: var(--ctr-surface); color: var(--ctr-ink); font: inherit; font-size: 12px; }
.ctr-notes-banner { display: flex; align-items: flex-start; gap: 8px; margin: 0 0 12px; padding: 9px 12px; border-radius: 12px; font-size: 12px; line-height: 1.55; border: 1px solid var(--ctr-border); background: var(--ctr-surface); }
.ctr-notes-banner.is-ok { border-color: rgba(22, 163, 74, 0.24); background: rgba(22, 163, 74, 0.10); color: #166534; }
.ctr-notes-banner.is-warn { border-color: rgba(217, 119, 6, 0.28); background: rgba(245, 158, 11, 0.11); color: #92400E; }
.ctr-notes-banner.is-err { border-color: rgba(220, 38, 38, 0.26); background: rgba(239, 68, 68, 0.09); color: #b91c1c; }
.ctr-notes-banner button { margin-left: auto; border: none; background: transparent; color: inherit; cursor: pointer; font-size: 14px; line-height: 1; opacity: 0.65; }
.ctr-notes-setup { display: flex; flex-direction: column; align-items: center; gap: 14px; width: min(660px, 100%); margin: 42px auto 0; padding: 32px 28px; border: 1px solid var(--ctr-border); border-radius: 22px; background: var(--ctr-surface); box-shadow: 0 20px 48px -24px rgba(24, 24, 27, 0.22); text-align: center; }
.ctr-notes-setup-icon { display: inline-flex; align-items: center; justify-content: center; width: 58px; height: 58px; border-radius: 18px; background: linear-gradient(135deg, #F7E5A5, #F6CFC7); color: #4A3723; font-size: 30px; }
.ctr-notes-setup h2 { margin: 0; font-size: 20px; letter-spacing: 0.02em; }
.ctr-notes-setup p { max-width: 540px; margin: 0; color: var(--ctr-ink-2); font-size: 13px; line-height: 1.75; }
.ctr-notes-setup-row { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; width: 100%; margin-top: 4px; }
.ctr-notes-setup-row input { flex: 1 1 280px; min-width: 0; padding: 9px 11px; border: 1px solid var(--ctr-border-strong); border-radius: 11px; background: var(--ctr-canvas); color: var(--ctr-ink); font: inherit; font-size: 12px; }
.ctr-notes-empty { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; min-height: 220px; padding: 36px 20px; border: 1px dashed var(--ctr-border-strong); border-radius: 20px; color: var(--ctr-ink-2); text-align: center; }
.ctr-notes-empty-icon { font-size: 30px; }
.ctr-notes-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(245px, 1fr)); gap: 18px; align-items: start; padding: 4px 2px 12px; }
.ctr-note-card { position: relative; display: flex; flex-direction: column; min-height: 150px; padding: 15px 15px 11px; border-radius: 17px; border: 1px solid var(--n-border); background: var(--n-bg); color: var(--n-text); box-shadow: 0 10px 24px -13px rgba(24, 24, 27, 0.22), 0 1px 3px rgba(24, 24, 27, 0.06); cursor: pointer; transition: transform 0.16s ease, box-shadow 0.16s ease; overflow: hidden; }
.ctr-note-card::before { content: ""; position: absolute; inset: 0 0 auto 0; height: 5px; background: var(--n-bar); opacity: 0.9; }
.ctr-note-card:hover { transform: translateY(-2px); box-shadow: 0 20px 34px -16px rgba(24, 24, 27, 0.30), 0 4px 10px -2px rgba(24, 24, 27, 0.08); }
.ctr-note-card.is-trash { cursor: default; filter: saturate(0.75); }
.ctr-note-card.is-busy { opacity: 0.62; pointer-events: none; }
.ctr-note-card[data-color="yellow"] { --n-bg: #FFF6CC; --n-bar: #F5E6A6; --n-dot: #EAB308; --n-text: #3A3214; --n-sub: #7A6B33; --n-border: rgba(180, 145, 25, 0.18); }
.ctr-note-card[data-color="mint"] { --n-bg: #E2F4EA; --n-bar: #CBEAD9; --n-dot: #22A06B; --n-text: #183628; --n-sub: #47745E; --n-border: rgba(34, 160, 107, 0.16); }
.ctr-note-card[data-color="blue"] { --n-bg: #E3F0FC; --n-bar: #CEE2F7; --n-dot: #3B82F6; --n-text: #192F47; --n-sub: #4A6A8C; --n-border: rgba(59, 130, 246, 0.16); }
.ctr-note-card[data-color="coral"] { --n-bg: #FCE6E8; --n-bar: #F7CFD3; --n-dot: #E55B6A; --n-text: #451F24; --n-sub: #844C53; --n-border: rgba(229, 91, 106, 0.17); }
.ctr-note-card[data-color="lavender"] { --n-bg: #EFE8FC; --n-bar: #E1D5F7; --n-dot: #8B5CF6; --n-text: #2D2146; --n-sub: #65528B; --n-border: rgba(139, 92, 246, 0.16); }
.ctr-note-card[data-color="frost"] { --n-bg: #FFFFFF; --n-bar: #F4F4F6; --n-dot: #94A3B8; --n-text: #1F1F23; --n-sub: #64646E; --n-border: rgba(24, 24, 27, 0.09); }
[data-theme="dark"] .ctr-note-card[data-color="yellow"] { --n-bg: rgba(250, 204, 21, 0.13); --n-bar: rgba(250, 204, 21, 0.24); --n-dot: #FACC15; --n-text: #FEF3C7; --n-sub: #D6C98A; --n-border: rgba(250, 204, 21, 0.24); }
[data-theme="dark"] .ctr-note-card[data-color="mint"] { --n-bg: rgba(34, 197, 94, 0.13); --n-bar: rgba(34, 197, 94, 0.24); --n-dot: #34D399; --n-text: #DCFCE7; --n-sub: #A7D8B8; --n-border: rgba(52, 211, 153, 0.24); }
[data-theme="dark"] .ctr-note-card[data-color="blue"] { --n-bg: rgba(59, 130, 246, 0.15); --n-bar: rgba(59, 130, 246, 0.26); --n-dot: #60A5FA; --n-text: #DBEAFE; --n-sub: #A7C4E8; --n-border: rgba(96, 165, 250, 0.25); }
[data-theme="dark"] .ctr-note-card[data-color="coral"] { --n-bg: rgba(244, 114, 182, 0.14); --n-bar: rgba(244, 114, 182, 0.25); --n-dot: #F472B6; --n-text: #FCE7F3; --n-sub: #E3B4C8; --n-border: rgba(244, 114, 182, 0.24); }
[data-theme="dark"] .ctr-note-card[data-color="lavender"] { --n-bg: rgba(167, 139, 250, 0.15); --n-bar: rgba(167, 139, 250, 0.26); --n-dot: #A78BFA; --n-text: #EDE9FE; --n-sub: #C8BBEF; --n-border: rgba(167, 139, 250, 0.25); }
[data-theme="dark"] .ctr-note-card[data-color="frost"] { --n-bg: rgba(255, 255, 255, 0.07); --n-bar: rgba(255, 255, 255, 0.13); --n-dot: #CBD5E1; --n-text: #F1F5F9; --n-sub: #BAC5D3; --n-border: rgba(255, 255, 255, 0.14); }
.ctr-note-top { display: flex; align-items: flex-start; gap: 8px; margin-top: 2px; }
.ctr-note-title { flex: 1; min-width: 0; margin: 0; font-size: 15px; line-height: 1.45; font-weight: 750; letter-spacing: 0.01em; word-break: break-word; }
.ctr-note-pin { flex: none; border: none; background: transparent; color: var(--n-sub); font-size: 14px; line-height: 1; cursor: pointer; padding: 2px 3px; border-radius: 6px; opacity: 0.55; }
.ctr-note-pin:hover, .ctr-note-pin.is-on { opacity: 1; }
.ctr-note-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: 7px; color: var(--n-sub); font-size: 10.5px; }
.ctr-note-kind { display: inline-flex; align-items: center; gap: 4px; padding: 2px 7px; border-radius: 99px; background: color-mix(in srgb, var(--n-dot) 14%, transparent); color: var(--n-sub); font-weight: 600; }
.ctr-note-body { flex: 1; margin-top: 10px; font-size: 12.5px; line-height: 1.65; color: var(--n-text); word-break: break-word; }
.ctr-note-text { display: -webkit-box; -webkit-line-clamp: 5; -webkit-box-orient: vertical; overflow: hidden; white-space: pre-wrap; }
.ctr-note-code { margin: 0; padding: 8px 9px; border-radius: 9px; background: color-mix(in srgb, var(--n-dot) 8%, transparent); color: var(--n-text); font-family: var(--dsw-alias-font-mono, "JetBrains Mono", Consolas, monospace); font-size: 11px; line-height: 1.55; white-space: pre-wrap; word-break: break-word; max-height: 118px; overflow: hidden; }
.ctr-note-quote { margin: 0; padding: 1px 0 1px 10px; border-left: 3px solid var(--n-dot); color: var(--n-text); white-space: pre-wrap; display: -webkit-box; -webkit-line-clamp: 5; -webkit-box-orient: vertical; overflow: hidden; font-style: italic; }
.ctr-checklist { display: flex; flex-direction: column; gap: 5px; }
.ctr-check-row { display: flex; align-items: flex-start; gap: 6px; font-size: 12px; line-height: 1.5; }
.ctr-check-box { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 14px; height: 14px; margin-top: 1px; border: 1.5px solid var(--n-dot); border-radius: 4px; font-size: 10px; line-height: 1; color: var(--n-text); background: transparent; }
.ctr-check-row.is-done .ctr-check-box { background: var(--n-dot); }
.ctr-check-row.is-done .ctr-check-text { text-decoration: line-through; opacity: 0.68; }
.ctr-check-more { margin-top: 2px; color: var(--n-sub); font-size: 10.5px; }
.ctr-note-tags { display: flex; flex-wrap: wrap; gap: 5px; margin-top: 9px; }
.ctr-note-tag { padding: 2px 7px; border-radius: 99px; background: color-mix(in srgb, var(--n-dot) 11%, transparent); color: var(--n-sub); font-size: 10.5px; }
.ctr-note-footer { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: 11px; padding-top: 8px; border-top: 1px solid var(--n-border); color: var(--n-sub); font-size: 10.5px; }
.ctr-note-time { margin-right: auto; opacity: 0.86; white-space: nowrap; }
.ctr-note-action { border: 1px solid var(--n-border); border-radius: 7px; padding: 3px 7px; background: transparent; color: var(--n-sub); font: inherit; font-size: 10.5px; cursor: pointer; white-space: nowrap; }
.ctr-note-action:hover { background: color-mix(in srgb, var(--n-dot) 12%, transparent); color: var(--n-text); }
.ctr-note-action.is-done { background: color-mix(in srgb, var(--n-dot) 16%, transparent); color: var(--n-text); font-weight: 650; }
.ctr-note-action.is-danger { color: #b91c1c; border-color: rgba(185, 28, 28, 0.25); }
[data-theme="dark"] .ctr-note-action.is-danger { color: #FCA5A5; border-color: rgba(252, 165, 165, 0.3); }
.ctr-notes-backdrop { position: fixed; inset: 0; z-index: 1200; display: flex; align-items: center; justify-content: center; padding: 22px; background: rgba(20, 20, 26, 0.42); backdrop-filter: blur(3px); }
.ctr-notes-modal { width: min(720px, 100%); max-height: min(88vh, 820px); display: flex; flex-direction: column; overflow: hidden; border-radius: 22px; border: 1px solid var(--ctr-border); background: var(--ctr-surface); color: var(--ctr-ink); box-shadow: 0 36px 90px -18px rgba(15, 16, 20, 0.40); }
.ctr-notes-modal-head { display: flex; align-items: center; gap: 9px; padding: 15px 18px 11px; flex-wrap: wrap; }
.ctr-notes-modal-head h2 { margin: 0; font-size: 17px; }
.ctr-notes-modal-close { margin-left: auto; border: none; background: transparent; color: var(--ctr-ink-2); cursor: pointer; font-size: 20px; line-height: 1; padding: 2px 5px; border-radius: 8px; }
.ctr-notes-modal-close:hover { background: color-mix(in srgb, var(--ctr-ink) 8%, transparent); color: var(--ctr-ink); }
.ctr-notes-modal-body { flex: 1; min-height: 0; overflow: auto; display: flex; flex-direction: column; gap: 11px; padding: 2px 18px 10px; }
.ctr-notes-input { width: 100%; padding: 9px 11px; border: 1px solid var(--ctr-border); border-radius: 10px; background: var(--ctr-canvas); color: var(--ctr-ink); font: inherit; font-size: 13px; outline: none; }
.ctr-notes-input:focus, .ctr-notes-textarea:focus, .ctr-notes-taginput:focus { border-color: var(--ctr-border-strong); box-shadow: 0 0 0 3px color-mix(in srgb, var(--ctr-accent) 10%, transparent); }
.ctr-notes-input.is-title { font-size: 17px; font-weight: 700; padding: 10px 12px; }
.ctr-notes-textarea { width: 100%; min-height: 240px; resize: vertical; padding: 11px 12px; border: 1px solid var(--ctr-border); border-radius: 12px; background: var(--ctr-canvas); color: var(--ctr-ink); font: inherit; font-size: 13px; line-height: 1.7; outline: none; }
.ctr-notes-textarea.is-code { font-family: var(--dsw-alias-font-mono, "JetBrains Mono", Consolas, monospace); font-size: 12px; line-height: 1.65; }
.ctr-notes-row { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.ctr-notes-label { margin-right: 3px; color: var(--ctr-ink-3); font-size: 11px; }
.ctr-kind-tab { border: 1px solid var(--ctr-border); border-radius: 8px; padding: 5px 9px; background: transparent; color: var(--ctr-ink-2); font: inherit; font-size: 11.5px; cursor: pointer; }
.ctr-kind-tab.is-active { background: var(--ctr-accent); border-color: var(--ctr-accent); color: var(--ctr-accent-ink); font-weight: 650; }
.ctr-swatch { width: 25px; height: 25px; padding: 0; border-radius: 8px; border: 2px solid transparent; cursor: pointer; box-shadow: inset 0 0 0 1px rgba(24, 24, 27, 0.12); }
.ctr-swatch.is-active { border-color: var(--ctr-ink); box-shadow: inset 0 0 0 2px var(--ctr-surface); }
.ctr-swatch[data-color="yellow"] { background: #FFF0B3; } .ctr-swatch[data-color="mint"] { background: #CBEAD9; } .ctr-swatch[data-color="blue"] { background: #CEE2F7; } .ctr-swatch[data-color="coral"] { background: #F7CFD3; } .ctr-swatch[data-color="lavender"] { background: #E1D5F7; } .ctr-swatch[data-color="frost"] { background: #FFFFFF; }
.ctr-notes-taginput { min-width: 140px; flex: 1; padding: 7px 9px; border: 1px solid var(--ctr-border); border-radius: 9px; background: var(--ctr-canvas); color: var(--ctr-ink); font: inherit; font-size: 12px; outline: none; }
.ctr-notes-tagchips { display: flex; flex-wrap: wrap; gap: 5px; }
.ctr-notes-tagchip { padding: 2px 7px; border-radius: 99px; background: color-mix(in srgb, var(--ctr-ink) 7%, transparent); color: var(--ctr-ink-2); font-size: 11px; }
.ctr-notes-hint { color: var(--ctr-ink-3); font-size: 11px; line-height: 1.55; }
.ctr-notes-charline { display: flex; justify-content: space-between; gap: 8px; color: var(--ctr-ink-3); font-size: 11px; }
.ctr-notes-charline .is-over { color: #dc2626; font-weight: 650; }
.ctr-notes-checklist-editor { display: flex; flex-direction: column; gap: 6px; padding: 8px; border: 1px solid var(--ctr-border); border-radius: 12px; background: var(--ctr-canvas); min-height: 180px; }
.ctr-notes-checklist-row { display: flex; align-items: center; gap: 6px; }
.ctr-notes-checkbtn { flex: none; width: 22px; height: 22px; border: 1.5px solid var(--ctr-border-strong); border-radius: 6px; background: transparent; color: var(--ctr-accent-ink); cursor: pointer; font-size: 12px; line-height: 1; }
.ctr-notes-checkbtn.is-done { background: var(--ctr-accent); border-color: var(--ctr-accent); }
.ctr-notes-checklist-row input { flex: 1; min-width: 0; padding: 5px 7px; border: 1px solid transparent; border-radius: 7px; background: transparent; color: var(--ctr-ink); font: inherit; font-size: 12.5px; outline: none; }
.ctr-notes-checklist-row input:focus { background: var(--ctr-surface); border-color: var(--ctr-border); }
.ctr-notes-checklist-remove { flex: none; border: none; background: transparent; color: var(--ctr-ink-3); cursor: pointer; font-size: 16px; line-height: 1; padding: 2px 4px; border-radius: 6px; }
.ctr-notes-checklist-remove:hover { color: #dc2626; background: rgba(220, 38, 38, 0.08); }
.ctr-notes-modal-error { padding: 8px 10px; border-radius: 9px; background: rgba(220, 38, 38, 0.09); color: #b91c1c; font-size: 12px; line-height: 1.55; white-space: pre-wrap; }
.ctr-notes-modal-foot { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 12px 18px 15px; border-top: 1px solid var(--ctr-border); }
.ctr-notes-modal-foot .is-spacer { flex: 1; }
/* Session-side injection controls */
.ctr-inj { display: flex; flex-direction: column; gap: 7px; padding: 9px 10px; border: 1px solid var(--dsw-alias-border-subtle, rgba(0, 0, 0, 0.10)); border-radius: 10px; background: color-mix(in srgb, var(--dsw-alias-bg-layer-1, #fff) 55%, transparent); color: var(--dsw-alias-text-primary, #1e293b); font-size: 12px; }
.ctr-inj-head { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.ctr-inj-toggle { border: none; background: transparent; color: inherit; font: inherit; font-weight: 700; cursor: pointer; padding: 0; }
.ctr-inj-badge { display: inline-block; padding: 1px 6px; border-radius: 999px; font-size: 11px; background: rgba(139, 92, 246, 0.14); color: #6d28d9; }
.ctr-inj-refresh { margin-left: auto; border: 1px solid var(--dsw-alias-border-subtle, #cbd5e1); background: transparent; color: inherit; font: inherit; font-size: 11px; border-radius: 6px; padding: 2px 7px; cursor: pointer; }
.ctr-inj-note { color: var(--dsw-alias-text-muted, #94a3b8); font-size: 11px; line-height: 1.55; white-space: pre-wrap; }
.ctr-inj-error { color: #dc2626; font-size: 11px; line-height: 1.5; white-space: pre-wrap; }
.ctr-inj-ok { color: #047857; font-size: 11px; line-height: 1.5; }
.ctr-inj-warn { color: #b45309; font-size: 11px; line-height: 1.5; }
.ctr-inj-selected { display: flex; flex-direction: column; gap: 4px; }
.ctr-inj-item { display: flex; align-items: center; gap: 5px; padding: 4px 6px; border-radius: 7px; background: color-mix(in srgb, var(--dsw-alias-text-primary, #1e293b) 5%, transparent); font-size: 11.5px; }
.ctr-inj-item-title { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ctr-inj-item-state { flex: none; color: #b45309; font-size: 10.5px; }
.ctr-inj-mini { flex: none; border: 1px solid var(--dsw-alias-border-subtle, #cbd5e1); background: transparent; color: inherit; font: inherit; font-size: 10.5px; border-radius: 6px; padding: 2px 6px; cursor: pointer; }
.ctr-inj-mini:hover:not(:disabled) { background: color-mix(in srgb, var(--dsw-alias-text-primary, #1e293b) 7%, transparent); }
.ctr-inj-mini:disabled { opacity: 0.45; cursor: not-allowed; }
.ctr-inj-search { width: 100%; min-width: 0; padding: 5px 7px; border: 1px solid var(--dsw-alias-border-subtle, #cbd5e1); border-radius: 7px; background: transparent; color: inherit; font: inherit; font-size: 11px; outline: none; }
.ctr-inj-list { display: flex; flex-direction: column; gap: 3px; max-height: 132px; overflow: auto; padding-right: 2px; }
.ctr-inj-add { text-align: left; justify-content: flex-start; }
.ctr-inj-mode { border-radius: 999px; padding: 2px 8px; font: inherit; font-size: 11px; cursor: pointer; border: 1px solid var(--dsw-alias-border-subtle, #cbd5e1); background: transparent; color: var(--dsw-alias-text-muted, #94a3b8); }
.ctr-inj-mode.is-ask { border-color: rgba(245, 158, 11, 0.45); background: rgba(245, 158, 11, 0.12); color: #b45309; font-weight: 600; }
.ctr-inj-mode.is-direct { border-color: rgba(239, 68, 68, 0.45); background: rgba(239, 68, 68, 0.12); color: #b91c1c; font-weight: 600; }
.ctr-inj-mode:disabled { opacity: 0.5; cursor: not-allowed; }
.ctr-inj-hr { height: 1px; background: var(--dsw-alias-border-subtle, rgba(0, 0, 0, 0.08)); margin: 1px 0; }
@media (max-width: 700px) {
  .ctr-notes-root { padding: 10px 10px 28px; }
  .ctr-notes-topbar { border-radius: 14px; padding: 8px; }
  .ctr-notes-search { width: 130px; flex: 1 1 120px; }
  .ctr-notes-grid { grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 12px; }
  .ctr-notes-backdrop { padding: 10px; }
  .ctr-notes-modal-body { padding-left: 13px; padding-right: 13px; }
  .ctr-notes-modal-head, .ctr-notes-modal-foot { padding-left: 13px; padding-right: 13px; }
}
`;

    function sget(ctx, name) {
      try { return ctx && typeof ctx.get === 'function' ? ctx.get(name) : undefined; } catch { return undefined; }
    }
    function errText(err) { return String((err && err.message) || err); }
    function kindLabel(kind) { return KIND_LABEL[kind] || '文本'; }
    function colorName(color) { const found = COLORS.find((c) => c.id === color); return found ? found.name : '暖黄'; }
    function nextColor(seed) { return COLORS[Math.abs(Number(seed) || 0) % COLORS.length].id; }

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

    function formatShortTime(ts) {
      if (!ts) return '';
      const t = new Date(ts).getTime();
      if (!Number.isFinite(t)) return '';
      const now = Date.now();
      const diff = now - t;
      if (diff >= 0 && diff < 2 * 60 * 1000) return '刚刚';
      const d = new Date(t);
      const hh = String(d.getHours()).padStart(2, '0');
      const mm = String(d.getMinutes()).padStart(2, '0');
      const sameYear = d.getFullYear() === new Date(now).getFullYear();
      return sameYear ? `${d.getMonth() + 1}月${d.getDate()}日 ${hh}:${mm}` : `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()} ${hh}:${mm}`;
    }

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
      const items = [];
      for (const line of String(body || '').split('\n')) {
        const m = /^\s*[-*+]\s+\[([ xX])\]\s?(.*)$/.exec(line);
        if (m) items.push({ done: m[1].toLowerCase() === 'x', text: m[2] });
        else if (line.trim() !== '') items.push({ done: false, text: line.trim() });
      }
      if (items.length === 0) items.push({ done: false, text: '' });
      return items;
    }

    function checklistToMarkdown(items) {
      return items.map((item) => `- [${item.done ? 'x' : ' '}] ${item.text}`).join('\n');
    }

    function previewPlain(body, maxLen) {
      const flat = String(body || '').replace(/\s+/g, ' ').trim();
      return flat.length > maxLen ? flat.slice(0, maxLen - 1) + '…' : flat;
    }

    function TaskPreview({ body }) {
      const items = parseChecklistItems(body);
      const shown = items.slice(0, 4);
      return h('div', { className: 'ctr-checklist' },
        shown.map((item, index) => h('div', { key: index, className: 'ctr-check-row' + (item.done ? ' is-done' : '') },
          h('span', { className: 'ctr-check-box', 'aria-hidden': 'true' }, item.done ? '✓' : ''),
          h('span', { className: 'ctr-check-text' }, item.text || '（空任务）'),
        )),
        items.length > shown.length ? h('div', { className: 'ctr-check-more' }, `还有 ${items.length - shown.length} 项…`) : null,
      );
    }

    function NoteCard({ note, view, busy, onOpen, onStatus, onPin, onTrash, onRestore, onPurge }) {
      const isTrash = view === 'trash';
      const stop = (fn) => (event) => { if (event && event.stopPropagation) event.stopPropagation(); fn(); };
      const done = note.status === 'completed';
      return h('article', {
        className: 'ctr-note-card' + (isTrash ? ' is-trash' : '') + (busy ? ' is-busy' : ''),
        'data-color': note.color || 'yellow',
        'data-kind': note.kind || 'text',
        tabIndex: isTrash ? undefined : 0,
        role: isTrash ? undefined : 'button',
        'aria-label': isTrash ? undefined : `编辑便签：${note.title || '未命名便签'}`,
        onClick: isTrash ? undefined : () => onOpen(note),
        onKeyDown: isTrash ? undefined : (event) => {
          if (event && event.key === 'Enter' && event.target === event.currentTarget) onOpen(note);
        },
        title: isTrash ? undefined : '点击编辑',
      },
        h('div', { className: 'ctr-note-top' },
          h('h3', { className: 'ctr-note-title' }, note.title || '未命名便签'),
          !isTrash ? h('button', {
            type: 'button', className: 'ctr-note-pin' + (note.pinned ? ' is-on' : ''),
            title: note.pinned ? '取消置顶' : '置顶',
            'aria-label': note.pinned ? '取消置顶' : '置顶',
            onClick: stop(() => onPin(note)),
          }, note.pinned ? '📍' : '📌') : null,
        ),
        h('div', { className: 'ctr-note-meta' },
          h('span', { className: 'ctr-note-kind' }, kindLabel(note.kind)),
          h('span', null, colorName(note.color)),
          note.pinned ? h('span', null, '置顶') : null,
        ),
        h('div', { className: 'ctr-note-body' },
          note.kind === 'checklist'
            ? h(TaskPreview, { body: note.body })
            : note.kind === 'code'
              ? h('pre', { className: 'ctr-note-code' }, previewPlain(note.body, 260) || '（空代码便签）')
              : note.kind === 'quote'
                ? h('div', { className: 'ctr-note-quote' }, previewPlain(note.body, 240) || '（空引用）')
                : h('div', { className: 'ctr-note-text' }, previewPlain(note.body, 240) || '（还没有正文）'),
        ),
        Array.isArray(note.tags) && note.tags.length > 0
          ? h('div', { className: 'ctr-note-tags' }, note.tags.map((tag, i) => h('span', { key: i, className: 'ctr-note-tag' }, '#' + tag)))
          : null,
        h('div', { className: 'ctr-note-footer' },
          h('span', { className: 'ctr-note-time', title: note.updated || '' }, (isTrash ? '移入 ' : '更新 ') + (formatShortTime(isTrash ? note.trashedAt || note.updated : note.updated) || '—')),
          !isTrash ? h('button', {
            type: 'button', className: 'ctr-note-action' + (done ? ' is-done' : ''),
            title: done ? '移回待办' : '标记已完成',
            onClick: stop(() => onStatus(note)),
          }, done ? '✓ 已完成' : '待办') : null,
          isTrash ? h('button', {
            type: 'button', className: 'ctr-note-action',
            onClick: stop(() => onRestore(note)),
          }, '恢复') : null,
          isTrash ? h('button', {
            type: 'button', className: 'ctr-note-action is-danger',
            onClick: stop(() => onPurge(note)),
          }, '彻底删除') : h('button', {
            type: 'button', className: 'ctr-note-action is-danger',
            title: '移入垃圾桶（可在垃圾桶恢复）',
            onClick: stop(() => onTrash(note)),
          }, '删除'),
        ),
      );
    }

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

    function NotesPage({ ctx }) {
      const blank = { loading: true, folder: '', notes: [], errors: [], warning: '', loadError: '' };
      const [data, setData] = useState(blank);
      const [view, setView] = useState('active');
      const [query, setQuery] = useState('');
      const [editing, setEditing] = useState(null);
      const [tagText, setTagText] = useState('');
      const [saving, setSaving] = useState(false);
      const [modalError, setModalError] = useState('');
      const [message, setMessage] = useState(null);
      const [folderOpen, setFolderOpen] = useState(false);
      const [folderDraft, setFolderDraft] = useState('');
      const [folderBusy, setFolderBusy] = useState(false);
      const [busyId, setBusyId] = useState(null);
      const alive = useRef(true);

      const load = useCallback(async (silent) => {
        if (!silent) setData((prev) => ({ ...prev, loading: true, loadError: '' }));
        try {
          const res = await notesApi('list', {});
          if (!alive.current) return;
          setData({
            loading: false, folder: typeof res.folder === 'string' ? res.folder : '',
            notes: Array.isArray(res.notes) ? res.notes : [], errors: Array.isArray(res.errors) ? res.errors : [],
            warning: typeof res.warning === 'string' ? res.warning : '', loadError: '',
          });
          setFolderDraft(typeof res.folder === 'string' ? res.folder : '');
        } catch (err) {
          if (!alive.current) return;
          setData((prev) => ({ ...prev, loading: false, loadError: errText(err) }));
        }
      }, []);

      useEffect(() => {
        alive.current = true;
        load();
        return () => { alive.current = false; };
      }, [load]);

      useEffect(() => {
        if (!message) return undefined;
        const timer = setTimeout(() => setMessage(null), 5200);
        return () => clearTimeout(timer);
      }, [message]);

      useEffect(() => {
        if (!editing) return undefined;
        const onKey = (event) => {
          if (event && event.key === 'Escape' && !saving) setEditing(null);
        };
        if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
          window.addEventListener('keydown', onKey);
          return () => window.removeEventListener('keydown', onKey);
        }
        return undefined;
      }, [editing, saving]);

      function notify(kind, text) { setMessage({ kind, text }); }

      const counts = useMemo(() => {
        let active = 0; let completed = 0; let trash = 0;
        for (const note of data.notes) {
          if (note.trashed) trash += 1;
          else if (note.status === 'completed') completed += 1;
          else active += 1;
        }
        return { active, completed, trash };
      }, [data.notes]);

      const filtered = useMemo(() => {
        const q = query.trim().toLowerCase();
        const matches = (note) => {
          if (!q) return true;
          const haystack = [note.title || '', note.body || '', ...(Array.isArray(note.tags) ? note.tags : [])].join('\n').toLowerCase();
          return haystack.includes(q);
        };
        const pool = data.notes.filter((note) => {
          if (view === 'trash') return note.trashed === true && matches(note);
          if (view === 'completed') return !note.trashed && note.status === 'completed' && matches(note);
          return !note.trashed && note.status !== 'completed' && matches(note);
        });
        return pool.sort((a, b) => {
          if (view === 'trash') return String(b.trashedAt || b.updated || '').localeCompare(String(a.trashedAt || a.updated || ''));
          if (view !== 'completed') {
            const pinDiff = (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0);
            if (pinDiff !== 0) return pinDiff;
          }
          return String(b.updated || '').localeCompare(String(a.updated || ''));
        });
      }, [data.notes, view, query]);

      async function pickFolder() {
        if (folderBusy) return;
        const ws = sget(ctx, 'uiWorkspace');
        if (!ws || typeof ws.pickDirectory !== 'function') {
          notify('err', '当前环境没有可用的文件夹选择器；请在下方输入框填写绝对路径。');
          return;
        }
        try {
          const picked = await ws.pickDirectory();
          if (!picked) return;
          setFolderDraft(picked);
          await applyFolder(picked);
        } catch (err) {
          notify('err', '选择文件夹失败：' + errText(err));
        }
      }

      async function applyFolder(pathOverride) {
        if (folderBusy) return;
        const target = typeof pathOverride === 'string' ? pathOverride.trim() : folderDraft.trim();
        if (!target) { notify('warn', '请先填写或选择一个便签文件夹。'); return; }
        setFolderBusy(true);
        try {
          const res = await notesApi('folder', { path: target });
          setData({
            loading: false, folder: typeof res.folder === 'string' ? res.folder : target,
            notes: Array.isArray(res.notes) ? res.notes : [], errors: Array.isArray(res.errors) ? res.errors : [],
            warning: typeof res.warning === 'string' ? res.warning : '', loadError: '',
          });
          setFolderDraft(typeof res.folder === 'string' ? res.folder : target);
          setFolderOpen(false);
          notify('ok', '便签文件夹已设置为：' + (res.folder || target));
        } catch (err) {
          notify('err', '设置文件夹失败：' + errText(err));
        } finally {
          setFolderBusy(false);
        }
      }

      function openNew() {
        if (!data.folder) { notify('warn', '请先选择存放便签的文件夹。'); return; }
        setTagText('');
        setModalError('');
        setEditing({ isNew: true, id: null, title: '', kind: 'text', status: 'todo', color: nextColor(data.notes.length), pinned: false, tags: [], body: '', updated: null });
      }

      function openEdit(note) {
        if (!note || note.trashed) return;
        setTagText((note.tags || []).join(', '));
        setModalError('');
        setEditing({ ...note, isNew: false, expectedUpdated: note.updated });
      }

      function closeEditor() {
        if (saving) return;
        setEditing(null);
        setModalError('');
      }

      function patchEditing(patch) {
        setEditing((prev) => (prev ? { ...prev, ...patch } : prev));
      }

      function changeKind(nextKind) {
        setEditing((prev) => {
          if (!prev || prev.kind === nextKind) return prev;
          if (nextKind === 'checklist') {
            return { ...prev, kind: nextKind, body: checklistToMarkdown(parseChecklistItems(prev.body)) };
          }
          return { ...prev, kind: nextKind };
        });
      }

      function updateChecklist(index, patch) {
        setEditing((prev) => {
          if (!prev) return prev;
          const items = parseChecklistItems(prev.body);
          if (index < 0 || index >= items.length) return prev;
          items[index] = { ...items[index], ...patch };
          return { ...prev, body: checklistToMarkdown(items) };
        });
      }

      function removeChecklistItem(index) {
        setEditing((prev) => {
          if (!prev) return prev;
          const items = parseChecklistItems(prev.body);
          items.splice(index, 1);
          if (items.length === 0) items.push({ done: false, text: '' });
          return { ...prev, body: checklistToMarkdown(items) };
        });
      }

      function addChecklistItem() {
        setEditing((prev) => {
          if (!prev) return prev;
          const items = parseChecklistItems(prev.body);
          items.push({ done: false, text: '' });
          return { ...prev, body: checklistToMarkdown(items) };
        });
      }

      async function saveEditing() {
        if (!editing || saving) return;
        if (String(editing.title || '').length > MAX_TITLE) { setModalError(`标题不能超过 ${MAX_TITLE} 个字符。`); return; }
        if (String(editing.body || '').length > MAX_BODY) { setModalError(`正文不能超过 ${MAX_BODY} 个字符。`); return; }
        const title = String(editing.title || '').trim() || '未命名便签';
        const note = {
          title, kind: editing.kind, status: editing.status, color: editing.color,
          pinned: editing.pinned === true, tags: parseTagsText(tagText), body: String(editing.body || ''),
        };
        const args = { note };
        if (!editing.isNew) {
          note.id = editing.id;
          args.expectedUpdated = editing.expectedUpdated;
        }
        setSaving(true);
        setModalError('');
        try {
          await notesApi('save', args);
          setEditing(null);
          notify('ok', editing.isNew ? '已新建便签。' : '已保存便签。');
          await load(true);
        } catch (err) {
          setModalError(errText(err));
        } finally {
          setSaving(false);
        }
      }

      async function patchNote(note, patch) {
        if (busyId) return;
        setBusyId(note.id);
        try {
          const payload = {
            id: note.id, title: note.title, kind: note.kind, status: note.status, color: note.color,
            pinned: note.pinned === true, tags: note.tags || [], body: note.body, ...patch,
          };
          await notesApi('save', { note: payload, expectedUpdated: note.updated });
          await load(true);
        } catch (err) {
          notify('err', '保存失败：' + errText(err));
        } finally {
          setBusyId(null);
        }
      }

      async function trashNote(note) {
        if (busyId) return;
        setBusyId(note.id);
        try {
          await notesApi('trash', { id: note.id });
          await load(true);
          notify('ok', '已移入垃圾桶，可在垃圾桶中恢复或彻底删除。');
        } catch (err) {
          notify('err', '移入垃圾桶失败：' + errText(err));
        } finally {
          setBusyId(null);
        }
      }

      async function restoreNote(note) {
        if (busyId) return;
        setBusyId(note.id);
        try {
          await notesApi('restore', { id: note.id });
          await load(true);
          notify('ok', '便签已恢复。');
        } catch (err) {
          notify('err', '恢复失败：' + errText(err));
        } finally {
          setBusyId(null);
        }
      }

      async function purgeNote(note) {
        if (busyId) return;
        const title = note.title || '未命名便签';
        if (typeof window !== 'undefined' && typeof window.confirm === 'function') {
          const ok = window.confirm(`彻底删除便签《${title}》？\n\n这会删除对应的 Markdown 文件，无法恢复。`);
          if (!ok) return;
        }
        setBusyId(note.id);
        try {
          await notesApi('purge', { id: note.id });
          await load(true);
          notify('ok', '已彻底删除便签并删除 Markdown 文件。');
        } catch (err) {
          notify('err', '彻底删除失败：' + errText(err));
        } finally {
          setBusyId(null);
        }
      }

      function trashFromEditor() {
        if (!editing || editing.isNew) return;
        const note = editing;
        setEditing(null);
        trashNote(note);
      }

      function switchView(next) { setView(next); setQuery(''); }

      const folderName = (() => {
        if (!data.folder) return '尚未选择文件夹';
        const normalized = data.folder.replace(/[\\/]+$/, '');
        const parts = normalized.split(/[\\/]/).filter(Boolean);
        return parts[parts.length - 1] || data.folder;
      })();

      function topbar() {
        return h('div', { className: 'ctr-notes-topbar' },
          h('div', { className: 'ctr-notes-brand' },
            h('span', { className: 'ctr-notes-brand-mark', 'aria-hidden': 'true' }, '🗒️'),
            h('div', null,
              h('div', { className: 'ctr-notes-brand-title' }, '便签'),
              h('div', { className: 'ctr-notes-brand-sub', title: data.folder || '' }, data.folder ? '📁 ' + folderName : '先指定一个保存 Markdown 的文件夹'),
            ),
          ),
          h('div', { className: 'ctr-notes-tabs', role: 'tablist', 'aria-label': '便签视图' },
            [['active', '便签', counts.active], ['completed', '已完成', counts.completed], ['trash', '垃圾桶', counts.trash]].map(([id, label, count]) =>
              h('button', {
                key: id, type: 'button', role: 'tab', 'aria-selected': view === id ? 'true' : 'false',
                className: 'ctr-notes-tab' + (view === id ? ' is-active' : ''),
                onClick: () => switchView(id),
              }, label, h('span', { className: 'ctr-notes-count' }, count)),
            ),
          ),
          h('div', { className: 'ctr-notes-actions' },
            h('input', {
              className: 'ctr-notes-search', type: 'search', value: query, 'aria-label': '搜索便签', placeholder: '搜索标题、正文或标签…',
              onChange: (event) => setQuery(event && event.target ? event.target.value : ''),
            }),
            h('button', { type: 'button', className: 'ctr-notes-btn', title: '刷新便签并重新读取文件夹（包含外部编辑）', onClick: () => load(true) }, '刷新'),
            h('button', {
              type: 'button', className: 'ctr-notes-btn', title: '查看、输入或更换便签文件夹',
              onClick: () => setFolderOpen((open) => !open),
            }, data.folder ? '更换文件夹' : '选择文件夹'),
            h('button', {
              type: 'button', className: 'ctr-notes-btn is-primary', disabled: !data.folder, title: data.folder ? '新建便签' : '请先选择便签文件夹',
              onClick: openNew,
            }, '+ 新建便签'),
          ),
        );
      }

      function folderBar() {
        if (!folderOpen) return null;
        return h('div', { className: 'ctr-notes-folderbar' },
          h('span', { className: 'ctr-notes-label' }, '便签文件夹'),
          h('input', {
            type: 'text', value: folderDraft, 'aria-label': '便签文件夹绝对路径', placeholder: '例如 D:\\notes 或 /home/me/notes',
            onChange: (event) => setFolderDraft(event && event.target ? event.target.value : ''),
            onKeyDown: (event) => { if (event && event.key === 'Enter') applyFolder(); },
          }),
          h('button', { type: 'button', className: 'ctr-notes-btn', disabled: folderBusy, onClick: pickFolder }, '选择文件夹…'),
          h('button', { type: 'button', className: 'ctr-notes-btn is-primary', disabled: folderBusy || !folderDraft.trim(), onClick: () => applyFolder() }, folderBusy ? '应用中…' : '应用'),
          h('button', { type: 'button', className: 'ctr-notes-btn', disabled: folderBusy, onClick: () => setFolderOpen(false) }, '取消'),
        );
      }

      function setupView() {
        return h('div', { className: 'ctr-notes-setup' },
          h('div', { className: 'ctr-notes-setup-icon', 'aria-hidden': 'true' }, '🗂️'),
          h('h2', null, '先指定一个便签文件夹'),
          h('p', null, '所有便签都会保存在这个文件夹里，每个便签是一个独立的 Markdown 文件；选中用于注入的便签会随对话轮次进入模型上下文。使用前必须指定文件夹。'),
          h('div', { className: 'ctr-notes-setup-row' },
            h('input', {
              type: 'text', value: folderDraft, 'aria-label': '便签文件夹绝对路径', placeholder: '文件夹绝对路径，例如 D:\\notes',
              onChange: (event) => setFolderDraft(event && event.target ? event.target.value : ''),
              onKeyDown: (event) => { if (event && event.key === 'Enter') applyFolder(); },
            }),
            h('button', { type: 'button', className: 'ctr-notes-btn', disabled: folderBusy, onClick: pickFolder }, '选择文件夹…'),
            h('button', { type: 'button', className: 'ctr-notes-btn is-primary', disabled: folderBusy || !folderDraft.trim(), onClick: () => applyFolder() }, folderBusy ? '检查中…' : '使用这个文件夹'),
          ),
          h('div', { className: 'ctr-notes-hint' }, '只会管理带有本插件标记的 Markdown 便签；文件夹中的其他文件不会被改动。'),
        );
      }

      function modal() {
        if (!editing) return null;
        const bodyLen = String(editing.body || '').length;
        const titleLen = String(editing.title || '').length;
        const checklistItems = editing.kind === 'checklist' ? parseChecklistItems(editing.body) : [];
        const tagsPreview = parseTagsText(tagText);
        return h('div', { className: 'ctr-notes-backdrop', role: 'presentation', onMouseDown: (event) => { if (event && event.target === event.currentTarget) closeEditor(); } },
          h('div', { className: 'ctr-notes-modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': editing.isNew ? '新建便签' : '编辑便签' },
            h('div', { className: 'ctr-notes-modal-head' },
              h('h2', null, editing.isNew ? '新建便签' : '编辑便签'),
              h('span', { className: 'ctr-notes-hint' }, editing.isNew ? '保存后立即写入 Markdown 文件' : '编辑正文或元信息'),
              h('button', { type: 'button', className: 'ctr-notes-modal-close', 'aria-label': '关闭编辑', title: '关闭（Esc）', onClick: closeEditor }, '×'),
            ),
            h('div', { className: 'ctr-notes-modal-body' },
              h('input', {
                className: 'ctr-notes-input is-title', type: 'text', value: editing.title, maxLength: MAX_TITLE,
                'aria-label': '便签标题', placeholder: '标题', autoFocus: true,
                onChange: (event) => patchEditing({ title: event && event.target ? event.target.value : '' }),
              }),
              h('div', { className: 'ctr-notes-charline' },
                h('span', { className: titleLen > MAX_TITLE ? 'is-over' : '' }, `${titleLen} / ${MAX_TITLE} 标题`),
                h('span', null, `最近更新：${formatShortTime(editing.updated) || '尚未保存'}`),
              ),
              h('div', { className: 'ctr-notes-row' },
                h('span', { className: 'ctr-notes-label' }, '类型'),
                KINDS.map((kind) => h('button', {
                  key: kind.id, type: 'button', className: 'ctr-kind-tab' + (editing.kind === kind.id ? ' is-active' : ''),
                  onClick: () => changeKind(kind.id),
                }, kind.label)),
              ),
              h('div', { className: 'ctr-notes-row' },
                h('span', { className: 'ctr-notes-label' }, '颜色'),
                COLORS.map((color) => h('button', {
                  key: color.id, type: 'button', className: 'ctr-swatch' + (editing.color === color.id ? ' is-active' : ''),
                  'data-color': color.id, title: color.name, 'aria-label': '颜色：' + color.name,
                  onClick: () => patchEditing({ color: color.id }),
                })),
                h('button', {
                  type: 'button', className: 'ctr-notes-btn is-small', style: { marginLeft: '4px' },
                  onClick: () => patchEditing({ status: editing.status === 'completed' ? 'todo' : 'completed' }),
                }, editing.status === 'completed' ? '✓ 已完成（点击移回待办）' : '待办（点击标记已完成）'),
              ),
              editing.kind === 'checklist'
                ? h('div', { className: 'ctr-notes-checklist-editor' },
                    checklistItems.map((item, index) => h('div', { key: index, className: 'ctr-notes-checklist-row' },
                      h('button', {
                        type: 'button', className: 'ctr-notes-checkbtn' + (item.done ? ' is-done' : ''),
                        'aria-label': item.done ? '标记为未完成' : '标记为已完成', title: item.done ? '标记为未完成' : '标记为已完成',
                        onClick: () => updateChecklist(index, { done: !item.done }),
                      }, item.done ? '✓' : ''),
                      h('input', {
                        type: 'text', value: item.text, placeholder: '任务内容', 'aria-label': `任务 ${index + 1}`,
                        onChange: (event) => updateChecklist(index, { text: event && event.target ? event.target.value : '' }),
                        onKeyDown: (event) => {
                          if (event && event.key === 'Enter') { event.preventDefault(); addChecklistItem(); }
                        },
                      }),
                      h('button', { type: 'button', className: 'ctr-notes-checklist-remove', title: '移除这一项', 'aria-label': '移除这一项', onClick: () => removeChecklistItem(index) }, '×'),
                    )),
                    h('button', { type: 'button', className: 'ctr-notes-btn is-small', style: { alignSelf: 'flex-start', marginTop: '2px' }, onClick: addChecklistItem }, '+ 添加任务'),
                  )
                : h('textarea', {
                    className: 'ctr-notes-textarea' + (editing.kind === 'code' ? ' is-code' : ''),
                    value: editing.body, 'aria-label': '便签正文（Markdown）',
                    placeholder: editing.kind === 'code' ? '在这里写代码块（Markdown）…' : editing.kind === 'quote' ? '在这里写引用（Markdown，例如 > 文字）…' : '写点什么…（支持 Markdown）',
                    onChange: (event) => patchEditing({ body: event && event.target ? event.target.value : '' }),
                  }),
              h('div', { className: 'ctr-notes-row' },
                h('span', { className: 'ctr-notes-label' }, '标签'),
                h('input', {
                  className: 'ctr-notes-taginput', type: 'text', value: tagText, placeholder: '用空格或逗号分隔，例如：设计 开发',
                  'aria-label': '标签', onChange: (event) => setTagText(event && event.target ? event.target.value : ''),
                }),
              ),
              tagsPreview.length > 0 ? h('div', { className: 'ctr-notes-tagchips' }, tagsPreview.map((tag, i) => h('span', { key: i, className: 'ctr-notes-tagchip' }, '#' + tag))) : null,
              h('div', { className: 'ctr-notes-charline' },
                h('span', { className: bodyLen > MAX_BODY ? 'is-over' : '' }, `${bodyLen} / ${MAX_BODY} 正文字符`),
                h('span', null, editing.kind === 'checklist' ? '清单内容以 Markdown 任务列表保存' : '正文按 Markdown 原文保存'),
              ),
              modalError ? h('div', { className: 'ctr-notes-modal-error' }, modalError) : null,
            ),
            h('div', { className: 'ctr-notes-modal-foot' },
              !editing.isNew ? h('button', { type: 'button', className: 'ctr-notes-btn is-danger', disabled: saving, title: '移入垃圾桶，可在垃圾桶恢复', onClick: trashFromEditor }, '移入垃圾桶') : null,
              h('span', { className: 'is-spacer' }),
              h('button', { type: 'button', className: 'ctr-notes-btn', disabled: saving, onClick: closeEditor }, '取消'),
              h('button', { type: 'button', className: 'ctr-notes-btn is-primary', disabled: saving || bodyLen > MAX_BODY || titleLen > MAX_TITLE || titleLen === 0, onClick: saveEditing }, saving ? '保存中…' : '保存'),
            ),
          ),
        );
      }

      function boardContent() {
        if (data.loading) return h('div', { className: 'ctr-notes-empty' }, '正在读取便签…');
        if (data.loadError) {
          return h('div', { className: 'ctr-notes-empty' },
            h('div', { className: 'ctr-notes-empty-icon' }, '⚠️'),
            h('div', null, data.loadError),
            h('button', { type: 'button', className: 'ctr-notes-btn', onClick: () => load() }, '重试'),
          );
        }
        if (!data.folder) return setupView();
        const emptyText = view === 'trash'
          ? '垃圾桶是空的。删除的便签会先来到这里，可恢复或彻底删除。'
          : view === 'completed'
            ? '还没有已完成的便签。把便签标记为已完成后会出现在这里。'
            : query.trim() ? '没有匹配的便签。' : '还没有便签。点右上角「新建便签」记下第一条吧。';
        return h('div', { className: 'ctr-notes-grid' },
          filtered.length === 0
            ? h('div', { className: 'ctr-notes-empty', style: { gridColumn: '1 / -1' } },
                h('div', { className: 'ctr-notes-empty-icon' }, view === 'trash' ? '🗑️' : '📝'),
                h('div', null, emptyText),
                view === 'active' && !query.trim() ? h('button', { type: 'button', className: 'ctr-notes-btn is-primary', onClick: openNew }, '+ 新建便签') : null,
              )
            : filtered.map((note) => h(NoteCard, {
                key: note.id, note, view, busy: busyId === note.id,
                onOpen: openEdit,
                onStatus: (n) => patchNote(n, { status: n.status === 'completed' ? 'todo' : 'completed' }),
                onPin: (n) => patchNote(n, { pinned: !n.pinned }),
                onTrash: trashNote,
                onRestore: restoreNote,
                onPurge: purgeNote,
              })),
        );
      }

      return h('div', { className: 'ctr-notes-root' },
        h('style', null, NOTES_CSS),
        topbar(),
        folderBar(),
        message ? h('div', { className: 'ctr-notes-banner is-' + message.kind, role: 'status' },
          h('span', null, message.text),
          h('button', { type: 'button', 'aria-label': '关闭提示', onClick: () => setMessage(null) }, '×'),
        ) : null,
        data.warning ? h('div', { className: 'ctr-notes-banner is-warn' }, h('span', null, data.warning)) : null,
        data.errors && data.errors.length > 0
          ? h('div', { className: 'ctr-notes-banner is-warn' },
              h('span', null, '以下文件未被加载：' + data.errors.slice(0, 5).map((e) => `${e.file || '文件夹'}：${e.message}`).join('；') + (data.errors.length > 5 ? `；…另有 ${data.errors.length - 5} 个` : '')),
            )
          : null,
        boardContent(),
        modal(),
      );
    }

    function NotesInjectSection(props) {
      const { ctx, host, usingHost, run, busy: parentBusy, onChanged, onCycleNoteTool, noteStatus, noteMode } = props;
      const [open, setOpen] = useState(true);
      const [library, setLibrary] = useState({ loading: true, folder: '', notes: [], loadError: '' });
      const [query, setQuery] = useState('');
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
      const activeNotes = library.notes.filter((note) => !note.trashed && !selectedSet.has(note.id));
      const q = query.trim().toLowerCase();
      const candidates = activeNotes.filter((note) => {
        if (!q) return true;
        return [note.title || '', note.body || '', ...(Array.isArray(note.tags) ? note.tags : [])].join('\n').toLowerCase().includes(q);
      }).sort((a, b) => String(b.updated || '').localeCompare(String(a.updated || '')));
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
        applyIds([...ids, id]);
      }
      function remove(id) { applyIds(ids.filter((x) => x !== id)); }

      const modeLabel = TOOL_MODE_LABEL[noteMode || 'off'] || '关';
      const canCycle = Boolean(noteStatus) && !busy && !parentBusy;
      return h('div', { className: 'ctr-inj' },
        h('style', null, NOTES_CSS),
        h('div', { className: 'ctr-inj-head' },
          h('button', {
            type: 'button', className: 'ctr-inj-toggle', 'aria-expanded': open ? 'true' : 'false',
            onClick: () => setOpen((value) => !value),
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
                  ids.length < max ? h('input', {
                    className: 'ctr-inj-search', type: 'search', value: query, placeholder: '搜索可添加的便签…', 'aria-label': '搜索可添加的便签',
                    onChange: (event) => setQuery(event && event.target ? event.target.value : ''),
                  }) : h('div', { className: 'ctr-inj-note' }, '已达到 5 个上限；移除一个后才能继续添加。'),
                  ids.length < max
                    ? h('div', { className: 'ctr-inj-list' },
                        candidates.length === 0
                          ? h('div', { className: 'ctr-inj-note' }, activeNotes.length === 0 ? (library.notes.filter((n) => !n.trashed).length === 0 ? '便签库还是空的，请到「便签」页新建。' : '没有更多可添加的便签。') : '没有匹配的便签。')
                          : candidates.map((note) => h('button', {
                              key: note.id, type: 'button', className: 'ctr-inj-mini ctr-inj-add', disabled: busy || parentBusy,
                              title: '设为当前会话的注入便签',
                              onClick: () => add(note.id),
                            }, '+ ' + (note.title || '未命名便签'))),
                      )
                    : null,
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

    function registerNotesUi(ctx) {
      const disposers = [];
      const Page = (props) => h(NotesPage, { ...props, ctx });
      const slots = ctx && ctx.slots;
      if (!slots || typeof slots.inject !== 'function' || typeof slots.register !== 'function') return () => {};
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
      NotesPage,
      NotesInjectSection,
      NotesIcon,
      // exposed for focused unit tests of the pure helpers
      __test: { parseTagsText, parseChecklistItems, checklistToMarkdown, previewPlain, apiUrl },
    };
  },
});
