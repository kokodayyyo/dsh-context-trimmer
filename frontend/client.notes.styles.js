/**
 * 拾贴 Memoir styles — package-local DSH client chunk.
 *
 * CSS is derived from UI/便签参设计参考.html (tokens, topbar, note card, archive
 * sidebar, editor modal, toast), scoped under .ctr-notes-root so DSH chrome is
 * untouched. Prototype-only showcase sections (View B / View C) are omitted.
 * Only minimal container-query-like variants and the folder/trash additions
 * at the end are plugin-specific.
 */
window.__ModuleLoader__.load({
  id: '@local/dsh-context-trimmer',
  chunk: 'client.notes.styles.js',
  factory() {
    const NOTES_CSS = `.ctr-notes-root { --font-sans: "Inter", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", -apple-system, BlinkMacSystemFont, sans-serif;
      --font-mono: "JetBrains Mono", "SF Mono", "Fira Code", Consolas, monospace;
      --radius-2xl: 24px;
      --radius-xl: 20px;
      --radius-lg: 16px;
      --radius-md: 12px;
      --radius-sm: 8px;
      --radius-pill: 999px;
      --ease-spring: cubic-bezier(0.22, 1, 0.36, 1);
      --ease-bounce: cubic-bezier(0.34, 1.32, 0.52, 1);
      --topbar-h: 58px;
      --sidebar-w: 348px;
      
      --bg-canvas: #F3F2EE;
      --dot-color: rgba(24, 24, 27, 0.08);
      --surface: rgba(255, 255, 255, 0.88);
      --surface-solid: #FFFFFF;
      --surface-muted: rgba(24, 24, 27, 0.048);
      --border: rgba(24, 24, 27, 0.085);
      --border-strong: rgba(24, 24, 27, 0.15);
      --scrim: rgba(20, 20, 26, 0.34);
      --text-primary: #1F1F23;
      --text-secondary: #5B5B64;
      --text-muted: #8C8C96;
      --accent: #222226;
      --accent-text: #FFFFFF;
      
      --status-todo-bg: #FEF3C7;
      --status-todo-text: #92400E;
      --status-todo-border: rgba(217, 119, 6, 0.24);
      --status-done-bg: #DCFCE7;
      --status-done-text: #166534;
      --status-done-border: rgba(22, 163, 74, 0.24);
      --status-done-solid: #16A34A;
      --mark-bg: rgba(250, 204, 21, 0.44);
      --shadow-float: 0 12px 34px -12px rgba(24, 24, 27, 0.13), 0 2px 6px -1px rgba(24, 24, 27, 0.05);
      --shadow-dropdown: 0 24px 56px -14px rgba(24, 24, 27, 0.22), 0 4px 14px -2px rgba(24, 24, 27, 0.06);
      --shadow-modal: 0 36px 90px -18px rgba(15, 16, 20, 0.34), 0 4px 16px -2px rgba(15, 16, 20, 0.08);
      --shadow-note: 0 10px 24px -10px rgba(24, 24, 27, 0.10), 0 1px 3px rgba(24, 24, 27, 0.05);
      --shadow-note-hover: 0 20px 38px -14px rgba(24, 24, 27, 0.17), 0 4px 10px -2px rgba(24, 24, 27, 0.06);
      --shadow-note-drag: 0 28px 56px -14px rgba(24, 24, 27, 0.25), 0 8px 18px -4px rgba(24, 24, 27, 0.10);
      
      --note-yellow-bg: #FFF6CC;   --note-yellow-bar: #F5E6A6;   --note-yellow-dot: #EAB308;   --note-yellow-text: #3A3214;   --note-yellow-sub: #7A6B33;   --note-yellow-border: rgba(180, 145, 25, 0.18);
      --note-mint-bg: #E2F4EA;     --note-mint-bar: #CBEAD9;     --note-mint-dot: #22A06B;     --note-mint-text: #183628;     --note-mint-sub: #47745E;     --note-mint-border: rgba(34, 160, 107, 0.16);
      --note-blue-bg: #E3F0FC;     --note-blue-bar: #CEE2F7;     --note-blue-dot: #3B82F6;     --note-blue-text: #192F47;     --note-blue-sub: #4A6A8C;     --note-blue-border: rgba(59, 130, 246, 0.16);
      --note-coral-bg: #FCE6E8;    --note-coral-bar: #F7CFD3;    --note-coral-dot: #E55B6A;    --note-coral-text: #451F24;    --note-coral-sub: #844C53;    --note-coral-border: rgba(229, 91, 106, 0.17);
      --note-lavender-bg: #EFE8FC; --note-lavender-bar: #E1D5F7; --note-lavender-dot: #8B5CF6; --note-lavender-text: #2D2146; --note-lavender-sub: #65528B; --note-lavender-border: rgba(139, 92, 246, 0.16);
      --note-frost-bg: #FFFFFF;    --note-frost-bar: #F4F4F6;    --note-frost-dot: #94A3B8;    --note-frost-text: #1F1F23;    --note-frost-sub: #64646E;    --note-frost-border: rgba(24, 24, 27, 0.09); }
.ctr-notes-root[data-theme="dark"] { --bg-canvas: #121316;
      --dot-color: rgba(255, 255, 255, 0.065);
      --surface: rgba(28, 29, 34, 0.88);
      --surface-solid: #1D1E23;
      --surface-muted: rgba(255, 255, 255, 0.065);
      --border: rgba(255, 255, 255, 0.095);
      --border-strong: rgba(255, 255, 255, 0.18);
      --scrim: rgba(0, 0, 0, 0.58);
      --text-primary: #F2F2F5;
      --text-secondary: #A6A6B2;
      --text-muted: #767684;
      --accent: #F4F4F5;
      --accent-text: #18181B;
      --status-todo-bg: rgba(245, 158, 11, 0.18);
      --status-todo-text: #FCD34D;
      --status-todo-border: rgba(251, 191, 36, 0.28);
      --status-done-bg: rgba(34, 197, 94, 0.18);
      --status-done-text: #86EFAC;
      --status-done-border: rgba(74, 222, 128, 0.28);
      --status-done-solid: #22C55E;
      --mark-bg: rgba(250, 204, 21, 0.28);
      --shadow-float: 0 14px 36px -10px rgba(0, 0, 0, 0.56), 0 0 0 1px rgba(255, 255, 255, 0.06);
      --shadow-dropdown: 0 28px 64px -12px rgba(0, 0, 0, 0.72), 0 0 0 1px rgba(255, 255, 255, 0.08);
      --shadow-modal: 0 40px 100px -16px rgba(0, 0, 0, 0.8), 0 0 0 1px rgba(255, 255, 255, 0.1);
      --shadow-note: 0 12px 28px -10px rgba(0, 0, 0, 0.45), 0 1px 0 rgba(255, 255, 255, 0.06) inset;
      --shadow-note-hover: 0 22px 42px -12px rgba(0, 0, 0, 0.58), 0 1px 0 rgba(255, 255, 255, 0.09) inset;
      --shadow-note-drag: 0 32px 60px -12px rgba(0, 0, 0, 0.72), 0 0 0 1px rgba(255, 255, 255, 0.12);
      --note-yellow-bg: #2C2719;   --note-yellow-bar: #352E1D;   --note-yellow-dot: #FACC15;   --note-yellow-text: #F7ECC3;   --note-yellow-sub: #B7A56B;   --note-yellow-border: rgba(250, 204, 21, 0.16);
      --note-mint-bg: #1A2822;     --note-mint-bar: #20312A;     --note-mint-dot: #34D399;     --note-mint-text: #D4F1E2;     --note-mint-sub: #74A88F;     --note-mint-border: rgba(52, 211, 153, 0.16);
      --note-blue-bg: #1A2431;     --note-blue-bar: #202D3D;     --note-blue-dot: #60A5FA;     --note-blue-text: #D6E7FB;     --note-blue-sub: #7898BE;     --note-blue-border: rgba(96, 165, 250, 0.17);
      --note-coral-bg: #2E1E21;    --note-coral-bar: #382428;    --note-coral-dot: #FB7185;    --note-coral-text: #FADCE0;    --note-coral-sub: #B87B83;    --note-coral-border: rgba(251, 113, 133, 0.17);
      --note-lavender-bg: #251E31; --note-lavender-bar: #2E253D; --note-lavender-dot: #A78BFA; --note-lavender-text: #E9DFFD; --note-lavender-sub: #9B86C4; --note-lavender-border: rgba(167, 139, 250, 0.17);
      --note-frost-bg: #23252A;    --note-frost-bar: #2A2C33;    --note-frost-dot: #94A3B8;    --note-frost-text: #ECECF0;    --note-frost-sub: #8E909C;    --note-frost-border: rgba(255, 255, 255, 0.09); }
.ctr-notes-root [data-color="yellow"] { --n-bg: var(--note-yellow-bg);   --n-bar: var(--note-yellow-bar);   --n-dot: var(--note-yellow-dot);   --n-text: var(--note-yellow-text);   --n-sub: var(--note-yellow-sub);   --n-border: var(--note-yellow-border); }
.ctr-notes-root [data-color="mint"] { --n-bg: var(--note-mint-bg);     --n-bar: var(--note-mint-bar);     --n-dot: var(--note-mint-dot);     --n-text: var(--note-mint-text);     --n-sub: var(--note-mint-sub);     --n-border: var(--note-mint-border); }
.ctr-notes-root [data-color="blue"] { --n-bg: var(--note-blue-bg);     --n-bar: var(--note-blue-bar);     --n-dot: var(--note-blue-dot);     --n-text: var(--note-blue-text);     --n-sub: var(--note-blue-sub);     --n-border: var(--note-blue-border); }
.ctr-notes-root [data-color="coral"] { --n-bg: var(--note-coral-bg);    --n-bar: var(--note-coral-bar);    --n-dot: var(--note-coral-dot);    --n-text: var(--note-coral-text);    --n-sub: var(--note-coral-sub);    --n-border: var(--note-coral-border); }
.ctr-notes-root [data-color="lavender"] { --n-bg: var(--note-lavender-bg); --n-bar: var(--note-lavender-bar); --n-dot: var(--note-lavender-dot); --n-text: var(--note-lavender-text); --n-sub: var(--note-lavender-sub); --n-border: var(--note-lavender-border); }
.ctr-notes-root [data-color="frost"] { --n-bg: var(--note-frost-bg);    --n-bar: var(--note-frost-bar);    --n-dot: var(--note-frost-dot);    --n-text: var(--note-frost-text);    --n-sub: var(--note-frost-sub);    --n-border: var(--note-frost-border); }
.ctr-notes-root, .ctr-notes-root * { box-sizing: border-box; margin: 0; padding: 0; }
.ctr-notes-root, .ctr-notes-root { height: 100%;
      font-family: var(--font-sans);
      color: var(--text-primary);
      background-color: var(--bg-canvas);
      background-image: radial-gradient(var(--dot-color) 1.25px, transparent 1.25px);
      background-size: 22px 22px;
      -webkit-font-smoothing: antialiased;
      transition: background-color 0.26s var(--ease-spring), color 0.26s var(--ease-spring);
      overflow-x: hidden; }
.ctr-notes-root button, .ctr-notes-root input, .ctr-notes-root textarea { font-family: inherit; border: none; background: none; color: inherit; outline: none; }
.ctr-notes-root button { cursor: pointer; }
.ctr-notes-root textarea { resize: none; }
.ctr-notes-root .svg-icon { width: 15px; height: 15px;
      stroke: currentColor; fill: none;
      stroke-width: 1.85; stroke-linecap: round; stroke-linejoin: round;
      flex-shrink: 0; }
.ctr-notes-root mark { background: var(--mark-bg); color: inherit; padding: 0 2px; border-radius: 3px; }
.ctr-notes-root .kbd { display: inline-flex; align-items: center;
      padding: 1px 5px; border-radius: 5px;
      background: var(--surface-solid); border: 1px solid var(--border);
      font-family: var(--font-mono); font-size: 10px; color: var(--text-muted); line-height: 1.4; }
.ctr-notes-root .status-tag { display: inline-flex; align-items: center; justify-content: center;
      padding: 1.5px 4px; border-radius: 6px;
      font-size: 10.5px; font-weight: 660; letter-spacing: -0.01em;
      white-space: nowrap; flex-shrink: 0; border: 1px solid transparent; line-height: 1.35; }
.ctr-notes-root .status-tag.todo { background: var(--status-todo-bg); color: var(--status-todo-text); border-color: var(--status-todo-border); }
.ctr-notes-root .status-tag.completed { background: var(--status-done-bg); color: var(--status-done-text); border-color: var(--status-done-border); }
.ctr-notes-root .topbar { position: fixed;
      top: 14px; left: 16px; right: 16px;
      margin: 0 auto; max-width: 1440px; min-height: var(--topbar-h);
      z-index: 950;
      display: flex; align-items: center; justify-content: space-between; gap: 10px;
      padding: 7px 10px 7px 12px;
      border-radius: 18px;
      background: var(--surface);
      backdrop-filter: blur(20px) saturate(165%);
      -webkit-backdrop-filter: blur(20px) saturate(165%);
      border: 1px solid var(--border);
      box-shadow: var(--shadow-float); }
.ctr-notes-root .topbar-left, .ctr-notes-root .topbar-right { display: flex; align-items: center; gap: 8px; flex-shrink: 0; }
.ctr-notes-root .brand { display: flex; align-items: center; gap: 8px; font-weight: 680; font-size: 14px; letter-spacing: -0.01em; white-space: nowrap; padding-right: 4px; }
.ctr-notes-root .brand-mark { width: 26px; height: 26px; border-radius: 8px;
      background: linear-gradient(135deg, #FDE047 0%, #F59E0B 100%);
      display: grid; place-items: center; color: #422006;
      box-shadow: 0 2px 6px rgba(245, 158, 11, 0.32), inset 0 1px 0 rgba(255, 255, 255, 0.65); }
.ctr-notes-root .divider-v { width: 1px; height: 20px; background: var(--border); flex-shrink: 0; }
.ctr-notes-root .nav-tabs { display: flex; align-items: center; gap: 2px; padding: 3px; border-radius: var(--radius-pill); background: var(--surface-muted); }
.ctr-notes-root .nav-tab { padding: 5px 12px; border-radius: var(--radius-pill); font-size: 12.5px; font-weight: 550; color: var(--text-secondary); transition: all 0.2s var(--ease-spring); white-space: nowrap; }
.ctr-notes-root .nav-tab:hover { color: var(--text-primary); }
.ctr-notes-root .nav-tab.active { background: var(--surface-solid); color: var(--text-primary); box-shadow: 0 1px 4px rgba(0, 0, 0, 0.08); }
.ctr-notes-root .global-search-wrap { position: relative; flex: 1; max-width: 400px; min-width: 190px; }
.ctr-notes-root .global-search-box { height: 38px; padding: 0 10px 0 12px; border-radius: 12px;
      background: var(--surface-muted); border: 1px solid var(--border);
      display: flex; align-items: center; gap: 8px; color: var(--text-muted);
      transition: all 0.2s var(--ease-spring); }
.ctr-notes-root .global-search-box:focus-within { background: var(--surface-solid); border-color: var(--border-strong);
      box-shadow: 0 0 0 3.5px color-mix(in srgb, var(--accent) 8%, transparent); }
.ctr-notes-root .global-search-box input { flex: 1; font-size: 12.8px; color: var(--text-primary); min-width: 0; }
.ctr-notes-root .global-search-box input::placeholder { color: var(--text-muted); }
.ctr-notes-root .clear-btn { width: 20px; height: 20px; border-radius: 50%; display: none; place-items: center;
      color: var(--text-muted); background: var(--surface-muted); transition: all 0.15s; }
.ctr-notes-root .clear-btn.show { display: grid; }
.ctr-notes-root .clear-btn:hover { color: var(--text-primary); background: var(--border-strong); }
.ctr-notes-root .global-search-dropdown { position: absolute; top: calc(100% + 10px); left: 50%;
      transform: translateX(-50%) translateY(-6px);
      width: min(500px, calc(100vw - 32px)); max-height: 450px;
      display: flex; flex-direction: column;
      border-radius: 18px; background: var(--surface-solid);
      border: 1px solid var(--border-strong); box-shadow: var(--shadow-dropdown);
      overflow: hidden; opacity: 0; pointer-events: none;
      transition: opacity 0.2s var(--ease-spring), transform 0.2s var(--ease-spring);
      z-index: 1100; }
.ctr-notes-root .global-search-dropdown.open { opacity: 1; pointer-events: auto; transform: translateX(-50%) translateY(0); }
.ctr-notes-root .gs-header { padding: 10px 14px; border-bottom: 1px solid var(--border);
      display: flex; align-items: center; justify-content: space-between;
      font-size: 11.5px; color: var(--text-secondary);
      background: color-mix(in srgb, var(--surface-muted) 65%, var(--surface-solid)); }
.ctr-notes-root .gs-header strong { color: var(--text-primary); font-weight: 650; }
.ctr-notes-root .gs-list { overflow-y: auto; padding: 8px; display: flex; flex-direction: column; gap: 4px; max-height: 365px; }
.ctr-notes-root .gs-list::-webkit-scrollbar { width: 5px; }
.ctr-notes-root .gs-list::-webkit-scrollbar-thumb { background: var(--border-strong); border-radius: 99px; }
.ctr-notes-root .gs-item { display: flex; align-items: center; gap: 9px;
      padding: 9px 10px; border-radius: 12px;
      transition: background 0.14s ease; cursor: pointer; }
.ctr-notes-root .gs-item:hover { background: var(--surface-muted); }
.ctr-notes-root .gs-item-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
.ctr-notes-root .gs-item-title-row { display: flex; align-items: center; gap: 6px; }
.ctr-notes-root .gs-color-dot { width: 8px; height: 8px; border-radius: 50%; flex-shrink: 0; }
.ctr-notes-root .gs-item-title { font-size: 13px; font-weight: 620; color: var(--text-primary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ctr-notes-root .gs-item-excerpt { font-size: 11.8px; color: var(--text-secondary); line-height: 1.4; display: -webkit-box; -webkit-line-clamp: 1; -webkit-box-orient: vertical; overflow: hidden; }
.ctr-notes-root .gs-item-actions { display: flex; align-items: center; gap: 6px; flex-shrink: 0; }
.ctr-notes-root .gs-flip-btn { padding: 4px 8px; border-radius: 8px;
      font-size: 10.5px; font-weight: 600;
      border: 1px solid var(--border);
      background: var(--surface-solid);
      color: var(--text-secondary);
      white-space: nowrap;
      transition: all 0.15s; }
.ctr-notes-root .gs-flip-btn:hover { border-color: var(--status-done-solid); color: var(--status-done-text); background: var(--status-done-bg); }
.ctr-notes-root .gs-flip-btn.to-todo:hover { border-color: #D97706; color: var(--status-todo-text); background: var(--status-todo-bg); }
.ctr-notes-root .gs-empty { padding: 36px 16px; text-align: center; color: var(--text-muted); font-size: 12.5px; }
.ctr-notes-root .sidebar-toggle-btn { display: inline-flex; align-items: center; gap: 6px; height: 34px; padding: 0 11px;
      border-radius: var(--radius-pill); background: var(--surface-muted); border: 1px solid var(--border);
      font-size: 12.5px; font-weight: 560; color: var(--text-primary); white-space: nowrap;
      transition: all 0.18s var(--ease-spring); }
.ctr-notes-root .sidebar-toggle-btn:hover { background: var(--surface-solid); border-color: var(--border-strong); }
.ctr-notes-root .sidebar-toggle-btn.active { background: var(--status-done-bg); color: var(--status-done-text); border-color: var(--status-done-border); }
.ctr-notes-root .count-pill { display: inline-flex; align-items: center; justify-content: center; min-width: 18px; height: 18px; padding: 0 5px;
      border-radius: 99px; background: var(--surface-solid); color: var(--text-primary);
      font-family: var(--font-mono); font-size: 10.5px; font-weight: 650; box-shadow: 0 1px 2px rgba(0,0,0,0.08); }
.ctr-notes-root .sidebar-toggle-btn.active .count-pill { background: var(--status-done-solid); color: #fff; }
.ctr-notes-root .icon-btn { width: 34px; height: 34px; border-radius: var(--radius-pill); display: grid; place-items: center; color: var(--text-secondary); transition: all 0.18s var(--ease-spring); }
.ctr-notes-root .icon-btn:hover { background: var(--surface-muted); color: var(--text-primary); }
.ctr-notes-root .btn-primary { display: inline-flex; align-items: center; gap: 5px; padding: 0 13px; height: 34px;
      border-radius: var(--radius-pill); background: var(--accent); color: var(--accent-text);
      font-size: 12.5px; font-weight: 560; white-space: nowrap; transition: transform 0.16s var(--ease-spring), opacity 0.16s; }
.ctr-notes-root .btn-primary:hover { opacity: 0.9; transform: translateY(-1px); }
.ctr-notes-root .btn-primary:active { transform: scale(0.97); }
.ctr-notes-root .view { display: none; min-height: 100vh; width: 100%; }
.ctr-notes-root .view.active { display: block; animation: fadeIn 0.24s var(--ease-spring); }
@keyframes fadeIn { from { opacity: 0; transform: translateY(5px); } to { opacity: 1; transform: translateY(0); } }
.ctr-notes-root .board-stage { position: relative; width: 100%; min-height: 100vh;
      padding-top: 86px; padding-right: 0;
      transition: padding-right 0.3s var(--ease-spring);
      overflow-x: hidden; }
.ctr-notes-root.is-sidebar-open .board-stage { padding-right: calc(var(--sidebar-w) + 28px); }
.ctr-notes-root .board-empty-hint { position: absolute; top: 48%; left: 36%; transform: translate(-50%, -50%);
      text-align: center; color: var(--text-muted); font-size: 13.5px; line-height: 1.7;
      display: flex; flex-direction: column; align-items: center; gap: 10px; pointer-events: none; }
.ctr-notes-root .sticky-note { position: absolute; box-sizing: border-box; width: 280px; height: 280px; border-radius: var(--radius-lg);
      background-color: var(--n-bg);
      background-image: radial-gradient(rgba(0,0,0,0.018) 1px, transparent 0), linear-gradient(180deg, rgba(255,255,255,0.22) 0%, rgba(255,255,255,0) 42%);
      background-size: 10px 10px, 100% 100%;
      border: 1px solid var(--n-border); color: var(--n-text);
      box-shadow: var(--shadow-note); overflow: hidden;
      display: flex; flex-direction: column;
      transition: box-shadow 0.22s var(--ease-spring), transform 0.24s var(--ease-spring), opacity 0.22s ease, background-color 0.22s ease; }
.ctr-notes-root[data-theme="dark"] .sticky-note { background-image: linear-gradient(180deg, rgba(255,255,255,0.04) 0%, rgba(255,255,255,0) 38%); }
.ctr-notes-root .sticky-note:hover { box-shadow: var(--shadow-note-hover); transform: translateY(-2px) rotate(0deg) !important; }
.ctr-notes-root .sticky-note.dragging { box-shadow: var(--shadow-note-drag); transform: scale(1.025) rotate(0.4deg) !important; transition: box-shadow 0.14s ease; cursor: grabbing; user-select: none; }
.ctr-notes-root .sticky-note.leaving-to-done { opacity: 0; transform: translateX(120px) scale(0.86) rotate(2.5deg) !important; pointer-events: none; }
.ctr-notes-root .sticky-note.just-restored { animation: popIn 0.3s var(--ease-bounce); }
.ctr-notes-root .sticky-note.flash-focus { animation: focusPulse 1.1s var(--ease-spring); }
@keyframes popIn { from { opacity: 0; transform: scale(0.88) translateX(22px); } to { opacity: 1; transform: scale(1) translateX(0); } }
@keyframes focusPulse { 0%, 100% { box-shadow: var(--shadow-note-hover); } 30%, 60% { box-shadow: 0 0 0 4px var(--n-dot), var(--shadow-note-drag); } }
.ctr-notes-root .sticky-note.pinned::before { content: ""; position: absolute; top: 0; left: 50%; transform: translateX(-50%);
      width: 44px; height: 3.5px; border-radius: 0 0 4px 4px; background: var(--n-dot); z-index: 2; }
.ctr-notes-root .note-header { flex: none; height: 36px; padding: 0 8px 0 12px;
      display: flex; align-items: center; justify-content: space-between;
      background: color-mix(in srgb, var(--n-bar) 56%, transparent);
      border-bottom: 1px solid color-mix(in srgb, var(--n-border) 70%, transparent);
      cursor: grab; user-select: none; }
.ctr-notes-root .note-header:active { cursor: grabbing; }
.ctr-notes-root .note-swatches { display: flex; align-items: center; gap: 5px; opacity: 0.44; transition: opacity 0.2s; }
.ctr-notes-root .sticky-note:hover .note-swatches { opacity: 1; }
.ctr-notes-root .swatch-dot { width: 11px; height: 11px; border-radius: 50%; border: 1.5px solid rgba(0, 0, 0, 0.12); transition: transform 0.15s var(--ease-spring), box-shadow 0.15s; flex-shrink: 0; }
.ctr-notes-root .swatch-dot:hover { transform: scale(1.22); }
.ctr-notes-root .swatch-dot.active { box-shadow: 0 0 0 2px var(--n-bg), 0 0 0 3.5px var(--n-dot); }
.ctr-notes-root .note-actions { display: flex; align-items: center; gap: 1px; }
.ctr-notes-root .note-btn { width: 24px; height: 24px; border-radius: 6px; display: grid; place-items: center; color: var(--n-sub); opacity: 0.5; transition: all 0.15s ease; }
.ctr-notes-root .sticky-note:hover .note-btn, .ctr-notes-root .note-btn.is-pinned { opacity: 1; }
.ctr-notes-root .note-btn:hover { background: rgba(0, 0, 0, 0.06); color: var(--n-text); }
.ctr-notes-root[data-theme="dark"] .note-btn:hover { background: rgba(255, 255, 255, 0.09); }
.ctr-notes-root .note-btn.is-pinned { color: var(--n-dot); }
.ctr-notes-root .note-click-area { cursor: pointer;
      position: relative; flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; overflow: hidden;
      transition: background-color 0.16s ease; }
.ctr-notes-root .note-click-area:hover { background: color-mix(in srgb, var(--n-bar) 18%, transparent); }
.ctr-notes-root .note-body { flex: 1 1 auto; min-height: 0; overflow: hidden; padding: 13px 15px 10px; display: flex; flex-direction: column; gap: 8px; }
.ctr-notes-root .note-title { font-size: 14.5px; font-weight: 660; line-height: 1.4; letter-spacing: -0.01em; }
.ctr-notes-root .note-content { font-size: 12.8px; line-height: 1.64; opacity: 0.9; white-space: pre-wrap; display: -webkit-box; -webkit-line-clamp: 5; -webkit-box-orient: vertical; overflow: hidden; }
.ctr-notes-root .checklist { display: flex; flex-direction: column; gap: 6px; margin-top: 2px; }
.ctr-notes-root .check-item { display: flex; align-items: flex-start; gap: 8px; font-size: 12.5px; line-height: 1.45; cursor: pointer; padding: 1px 0; }
.ctr-notes-root .check-box { width: 15px; height: 15px; margin-top: 2px; border-radius: 5px; border: 1.6px solid color-mix(in srgb, var(--n-sub) 65%, transparent); display: grid; place-items: center; flex-shrink: 0; transition: all 0.16s var(--ease-spring); }
.ctr-notes-root .check-box svg { width: 10px; height: 10px; stroke: #fff; stroke-width: 2.6; opacity: 0; transform: scale(0.5); transition: all 0.16s var(--ease-spring); }
.ctr-notes-root .check-item.done .check-box { background: var(--n-dot); border-color: var(--n-dot); }
.ctr-notes-root .check-item.done .check-box svg { opacity: 1; transform: scale(1); }
.ctr-notes-root .check-item.done .check-label { text-decoration: line-through; color: var(--n-sub); opacity: 0.76; }
.ctr-notes-root .code-snippet { margin-top: 2px; padding: 8px 10px; border-radius: var(--radius-sm);
      background: rgba(0, 0, 0, 0.05); border: 1px solid color-mix(in srgb, var(--n-border) 80%, transparent);
      font-family: var(--font-mono); font-size: 11px; line-height: 1.55; overflow-x: auto;
      max-height: 98px; overflow-y: hidden; }
.ctr-notes-root[data-theme="dark"] .code-snippet { background: rgba(0, 0, 0, 0.28); }
.ctr-notes-root .quote-block { border-left: 2.5px solid var(--n-dot); padding: 2px 0 2px 10px; color: var(--n-sub); font-size: 12.4px; line-height: 1.6; }
.ctr-notes-root .note-meta-row { flex: none; padding: 0 15px 10px; display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.ctr-notes-root .note-tags { display: flex; flex-wrap: wrap; gap: 4px; }
.ctr-notes-root .tag-pill { padding: 2px 7px; border-radius: 6px; background: color-mix(in srgb, var(--n-dot) 12%, transparent); color: var(--n-sub); font-size: 10.5px; font-weight: 560; }
.ctr-notes-root .note-time { font-family: var(--font-mono); font-size: 10px; color: var(--n-sub); opacity: 0.82; white-space: nowrap; }
.ctr-notes-root .edit-pill-hint { position: absolute; right: 12px; top: 12px;
      padding: 2px 7px; border-radius: 99px;
      background: color-mix(in srgb, var(--n-bg) 88%, #fff);
      border: 1px solid var(--n-border);
      font-size: 10px; font-weight: 600; color: var(--n-sub);
      opacity: 0; transform: translateY(-2px);
      transition: all 0.16s ease; pointer-events: none; }
.ctr-notes-root .note-click-area:hover .edit-pill-hint { opacity: 1; transform: translateY(0); }
.ctr-notes-root .note-status-bar { flex: none; padding: 9px 12px 11px;
      border-top: 1px dashed color-mix(in srgb, var(--n-border) 95%, transparent);
      background: color-mix(in srgb, var(--n-bar) 26%, transparent); }
.ctr-notes-root .status-switch { position: relative; display: grid; grid-template-columns: 1fr 1fr; align-items: center;
      height: 32px; padding: 3px; border-radius: var(--radius-pill);
      background: color-mix(in srgb, var(--n-text) 8%, transparent);
      border: 1px solid color-mix(in srgb, var(--n-text) 6.5%, transparent);
      user-select: none; touch-action: none; cursor: pointer; }
.ctr-notes-root[data-theme="dark"] .status-switch { background: rgba(0, 0, 0, 0.3); border-color: rgba(255, 255, 255, 0.09); }
.ctr-notes-root .status-thumb { position: absolute; top: 3px; left: 3px;
      width: calc(50% - 3px); height: calc(100% - 6px);
      border-radius: var(--radius-pill); background: #FFFFFF;
      box-shadow: 0 2px 6px rgba(0, 0, 0, 0.13), 0 0 0 0.5px rgba(0, 0, 0, 0.05);
      transform: translateX(0%);
      transition: transform 0.22s var(--ease-bounce), background-color 0.2s ease;
      pointer-events: none; }
.ctr-notes-root[data-theme="dark"] .status-thumb { background: rgba(255, 255, 255, 0.18); box-shadow: 0 2px 8px rgba(0, 0, 0, 0.38); }
.ctr-notes-root .status-switch.is-completed .status-thumb { transform: translateX(100%); background: var(--status-done-solid);
      box-shadow: 0 2px 8px rgba(22, 163, 74, 0.36); }
.ctr-notes-root .status-opt { position: relative; z-index: 2; height: 100%;
      display: inline-flex; align-items: center; justify-content: center; gap: 4px;
      font-size: 11.6px; font-weight: 620; color: var(--n-sub);
      border-radius: var(--radius-pill); transition: color 0.18s ease; pointer-events: none; }
.ctr-notes-root .status-switch:not(.is-completed) .status-opt.opt-todo { color: #1F1F23; }
.ctr-notes-root[data-theme="dark"] .status-switch:not(.is-completed) .status-opt.opt-todo { color: #FFFFFF; }
.ctr-notes-root .status-switch.is-completed .status-opt.opt-done { color: #FFFFFF; }
.ctr-notes-root .status-opt .mini-dot { width: 6px; height: 6px; border-radius: 50%; background: currentColor; opacity: 0.72; }
.ctr-notes-root .status-switch.compact { height: 25px; padding: 2px; width: 118px; flex-shrink: 0; }
.ctr-notes-root .status-switch.compact .status-thumb { top: 2px; left: 2px; width: calc(50% - 2px); height: calc(100% - 4px); }
.ctr-notes-root .status-switch.compact .status-opt { font-size: 10.3px; gap: 2.5px; }
.ctr-notes-root .completed-sidebar { position: fixed; top: 84px; right: 16px; bottom: 16px;
      width: var(--sidebar-w); max-width: calc(100vw - 32px); z-index: 820;
      display: flex; flex-direction: column; border-radius: var(--radius-xl);
      background: var(--surface); backdrop-filter: blur(22px) saturate(165%);
      -webkit-backdrop-filter: blur(22px) saturate(165%);
      border: 1px solid var(--border); box-shadow: var(--shadow-float);
      overflow: hidden; transform: translateX(calc(100% + 28px)); opacity: 0; pointer-events: none;
      transition: transform 0.3s var(--ease-spring), opacity 0.24s ease; }
.ctr-notes-root.is-sidebar-open .completed-sidebar { transform: translateX(0); opacity: 1; pointer-events: auto; }
.ctr-notes-root .sidebar-head { padding: 15px 14px 11px 16px; display: flex; align-items: center; justify-content: space-between; border-bottom: 1px solid var(--border); }
.ctr-notes-root .sidebar-title-wrap { display: flex; align-items: center; gap: 7px; font-size: 14px; font-weight: 680; }
.ctr-notes-root .sidebar-head-actions { display: flex; align-items: center; gap: 4px; }
.ctr-notes-root .sort-btn { display: inline-flex; align-items: center; gap: 4px; height: 28px; padding: 0 9px; border-radius: 8px; background: var(--surface-muted); border: 1px solid var(--border); font-size: 11px; font-weight: 560; color: var(--text-secondary); white-space: nowrap; }
.ctr-notes-root .sort-btn:hover { color: var(--text-primary); border-color: var(--border-strong); }
.ctr-notes-root .sidebar-search-wrap { padding: 11px 14px 9px; border-bottom: 1px solid var(--border); display: flex; flex-direction: column; gap: 6px; }
.ctr-notes-root .sidebar-search-box { height: 36px; padding: 0 9px 0 11px; border-radius: 10px; background: var(--surface-solid); border: 1px solid var(--border); display: flex; align-items: center; gap: 7px; color: var(--text-muted); transition: all 0.18s; }
.ctr-notes-root .sidebar-search-box:focus-within { border-color: var(--status-done-solid); box-shadow: 0 0 0 3px color-mix(in srgb, var(--status-done-solid) 15%, transparent); }
.ctr-notes-root .sidebar-search-box input { flex: 1; font-size: 12.2px; color: var(--text-primary); min-width: 0; }
.ctr-notes-root .sidebar-search-meta { display: flex; align-items: center; justify-content: space-between; font-size: 10.8px; color: var(--text-muted); padding: 0 2px; }
.ctr-notes-root .scope-chip { font-weight: 580; color: var(--status-done-text); }
.ctr-notes-root .sidebar-list { flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; padding: 10px 13px 16px; display: flex; flex-direction: column; gap: 10px; }
.ctr-notes-root .sidebar-list > * { flex: none; }
.ctr-notes-root .sidebar-list::-webkit-scrollbar { width: 5px; }
.ctr-notes-root .sidebar-list::-webkit-scrollbar-thumb { background: var(--border-strong); border-radius: 99px; }
.ctr-notes-root .date-group-label { display: flex; align-items: center; gap: 8px; font-size: 11px; font-weight: 650; color: var(--text-muted); padding: 4px 2px 0; }
.ctr-notes-root .date-group-label::after { content: ""; flex: 1; height: 1px; background: var(--border); }
.ctr-notes-root .completed-card { border-radius: 14px; background: color-mix(in srgb, var(--n-bg) 78%, var(--surface-solid));
      border: 1px solid var(--n-border); color: var(--n-text); overflow: hidden;
      transition: transform 0.2s var(--ease-spring), box-shadow 0.2s ease, opacity 0.2s ease; }
.ctr-notes-root .completed-card:hover { box-shadow: var(--shadow-note); transform: translateY(-1px); }
.ctr-notes-root .completed-card.leaving-to-todo { opacity: 0; transform: translateX(-80px) scale(0.92); pointer-events: none; }
.ctr-notes-root .completed-card.flash-focus { animation: focusPulseSidebar 1.1s var(--ease-spring); }
@keyframes focusPulseSidebar { 0%, 100% { box-shadow: none; } 30%, 60% { box-shadow: 0 0 0 3.5px var(--status-done-solid), var(--shadow-note-hover); } }
.ctr-notes-root .cc-body { padding: 11px 13px 9px; display: flex; flex-direction: column; gap: 5px; cursor: pointer; }
.ctr-notes-root .cc-top { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; }
.ctr-notes-root .cc-title { font-size: 13px; font-weight: 640; line-height: 1.38; color: var(--n-text); }
.ctr-notes-root .cc-excerpt { font-size: 11.8px; line-height: 1.5; color: var(--n-sub); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.ctr-notes-root .cc-time-row { display: flex; align-items: center; justify-content: space-between; gap: 6px; margin-top: 2px; font-family: var(--font-mono); font-size: 10.2px; color: var(--n-sub); }
.ctr-notes-root .cc-footer { padding: 7px 11px 9px; border-top: 1px dashed color-mix(in srgb, var(--n-border) 88%, transparent); display: flex; align-items: center; justify-content: space-between; gap: 8px; background: color-mix(in srgb, var(--n-bar) 22%, transparent); }
.ctr-notes-root .cc-del-btn { width: 24px; height: 24px; border-radius: 6px; display: grid; place-items: center; color: var(--n-sub); opacity: 0.45; transition: all 0.15s; flex-shrink: 0; }
.ctr-notes-root .completed-card:hover .cc-del-btn { opacity: 1; }
.ctr-notes-root .cc-del-btn:hover { background: rgba(239, 68, 68, 0.12); color: #DC2626; }
.ctr-notes-root .sidebar-empty { padding: 46px 18px; text-align: center; color: var(--text-muted); font-size: 12.5px; line-height: 1.65; }
.ctr-notes-root .sidebar-load-more { align-self: stretch; height: 34px; margin-top: 2px; border-radius: 9px; border: 1px solid var(--border); background: var(--surface-solid); color: var(--text-secondary); font-size: 11.5px; font-weight: 600; cursor: pointer; transition: color 0.15s ease, border-color 0.15s ease, background 0.15s ease; }
.ctr-notes-root .sidebar-load-more:hover { color: var(--text-primary); border-color: var(--border-strong); background: var(--surface); }
.ctr-notes-root .modal-backdrop { position: fixed; inset: 0; z-index: 1500;
      display: grid; place-items: center;
      padding: 20px;
      background: var(--scrim);
      backdrop-filter: blur(8px);
      -webkit-backdrop-filter: blur(8px);
      opacity: 0; pointer-events: none;
      transition: opacity 0.22s var(--ease-spring); }
.ctr-notes-root .modal-backdrop.open { opacity: 1; pointer-events: auto; }
.ctr-notes-root .editor-modal { width: min(630px, 100%);
      max-height: min(84vh, 720px);
      display: flex; flex-direction: column;
      border-radius: var(--radius-2xl);
      background: var(--n-bg);
      color: var(--n-text);
      border: 1px solid var(--n-border);
      box-shadow: var(--shadow-modal);
      overflow: hidden;
      transform: scale(0.92) translateY(16px);
      transition: transform 0.26s var(--ease-bounce), background-color 0.24s ease, border-color 0.24s ease; }
.ctr-notes-root .modal-backdrop.open .editor-modal { transform: scale(1) translateY(0); }
    /* Note editor: 69vh / 810px (25% shorter than the earlier 92vh / 1080px); width stays unchanged. */
    .ctr-notes-root .editor-modal.note-editor-modal { height: min(69vh, 810px); max-height: calc(100vh - 28px); }
    .ctr-notes-root .note-editor-modal .modal-body { min-height: 0; }
    .ctr-notes-root .note-editor-modal .modal-body > .modal-textarea { flex: 1 1 auto; min-height: 260px; }
    .ctr-notes-root .note-editor-modal .modal-body > .modal-quote-wrap { flex: 1 1 auto; min-height: 260px; display: flex; }
    .ctr-notes-root .note-editor-modal .modal-quote-wrap .modal-textarea { min-height: 260px; flex: 1 1 auto; }
    .ctr-notes-root .note-editor-modal .modal-code-wrap { flex: 1 1 auto; min-height: 0; }
    .ctr-notes-root .note-editor-modal .modal-code-wrap .modal-code-textarea { flex: 1 1 auto; min-height: 260px; }
    .ctr-notes-root .note-editor-modal .modal-checklist { flex: 1 1 auto; min-height: 0; }
.ctr-notes-root .modal-head { padding: 13px 16px;
      display: flex; align-items: center; justify-content: space-between; gap: 12px;
      background: color-mix(in srgb, var(--n-bar) 60%, transparent);
      border-bottom: 1px solid color-mix(in srgb, var(--n-border) 80%, transparent); }
.ctr-notes-root .modal-head-left { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.ctr-notes-root .modal-head-right { display: flex; align-items: center; gap: 4px; }
.ctr-notes-root .note-mode-switch { display: inline-flex; align-items: center; gap: 2px; margin-right: 4px; padding: 2px; border-radius: 8px; background: color-mix(in srgb, var(--n-text) 7%, transparent); }
.ctr-notes-root[data-theme="dark"] .note-mode-switch { background: rgba(0, 0, 0, 0.26); }
.ctr-notes-root .note-mode-btn { padding: 4px 9px; border-radius: 6px; font-size: 11px; font-weight: 600; color: var(--n-sub); transition: all 0.16s ease; }
.ctr-notes-root .note-mode-btn:hover { color: var(--n-text); }
.ctr-notes-root .note-mode-btn.active { background: var(--surface-solid); color: var(--text-primary); box-shadow: 0 1px 4px rgba(0, 0, 0, 0.1); }
.ctr-notes-root .modal-swatches { display: flex; align-items: center; gap: 6px; }
.ctr-notes-root .modal-swatches .swatch-dot { width: 15px; height: 15px; }
.ctr-notes-root .modal-ctrl-strip { padding: 10px 20px;
      display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 10px;
      border-bottom: 1px dashed color-mix(in srgb, var(--n-border) 95%, transparent);
      background: color-mix(in srgb, var(--n-bar) 22%, transparent); }
.ctr-notes-root .type-tabs { display: flex; align-items: center; gap: 2px;
      padding: 3px; border-radius: 10px;
      background: color-mix(in srgb, var(--n-text) 7%, transparent); }
.ctr-notes-root[data-theme="dark"] .type-tabs { background: rgba(0, 0, 0, 0.26); }
.ctr-notes-root .type-tab { padding: 4px 10px; border-radius: 7px; font-size: 11.5px; font-weight: 600;
      color: var(--n-sub); transition: all 0.16s ease; }
.ctr-notes-root .type-tab.active { background: var(--surface-solid); color: var(--text-primary);
      box-shadow: 0 1px 4px rgba(0, 0, 0, 0.1); }
.ctr-notes-root .modal-body { flex: 1; overflow-y: auto;
      padding: 18px 22px 16px;
      display: flex; flex-direction: column; gap: 14px; }
.ctr-notes-root .modal-body::-webkit-scrollbar { width: 6px; }
.ctr-notes-root .modal-body::-webkit-scrollbar-thumb { background: color-mix(in srgb, var(--n-sub) 30%, transparent); border-radius: 99px; }
.ctr-notes-root .modal-title-input { width: 100%; font-size: 20px; font-weight: 700; line-height: 1.35;
      letter-spacing: -0.02em; color: var(--n-text); }
.ctr-notes-root .modal-title-input::placeholder { color: var(--n-sub); opacity: 0.55; }
.ctr-notes-root .note-read-title { margin: 0; color: var(--n-text); font-size: 20px; font-weight: 700; line-height: 1.35; letter-spacing: -0.02em; overflow-wrap: anywhere; }
.ctr-notes-root .note-read-body { color: var(--n-text); font-size: 14px; line-height: 1.75; overflow-wrap: anywhere; }
.ctr-notes-root .note-read-body.is-quote { border-left: 3.5px solid var(--n-dot); padding-left: 14px; }
.ctr-notes-root .note-read-markdown { min-width: 0; max-width: 100%; overflow-x: auto; }
.ctr-notes-root .note-read-markdown pre { max-width: 100%; overflow-x: auto; }
.ctr-notes-root .note-read-markdown img { max-width: 100%; height: auto; }
.ctr-notes-root .note-read-markdown table { max-width: 100%; }
.ctr-notes-root .note-read-fallback { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; font-family: var(--font-mono); font-size: 12.5px; line-height: 1.7; }
.ctr-notes-root .note-read-empty { padding: 18px 0; color: var(--n-sub); font-size: 12.5px; }
.ctr-notes-root .note-read-checklist { display: flex; flex-direction: column; gap: 7px; }
.ctr-notes-root .note-read-check-item { display: flex; align-items: flex-start; gap: 9px; padding: 6px 9px; border-radius: 9px; background: color-mix(in srgb, var(--surface-solid) 42%, transparent); border: 1px solid color-mix(in srgb, var(--n-border) 75%, transparent); }
.ctr-notes-root .note-read-check-text { flex: 1; min-width: 0; color: var(--n-text); font-size: 13.5px; line-height: 1.55; overflow-wrap: anywhere; }
.ctr-notes-root .note-read-check-item.done .note-read-check-text { color: var(--n-sub); text-decoration: line-through; opacity: 0.78; }
.ctr-notes-root .modal-textarea { width: 100%; min-height: 180px; font-size: 14px; line-height: 1.75;
      color: var(--n-text); padding: 2px 0; }
.ctr-notes-root .modal-textarea::placeholder { color: var(--n-sub); opacity: 0.55; }
.ctr-notes-root .modal-code-textarea { width: 100%; min-height: 165px; padding: 13px 15px; border-radius: 12px;
      background: rgba(0, 0, 0, 0.055); border: 1px solid var(--n-border);
      font-family: var(--font-mono); font-size: 12.5px; line-height: 1.65; color: var(--n-text); }
.ctr-notes-root[data-theme="dark"] .modal-code-textarea { background: rgba(0, 0, 0, 0.34); }
.ctr-notes-root .modal-quote-wrap { border-left: 3.5px solid var(--n-dot); padding-left: 14px; }
.ctr-notes-root .modal-checklist { display: flex; flex-direction: column; gap: 8px; }
.ctr-notes-root .mc-progress { font-size: 11.5px; font-weight: 600; color: var(--n-sub); font-family: var(--font-mono); margin-bottom: 2px; }
.ctr-notes-root .mc-item { display: flex; align-items: center; gap: 9px;
      padding: 7px 10px; border-radius: 10px;
      background: color-mix(in srgb, var(--surface-solid) 42%, transparent);
      border: 1px solid color-mix(in srgb, var(--n-border) 75%, transparent); }
.ctr-notes-root .mc-item input[type="text"] { flex: 1; font-size: 13.5px; color: var(--n-text); }
.ctr-notes-root .mc-item.done input[type="text"] { text-decoration: line-through; color: var(--n-sub); opacity: 0.78; }
.ctr-notes-root .mc-del { width: 22px; height: 22px; border-radius: 6px; display: grid; place-items: center; color: var(--n-sub); opacity: 0.55; }
.ctr-notes-root .mc-del:hover { opacity: 1; background: rgba(239, 68, 68, 0.14); color: #DC2626; }
.ctr-notes-root .mc-add-row { display: flex; align-items: center; gap: 8px; margin-top: 4px; }
.ctr-notes-root .mc-add-input { flex: 1; height: 36px; padding: 0 12px; border-radius: 10px;
      background: color-mix(in srgb, var(--surface-solid) 55%, transparent);
      border: 1px dashed var(--n-border); font-size: 13px; color: var(--n-text); }
.ctr-notes-root .mc-add-input:focus { border-style: solid; border-color: var(--n-dot); }
.ctr-notes-root .modal-tags-editor { display: flex; flex-wrap: wrap; align-items: center; gap: 6px;
      padding-top: 10px; border-top: 1px dashed color-mix(in srgb, var(--n-border) 80%, transparent); }
.ctr-notes-root .modal-tag-chip { display: inline-flex; align-items: center; gap: 4px;
      padding: 3px 8px; border-radius: 7px;
      background: color-mix(in srgb, var(--n-dot) 14%, transparent);
      color: var(--n-sub); font-size: 11.5px; font-weight: 600; }
.ctr-notes-root .modal-tag-chip button { display: grid; place-items: center; color: inherit; opacity: 0.65; }
.ctr-notes-root .modal-tag-chip button:hover { opacity: 1; }
.ctr-notes-root .modal-tag-input { height: 26px; width: 116px; padding: 0 8px; border-radius: 7px;
      background: color-mix(in srgb, var(--surface-solid) 50%, transparent);
      border: 1px dashed var(--n-border); font-size: 11.5px; color: var(--n-text); }
.ctr-notes-root .modal-foot { padding: 12px 20px;
      border-top: 1px solid color-mix(in srgb, var(--n-border) 85%, transparent);
      background: color-mix(in srgb, var(--n-bar) 36%, transparent);
      display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.ctr-notes-root .modal-foot-left { display: flex; align-items: center; gap: 12px; font-size: 11.5px; color: var(--n-sub); }
.ctr-notes-root .btn-danger-ghost { display: inline-flex; align-items: center; gap: 5px;
      padding: 6px 10px; border-radius: 9px; font-size: 12px; font-weight: 560;
      color: var(--n-sub); transition: all 0.15s; }
.ctr-notes-root .btn-danger-ghost:hover { background: rgba(239, 68, 68, 0.12); color: #DC2626; }
.ctr-notes-root .popup-badge { font-size: 10.5px; font-weight: 560; padding: 2px 7px; border-radius: var(--radius-pill); background: var(--surface-muted); color: var(--text-secondary); font-family: var(--font-mono); }
.ctr-notes-root .toast { position: fixed; bottom: 24px; left: 50%; transform: translateX(-50%) translateY(16px);
      display: flex; align-items: center; gap: 12px; padding: 9px 14px 9px 16px;
      border-radius: var(--radius-pill); background: var(--accent); color: var(--accent-text);
      font-size: 12.5px; font-weight: 560; opacity: 0; pointer-events: none;
      transition: all 0.24s var(--ease-spring); z-index: 1650; box-shadow: 0 12px 28px rgba(0, 0, 0, 0.26); }
.ctr-notes-root .toast.show { opacity: 1; pointer-events: auto; transform: translateX(-50%) translateY(0); }
.ctr-notes-root .toast-undo { padding: 3px 10px; border-radius: var(--radius-pill); background: rgba(255, 255, 255, 0.18); color: inherit; font-size: 11.5px; font-weight: 650; }
.ctr-notes-root[data-theme="dark"] .toast-undo { background: rgba(0, 0, 0, 0.14); }
.ctr-notes-root { position: relative; height: 100%; min-height: 100vh; overflow: hidden; }
.ctr-notes-root .ctr-board-scroll { position: absolute; inset: 0; overflow-y: auto; overflow-x: hidden; background: transparent; }
.ctr-notes-root .ctr-board-scroll .topbar { position: sticky; top: 14px; left: auto; right: auto; width: calc(100% - 32px); margin: 14px auto 0; }
.ctr-notes-root .topbar-right { flex-shrink: 1; min-width: 0; }
.ctr-notes-root .folder-toggle { max-width: 190px; }
.ctr-notes-root .folder-toggle .folder-label { display: inline-block; max-width: 118px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ctr-notes-root .nav-tab { display: inline-flex; align-items: center; gap: 5px; }
.ctr-notes-root .nav-tab .popup-badge { padding: 1px 5px; font-size: 9.5px; line-height: 1.35; }
/* Fixed responsive board: no drag, no stored x/y or rotation. */
.ctr-notes-root .board-stage { position: relative; display: flex; flex-wrap: wrap; align-items: flex-start; align-content: flex-start; gap: 22px 26px; width: 100%; min-height: calc(100vh - 86px); padding: 20px 24px 100px; overflow: visible; }
.ctr-notes-root .sticky-note { position: relative; left: auto !important; top: auto !important; width: 280px; flex: 0 0 280px; transform: none !important; }
.ctr-notes-root .sticky-note:hover { transform: translateY(-2px) !important; }
.ctr-notes-root .note-header { cursor: default; }
.ctr-notes-root .note-header:active { cursor: default; }
.ctr-notes-root .board-empty-hint { position: absolute; top: 42%; left: 50%; transform: translate(-50%, -50%); width: min(520px, 82%); }
.ctr-notes-root.is-sidebar-open .board-empty-hint { left: calc((100% - var(--sidebar-w) - 28px) / 2); }
.ctr-notes-root .board-empty-hint .btn-primary { position: relative; pointer-events: auto; margin-top: 4px; }
.ctr-notes-root .completed-sidebar { position: absolute; }
.ctr-notes-root > .modal-backdrop { position: absolute; }
.ctr-notes-root .toast { position: absolute; }
.ctr-notes-root .toast.is-error { background: #B91C1C; color: #fff; }
/* Folder setup modal (same paper/glass language as the note editor). */
.ctr-notes-root .folder-modal { width: min(580px, 100%); }
.ctr-notes-root .folder-head-title { display: flex; align-items: center; gap: 9px; font-size: 14.5px; font-weight: 680; letter-spacing: -0.01em; color: var(--n-text); }
.ctr-notes-root .folder-head-mark { width: 29px; height: 29px; border-radius: 9px; display: grid; place-items: center; color: #422006; background: linear-gradient(135deg, #FDE047 0%, #F59E0B 100%); box-shadow: 0 2px 6px rgba(245, 158, 11, 0.28), inset 0 1px 0 rgba(255, 255, 255, 0.65); }
.ctr-notes-root .folder-lead { display: flex; flex-direction: column; gap: 7px; }
.ctr-notes-root .folder-lead h3 { font-size: 19px; font-weight: 720; letter-spacing: -0.02em; line-height: 1.35; color: var(--n-text); }
.ctr-notes-root .folder-lead p { font-size: 12.6px; line-height: 1.75; color: var(--n-sub); }
.ctr-notes-root .folder-field-label { font-size: 11px; font-weight: 650; color: var(--n-sub); margin-bottom: -9px; }
.ctr-notes-root .folder-input { width: 100%; height: 40px; padding: 0 12px; border-radius: 11px; border: 1px solid var(--n-border); background: color-mix(in srgb, var(--surface-solid) 72%, transparent); color: var(--n-text); font-size: 12.8px; }
.ctr-notes-root .folder-input::placeholder { color: var(--n-sub); opacity: 0.65; }
.ctr-notes-root .folder-input:focus { border-color: var(--n-dot); box-shadow: 0 0 0 3px color-mix(in srgb, var(--n-dot) 18%, transparent); }
.ctr-notes-root .folder-current { font-family: var(--font-mono); font-size: 10.8px; line-height: 1.65; color: var(--n-sub); word-break: break-all; }
.ctr-notes-root .folder-note { font-size: 11.4px; line-height: 1.65; color: var(--n-sub); }
.ctr-notes-root .folder-alert { padding: 9px 11px; border-radius: 10px; background: rgba(239, 68, 68, 0.10); color: #B91C1C; font-size: 11.5px; line-height: 1.65; white-space: pre-wrap; word-break: break-word; }
.ctr-notes-root .folder-alert.is-warn { background: rgba(245, 158, 11, 0.12); color: #92400E; }
.ctr-notes-root[data-theme="dark"] .folder-alert { color: #FCA5A5; }
.ctr-notes-root[data-theme="dark"] .folder-alert.is-warn { color: #FCD34D; }
.ctr-notes-root .folder-foot-right { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.ctr-notes-root .folder-btn-ghost { display: inline-flex; align-items: center; gap: 5px; height: 34px; padding: 0 12px; border-radius: 10px; border: 1px solid var(--n-border); background: color-mix(in srgb, var(--surface-solid) 45%, transparent); color: var(--n-sub); font-size: 12px; font-weight: 600; white-space: nowrap; transition: all 0.15s; }
.ctr-notes-root .folder-btn-ghost:hover:not(:disabled) { color: var(--n-text); border-color: var(--n-dot); background: color-mix(in srgb, var(--surface-solid) 78%, transparent); }
.ctr-notes-root .folder-btn-primary { display: inline-flex; align-items: center; gap: 5px; height: 34px; padding: 0 14px; border-radius: 10px; background: var(--accent); color: var(--accent-text); font-size: 12.5px; font-weight: 600; white-space: nowrap; transition: opacity 0.15s, transform 0.15s; }
.ctr-notes-root .folder-btn-primary:hover:not(:disabled) { opacity: 0.9; transform: translateY(-1px); }
.ctr-notes-root .folder-btn-ghost:disabled, .ctr-notes-root .folder-btn-primary:disabled { opacity: 0.48; cursor: not-allowed; }
.ctr-notes-root .folder-modal .modal-foot-left { min-width: 0; flex: 1 1 180px; word-break: break-all; }
/* Trash cards reuse the sticky-note look, with a restore/purge bar. */
.ctr-notes-root .sticky-note.is-trash { cursor: default; }
.ctr-notes-root .sticky-note.is-trash:hover { transform: none !important; box-shadow: var(--shadow-note); }
.ctr-notes-root .sticky-note.is-trash .note-click-area { cursor: default; }
.ctr-notes-root .sticky-note.is-trash .note-click-area:hover { background: transparent; }
.ctr-notes-root .sticky-note.is-trash .edit-pill-hint { display: none; }
.ctr-notes-root .check-item.is-readonly { cursor: default; }
.ctr-notes-root .note-trash-label { display: inline-flex; align-items: center; gap: 4px; padding: 2px 7px; border-radius: 6px; background: color-mix(in srgb, var(--n-dot) 12%, transparent); color: var(--n-sub); font-size: 10.4px; font-weight: 650; }
.ctr-notes-root .note-swatches.is-static .swatch-dot { cursor: default; }
.ctr-notes-root .note-swatches.is-static .swatch-dot:hover { transform: none; }
.ctr-notes-root .trash-actions { padding: 9px 12px 11px; border-top: 1px dashed color-mix(in srgb, var(--n-border) 95%, transparent); background: color-mix(in srgb, var(--n-bar) 26%, transparent); display: flex; gap: 8px; }
.ctr-notes-root .trash-btn { flex: 1; height: 29px; border-radius: var(--radius-pill); display: inline-flex; align-items: center; justify-content: center; gap: 5px; font-size: 11.6px; font-weight: 620; transition: all 0.16s var(--ease-spring); white-space: nowrap; }
.ctr-notes-root .trash-btn.restore { background: var(--status-done-bg); color: var(--status-done-text); border: 1px solid var(--status-done-border); }
.ctr-notes-root .trash-btn.restore:hover { background: color-mix(in srgb, var(--status-done-solid) 22%, transparent); }
.ctr-notes-root .trash-btn.purge { background: rgba(239, 68, 68, 0.08); color: #B91C1C; border: 1px solid rgba(239, 68, 68, 0.24); }
.ctr-notes-root .trash-btn.purge:hover { background: rgba(239, 68, 68, 0.16); color: #991B1B; }
.ctr-notes-root[data-theme="dark"] .trash-btn.purge { color: #FCA5A5; }
.ctr-notes-root .confirm-modal { width: min(440px, 100%); }
.ctr-notes-root .confirm-modal .modal-body { padding: 18px 22px 20px; gap: 10px; }
.ctr-notes-root .confirm-title { font-size: 17px; font-weight: 700; letter-spacing: -0.01em; line-height: 1.4; }
.ctr-notes-root .confirm-text { font-size: 12.8px; line-height: 1.75; color: var(--n-sub); }
.ctr-notes-root .confirm-text b { color: var(--n-text); font-weight: 660; }
.ctr-notes-root .btn-danger-solid { display: inline-flex; align-items: center; gap: 5px; height: 34px; padding: 0 14px; border-radius: 10px; background: #DC2626; color: #fff; font-size: 12.5px; font-weight: 600; white-space: nowrap; transition: background 0.15s; }
.ctr-notes-root .btn-danger-solid:hover:not(:disabled) { background: #B91C1C; }
.ctr-notes-root .btn-danger-solid:disabled { opacity: 0.5; cursor: not-allowed; }
.ctr-notes-root .toast.is-error .toast-undo { background: rgba(255, 255, 255, 0.2); }
/* Container-driven variants: DSH may host the page in a pane narrower than the window. */
.ctr-notes-root.is-narrow .topbar { flex-wrap: wrap; padding: 8px 10px; }
.ctr-notes-root.is-narrow .ctr-board-scroll .topbar { margin-top: 10px; }
.ctr-notes-root.is-narrow .global-search-wrap { order: 3; max-width: none; width: 100%; flex-basis: 100%; }
.ctr-notes-root.is-narrow .topbar-right { margin-left: auto; }
.ctr-notes-root.is-narrow .board-stage { min-height: calc(100vh - 150px); padding-top: 16px; }
.ctr-notes-root.is-narrow.is-sidebar-open .board-stage { padding-right: 0; }
.ctr-notes-root.is-narrow .board-empty-hint, .ctr-notes-root.is-narrow.is-sidebar-open .board-empty-hint { left: 50%; }
.ctr-notes-root.is-narrow .completed-sidebar { top: 126px; }
.ctr-notes-root.is-compact .board-stage { display: grid; grid-template-columns: repeat(auto-fill, minmax(248px, 1fr)); gap: 14px; padding: 16px 14px 84px; }
.ctr-notes-root.is-compact .sticky-note { width: 100%; flex-basis: auto; }
.ctr-notes-root.is-compact .brand-name-text, .ctr-notes-root.is-compact .divider-v, .ctr-notes-root.is-compact .kbd-hint { display: none; }
.ctr-notes-root.is-compact .folder-toggle .folder-label { max-width: 66px; }
.ctr-notes-root.is-compact .board-empty-hint, .ctr-notes-root.is-compact.is-sidebar-open .board-empty-hint { left: 50%; top: 38%; }
.ctr-notes-root.is-compact .completed-sidebar { top: 126px; }
@media (max-width: 1080px) {
  .ctr-notes-root .board-stage { min-height: calc(100vh - 150px); padding-top: 16px; }
  .ctr-notes-root .ctr-board-scroll .topbar { margin-top: 10px; }
}
@media (max-width: 760px) {
  .ctr-notes-root .board-stage { display: grid; grid-template-columns: repeat(auto-fill, minmax(248px, 1fr)); gap: 14px; padding: 16px 14px 84px; }
  .ctr-notes-root .sticky-note { width: 100%; flex-basis: auto; }
  .ctr-notes-root .board-empty-hint, .ctr-notes-root.is-sidebar-open .board-empty-hint { left: 50%; top: 38%; }
  .ctr-notes-root .completed-sidebar { top: 126px; }
  .ctr-notes-root .folder-toggle .folder-label { max-width: 66px; }
}
`;

    const INJECT_CSS = `.ctr-inj, .ctr-inj * { box-sizing: border-box; }
.ctr-inj { font-family: var(--dsw-alias-font-sans, "Inter", "Microsoft YaHei", "PingFang SC", system-ui, sans-serif); display: flex; flex-direction: column; gap: 7px; padding: 9px 10px; border: 1px solid var(--dsw-alias-border-subtle, rgba(0, 0, 0, 0.10)); border-radius: 10px; background: color-mix(in srgb, var(--dsw-alias-bg-layer-1, #fff) 55%, transparent); color: var(--dsw-alias-text-primary, #1e293b); font-size: 12px; }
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
.ctr-inj-search-wrap { position: relative; width: 100%; }
.ctr-inj-search { width: 100%; min-width: 0; padding: 5px 7px; border: 1px solid var(--dsw-alias-border-subtle, #cbd5e1); border-radius: 7px; background: transparent; color: inherit; font: inherit; font-size: 11px; outline: none; }
.ctr-inj-search:focus { border-color: var(--dsw-alias-border-strong, #94a3b8); box-shadow: 0 0 0 2px color-mix(in srgb, var(--dsw-alias-text-primary, #1e293b) 10%, transparent); }
.ctr-inj-dropdown { position: absolute; top: calc(100% + 4px); left: 0; right: 0; z-index: 1200; display: flex; flex-direction: column; gap: 2px; padding: 5px; max-height: 280px; overflow-y: auto; border: 1px solid var(--dsw-alias-border-subtle, #cbd5e1); border-radius: 8px; background: var(--dsw-alias-bg-layer-1, #ffffff); color: var(--dsw-alias-text-primary, #1e293b); box-shadow: 0 10px 24px rgba(15, 23, 42, 0.16); }
.ctr-inj-dropdown-head { padding: 2px 4px 4px; color: var(--dsw-alias-text-muted, #94a3b8); font-size: 10.5px; line-height: 1.4; }
.ctr-inj-option { display: flex; align-items: center; gap: 8px; width: 100%; padding: 6px 7px; border: 1px solid transparent; border-radius: 6px; }
.ctr-inj-option:hover { background: color-mix(in srgb, var(--dsw-alias-text-primary, #1e293b) 8%, transparent); border-color: var(--dsw-alias-border-subtle, rgba(0, 0, 0, 0.08)); }
.ctr-inj-option-main { display: flex; flex-direction: column; gap: 2px; min-width: 0; flex: 1 1 auto; }
.ctr-inj-option-actions { display: flex; align-items: center; justify-content: flex-end; gap: 4px; flex: none; flex-wrap: wrap; }
.ctr-inj .ctr-inj-option-actions .ctr-inj-mini { display: inline-flex; align-items: center; justify-content: center; height: 30px; min-height: 30px; padding: 0 12px; border-radius: 8px; border: 1px solid transparent; font-size: 12px; font-weight: 650; line-height: 1; white-space: nowrap; transition: background 0.15s ease, border-color 0.15s ease, transform 0.15s ease; }
.ctr-inj .ctr-inj-option-actions .ctr-inj-inject-once { border-color: rgba(59, 130, 246, 0.5); background: rgba(59, 130, 246, 0.14); color: #1d4ed8; }
.ctr-inj .ctr-inj-option-actions .ctr-inj-inject-once:hover:not(:disabled) { border-color: rgba(59, 130, 246, 0.72); background: rgba(59, 130, 246, 0.24); color: #1e40af; transform: translateY(-1px); }
.ctr-inj .ctr-inj-option-actions .ctr-inj-inject-persist { border-color: rgba(16, 185, 129, 0.5); background: rgba(16, 185, 129, 0.15); color: #047857; }
.ctr-inj .ctr-inj-option-actions .ctr-inj-inject-persist:hover:not(:disabled) { border-color: rgba(16, 185, 129, 0.72); background: rgba(16, 185, 129, 0.25); color: #065f46; transform: translateY(-1px); }
.ctr-inj .ctr-inj-option-actions .ctr-inj-mini:disabled { opacity: 0.5; transform: none; }
.ctr-inj-option-title { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 11.5px; font-weight: 600; }
.ctr-inj-option-snippet { font-size: 10.5px; line-height: 1.45; color: var(--dsw-alias-text-muted, #94a3b8); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; word-break: break-word; }
.ctr-inj-dropdown-empty { padding: 8px 6px; color: var(--dsw-alias-text-muted, #94a3b8); font-size: 11px; line-height: 1.5; }
.ctr-inj-mode { border-radius: 999px; padding: 2px 8px; font: inherit; font-size: 11px; cursor: pointer; border: 1px solid var(--dsw-alias-border-subtle, #cbd5e1); background: transparent; color: var(--dsw-alias-text-muted, #94a3b8); }
.ctr-inj-mode.is-ask { border-color: rgba(245, 158, 11, 0.45); background: rgba(245, 158, 11, 0.12); color: #b45309; font-weight: 600; }
.ctr-inj-mode.is-direct { border-color: rgba(239, 68, 68, 0.45); background: rgba(239, 68, 68, 0.12); color: #b91c1c; font-weight: 600; }
.ctr-inj-mode:disabled { opacity: 0.5; cursor: not-allowed; }
.ctr-inj-hr { height: 1px; background: var(--dsw-alias-border-subtle, rgba(0, 0, 0, 0.08)); margin: 1px 0; }
/* Editable composer quotes normally swap the quote mark for × only on hover.
   Our one-shot notes are removable chips, so show the close × by default. */
[data-composer-quote] [data-quote-preview][data-removable] > button > svg:first-child { opacity: 0 !important; }
[data-composer-quote] [data-quote-preview][data-removable] > button > svg:last-child { opacity: 1 !important; }`;

    return { NOTES_CSS, INJECT_CSS };
  },
});
