/**
 * Sticky notes frontend ("拾贴 Memoir") — DSH client chunk.
 *
 * Visual language and interactions follow UI/便签参设计参考.html. The only
 * intentional omission is free dragging of sticky notes: the board is a fixed
 * responsive grid, and no board coordinates/rotation are stored on notes.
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

    // Filled from the reference stylesheet at build time (see placeholder below).
    const REFERENCE_CSS = `
    /* ============================================
       1. Design Tokens（视觉设计令牌）
    ============================================ */
    :root {
      --font-sans: "Inter", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", -apple-system, BlinkMacSystemFont, sans-serif;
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

      /* 亮色模式 · 温润纸感 */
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

      /* 状态语义色：【待办】 / 【已完成】 */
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

      /* 6 套莫兰迪便签色板（亮色） */
      --note-yellow-bg: #FFF6CC;   --note-yellow-bar: #F5E6A6;   --note-yellow-dot: #EAB308;   --note-yellow-text: #3A3214;   --note-yellow-sub: #7A6B33;   --note-yellow-border: rgba(180, 145, 25, 0.18);
      --note-mint-bg: #E2F4EA;     --note-mint-bar: #CBEAD9;     --note-mint-dot: #22A06B;     --note-mint-text: #183628;     --note-mint-sub: #47745E;     --note-mint-border: rgba(34, 160, 107, 0.16);
      --note-blue-bg: #E3F0FC;     --note-blue-bar: #CEE2F7;     --note-blue-dot: #3B82F6;     --note-blue-text: #192F47;     --note-blue-sub: #4A6A8C;     --note-blue-border: rgba(59, 130, 246, 0.16);
      --note-coral-bg: #FCE6E8;    --note-coral-bar: #F7CFD3;    --note-coral-dot: #E55B6A;    --note-coral-text: #451F24;    --note-coral-sub: #844C53;    --note-coral-border: rgba(229, 91, 106, 0.17);
      --note-lavender-bg: #EFE8FC; --note-lavender-bar: #E1D5F7; --note-lavender-dot: #8B5CF6; --note-lavender-text: #2D2146; --note-lavender-sub: #65528B; --note-lavender-border: rgba(139, 92, 246, 0.16);
      --note-frost-bg: #FFFFFF;    --note-frost-bar: #F4F4F6;    --note-frost-dot: #94A3B8;    --note-frost-text: #1F1F23;    --note-frost-sub: #64646E;    --note-frost-border: rgba(24, 24, 27, 0.09);
    }

    /* 暗夜模式 */
    [data-theme="dark"] {
      --bg-canvas: #121316;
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
      --note-frost-bg: #23252A;    --note-frost-bar: #2A2C33;    --note-frost-dot: #94A3B8;    --note-frost-text: #ECECF0;    --note-frost-sub: #8E909C;    --note-frost-border: rgba(255, 255, 255, 0.09);
    }

    [data-color="yellow"]   { --n-bg: var(--note-yellow-bg);   --n-bar: var(--note-yellow-bar);   --n-dot: var(--note-yellow-dot);   --n-text: var(--note-yellow-text);   --n-sub: var(--note-yellow-sub);   --n-border: var(--note-yellow-border); }
    [data-color="mint"]     { --n-bg: var(--note-mint-bg);     --n-bar: var(--note-mint-bar);     --n-dot: var(--note-mint-dot);     --n-text: var(--note-mint-text);     --n-sub: var(--note-mint-sub);     --n-border: var(--note-mint-border); }
    [data-color="blue"]     { --n-bg: var(--note-blue-bg);     --n-bar: var(--note-blue-bar);     --n-dot: var(--note-blue-dot);     --n-text: var(--note-blue-text);     --n-sub: var(--note-blue-sub);     --n-border: var(--note-blue-border); }
    [data-color="coral"]    { --n-bg: var(--note-coral-bg);    --n-bar: var(--note-coral-bar);    --n-dot: var(--note-coral-dot);    --n-text: var(--note-coral-text);    --n-sub: var(--note-coral-sub);    --n-border: var(--note-coral-border); }
    [data-color="lavender"] { --n-bg: var(--note-lavender-bg); --n-bar: var(--note-lavender-bar); --n-dot: var(--note-lavender-dot); --n-text: var(--note-lavender-text); --n-sub: var(--note-lavender-sub); --n-border: var(--note-lavender-border); }
    [data-color="frost"]    { --n-bg: var(--note-frost-bg);    --n-bar: var(--note-frost-bar);    --n-dot: var(--note-frost-dot);    --n-text: var(--note-frost-text);    --n-sub: var(--note-frost-sub);    --n-border: var(--note-frost-border); }

    /* ============================================
       2. Base Styles
    ============================================ */
    * { box-sizing: border-box; margin: 0; padding: 0; }

    html, body {
      height: 100%;
      font-family: var(--font-sans);
      color: var(--text-primary);
      background-color: var(--bg-canvas);
      background-image: radial-gradient(var(--dot-color) 1.25px, transparent 1.25px);
      background-size: 22px 22px;
      -webkit-font-smoothing: antialiased;
      transition: background-color 0.26s var(--ease-spring), color 0.26s var(--ease-spring);
      overflow-x: hidden;
    }

    button, input, textarea { font-family: inherit; border: none; background: none; color: inherit; outline: none; }
    button { cursor: pointer; }
    textarea { resize: none; }

    .svg-icon {
      width: 15px; height: 15px;
      stroke: currentColor; fill: none;
      stroke-width: 1.85; stroke-linecap: round; stroke-linejoin: round;
      flex-shrink: 0;
    }

    mark { background: var(--mark-bg); color: inherit; padding: 0 2px; border-radius: 3px; }

    .kbd {
      display: inline-flex; align-items: center;
      padding: 1px 5px; border-radius: 5px;
      background: var(--surface-solid); border: 1px solid var(--border);
      font-family: var(--font-mono); font-size: 10px; color: var(--text-muted); line-height: 1.4;
    }

    /* 统一的状态前置标签：【待办】 / 【已完成】 */
    .status-tag {
      display: inline-flex; align-items: center; justify-content: center;
      padding: 1.5px 4px; border-radius: 6px;
      font-size: 10.5px; font-weight: 660; letter-spacing: -0.01em;
      white-space: nowrap; flex-shrink: 0; border: 1px solid transparent; line-height: 1.35;
    }
    .status-tag.todo {
      background: var(--status-todo-bg); color: var(--status-todo-text); border-color: var(--status-todo-border);
    }
    .status-tag.completed {
      background: var(--status-done-bg); color: var(--status-done-text); border-color: var(--status-done-border);
    }

    /* ============================================
       3. Top Floating Control Bar（含全局搜索框）
    ============================================ */
    .topbar {
      position: fixed;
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
      box-shadow: var(--shadow-float);
    }

    .topbar-left, .topbar-right { display: flex; align-items: center; gap: 8px; flex-shrink: 0; }

    .brand { display: flex; align-items: center; gap: 8px; font-weight: 680; font-size: 14px; letter-spacing: -0.01em; white-space: nowrap; padding-right: 4px; }
    .brand-mark {
      width: 26px; height: 26px; border-radius: 8px;
      background: linear-gradient(135deg, #FDE047 0%, #F59E0B 100%);
      display: grid; place-items: center; color: #422006;
      box-shadow: 0 2px 6px rgba(245, 158, 11, 0.32), inset 0 1px 0 rgba(255, 255, 255, 0.65);
    }

    .divider-v { width: 1px; height: 20px; background: var(--border); flex-shrink: 0; }

    .nav-tabs { display: flex; align-items: center; gap: 2px; padding: 3px; border-radius: var(--radius-pill); background: var(--surface-muted); }
    .nav-tab { padding: 5px 12px; border-radius: var(--radius-pill); font-size: 12.5px; font-weight: 550; color: var(--text-secondary); transition: all 0.2s var(--ease-spring); white-space: nowrap; }
    .nav-tab:hover { color: var(--text-primary); }
    .nav-tab.active { background: var(--surface-solid); color: var(--text-primary); box-shadow: 0 1px 4px rgba(0, 0, 0, 0.08); }

    /* 外部全局搜索框 */
    .global-search-wrap { position: relative; flex: 1; max-width: 400px; min-width: 190px; }
    .global-search-box {
      height: 38px; padding: 0 10px 0 12px; border-radius: 12px;
      background: var(--surface-muted); border: 1px solid var(--border);
      display: flex; align-items: center; gap: 8px; color: var(--text-muted);
      transition: all 0.2s var(--ease-spring);
    }
    .global-search-box:focus-within {
      background: var(--surface-solid); border-color: var(--border-strong);
      box-shadow: 0 0 0 3.5px color-mix(in srgb, var(--accent) 8%, transparent);
    }
    .global-search-box input { flex: 1; font-size: 12.8px; color: var(--text-primary); min-width: 0; }
    .global-search-box input::placeholder { color: var(--text-muted); }

    .clear-btn {
      width: 20px; height: 20px; border-radius: 50%; display: none; place-items: center;
      color: var(--text-muted); background: var(--surface-muted); transition: all 0.15s;
    }
    .clear-btn.show { display: grid; }
    .clear-btn:hover { color: var(--text-primary); background: var(--border-strong); }

    /* 全局搜索结果下拉面板 */
    .global-search-dropdown {
      position: absolute; top: calc(100% + 10px); left: 50%;
      transform: translateX(-50%) translateY(-6px);
      width: min(500px, calc(100vw - 32px)); max-height: 450px;
      display: flex; flex-direction: column;
      border-radius: 18px; background: var(--surface-solid);
      border: 1px solid var(--border-strong); box-shadow: var(--shadow-dropdown);
      overflow: hidden; opacity: 0; pointer-events: none;
      transition: opacity 0.2s var(--ease-spring), transform 0.2s var(--ease-spring);
      z-index: 1100;
    }
    .global-search-dropdown.open { opacity: 1; pointer-events: auto; transform: translateX(-50%) translateY(0); }

    .gs-header {
      padding: 10px 14px; border-bottom: 1px solid var(--border);
      display: flex; align-items: center; justify-content: space-between;
      font-size: 11.5px; color: var(--text-secondary);
      background: color-mix(in srgb, var(--surface-muted) 65%, var(--surface-solid));
    }
    .gs-header strong { color: var(--text-primary); font-weight: 650; }

    .gs-list { overflow-y: auto; padding: 8px; display: flex; flex-direction: column; gap: 4px; max-height: 365px; }
    .gs-list::-webkit-scrollbar { width: 5px; }
    .gs-list::-webkit-scrollbar-thumb { background: var(--border-strong); border-radius: 99px; }

    .gs-item {
      display: flex; align-items: center; gap: 9px;
      padding: 9px 10px; border-radius: 12px;
      transition: background 0.14s ease; cursor: pointer;
    }
    .gs-item:hover { background: var(--surface-muted); }

    .gs-item-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
    .gs-item-title-row { display: flex; align-items: center; gap: 6px; }
    .gs-color-dot { width: 8px; height: 8px; border-radius: 50%; flex-shrink: 0; }
    .gs-item-title { font-size: 13px; font-weight: 620; color: var(--text-primary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .gs-item-excerpt { font-size: 11.8px; color: var(--text-secondary); line-height: 1.4; display: -webkit-box; -webkit-line-clamp: 1; -webkit-box-orient: vertical; overflow: hidden; }

    .gs-item-actions {
      display: flex; align-items: center; gap: 6px; flex-shrink: 0;
    }

    .gs-flip-btn {
      padding: 4px 8px; border-radius: 8px;
      font-size: 10.5px; font-weight: 600;
      border: 1px solid var(--border);
      background: var(--surface-solid);
      color: var(--text-secondary);
      white-space: nowrap;
      transition: all 0.15s;
    }
    .gs-flip-btn:hover { border-color: var(--status-done-solid); color: var(--status-done-text); background: var(--status-done-bg); }
    .gs-flip-btn.to-todo:hover { border-color: #D97706; color: var(--status-todo-text); background: var(--status-todo-bg); }

    .gs-empty { padding: 36px 16px; text-align: center; color: var(--text-muted); font-size: 12.5px; }

    .sidebar-toggle-btn {
      display: inline-flex; align-items: center; gap: 6px; height: 34px; padding: 0 11px;
      border-radius: var(--radius-pill); background: var(--surface-muted); border: 1px solid var(--border);
      font-size: 12.5px; font-weight: 560; color: var(--text-primary); white-space: nowrap;
      transition: all 0.18s var(--ease-spring);
    }
    .sidebar-toggle-btn:hover { background: var(--surface-solid); border-color: var(--border-strong); }
    .sidebar-toggle-btn.active { background: var(--status-done-bg); color: var(--status-done-text); border-color: var(--status-done-border); }

    .count-pill {
      display: inline-flex; align-items: center; justify-content: center; min-width: 18px; height: 18px; padding: 0 5px;
      border-radius: 99px; background: var(--surface-solid); color: var(--text-primary);
      font-family: var(--font-mono); font-size: 10.5px; font-weight: 650; box-shadow: 0 1px 2px rgba(0,0,0,0.08);
    }
    .sidebar-toggle-btn.active .count-pill { background: var(--status-done-solid); color: #fff; }

    .icon-btn { width: 34px; height: 34px; border-radius: var(--radius-pill); display: grid; place-items: center; color: var(--text-secondary); transition: all 0.18s var(--ease-spring); }
    .icon-btn:hover { background: var(--surface-muted); color: var(--text-primary); }

    .btn-primary {
      display: inline-flex; align-items: center; gap: 5px; padding: 0 13px; height: 34px;
      border-radius: var(--radius-pill); background: var(--accent); color: var(--accent-text);
      font-size: 12.5px; font-weight: 560; white-space: nowrap; transition: transform 0.16s var(--ease-spring), opacity 0.16s;
    }
    .btn-primary:hover { opacity: 0.9; transform: translateY(-1px); }
    .btn-primary:active { transform: scale(0.97); }

    /* ============================================
       4. View Container
    ============================================ */
    .view { display: none; min-height: 100vh; width: 100%; }
    .view.active { display: block; animation: fadeIn 0.24s var(--ease-spring); }
    @keyframes fadeIn { from { opacity: 0; transform: translateY(5px); } to { opacity: 1; transform: translateY(0); } }

    /* ============================================
       5. View A: 自由便签板
    ============================================ */
    .board-stage {
      position: relative; width: 100%; min-height: 100vh;
      padding-top: 86px; padding-right: 0;
      transition: padding-right 0.3s var(--ease-spring);
      overflow-x: hidden;
    }
    body.sidebar-open .board-stage { padding-right: calc(var(--sidebar-w) + 28px); }

    .board-empty-hint {
      position: absolute; top: 48%; left: 36%; transform: translate(-50%, -50%);
      text-align: center; color: var(--text-muted); font-size: 13.5px; line-height: 1.7;
      display: flex; flex-direction: column; align-items: center; gap: 10px; pointer-events: none;
    }

    .board-hint {
      position: fixed; bottom: 18px; left: 20px; z-index: 400;
      display: flex; align-items: center; gap: 9px; padding: 7px 14px;
      border-radius: var(--radius-pill); background: var(--surface); backdrop-filter: blur(14px);
      border: 1px solid var(--border); font-size: 11.8px; color: var(--text-secondary);
      white-space: nowrap; box-shadow: var(--shadow-note);
    }

    /* 便签卡片 */
    .sticky-note {
      position: absolute; width: 280px; border-radius: var(--radius-lg);
      background-color: var(--n-bg);
      background-image: radial-gradient(rgba(0,0,0,0.018) 1px, transparent 0), linear-gradient(180deg, rgba(255,255,255,0.22) 0%, rgba(255,255,255,0) 42%);
      background-size: 10px 10px, 100% 100%;
      border: 1px solid var(--n-border); color: var(--n-text);
      box-shadow: var(--shadow-note); overflow: hidden;
      display: flex; flex-direction: column;
      transition: box-shadow 0.22s var(--ease-spring), transform 0.24s var(--ease-spring), opacity 0.22s ease, background-color 0.22s ease;
    }
    [data-theme="dark"] .sticky-note { background-image: linear-gradient(180deg, rgba(255,255,255,0.04) 0%, rgba(255,255,255,0) 38%); }
    .sticky-note:hover { box-shadow: var(--shadow-note-hover); transform: translateY(-2px) rotate(0deg) !important; }
    .sticky-note.dragging { box-shadow: var(--shadow-note-drag); transform: scale(1.025) rotate(0.4deg) !important; transition: box-shadow 0.14s ease; cursor: grabbing; user-select: none; }
    .sticky-note.leaving-to-done { opacity: 0; transform: translateX(120px) scale(0.86) rotate(2.5deg) !important; pointer-events: none; }
    .sticky-note.just-restored { animation: popIn 0.3s var(--ease-bounce); }
    .sticky-note.flash-focus { animation: focusPulse 1.1s var(--ease-spring); }

    @keyframes popIn { from { opacity: 0; transform: scale(0.88) translateX(22px); } to { opacity: 1; transform: scale(1) translateX(0); } }
    @keyframes focusPulse { 0%, 100% { box-shadow: var(--shadow-note-hover); } 30%, 60% { box-shadow: 0 0 0 4px var(--n-dot), var(--shadow-note-drag); } }

    .sticky-note.pinned::before {
      content: ""; position: absolute; top: 0; left: 50%; transform: translateX(-50%);
      width: 44px; height: 3.5px; border-radius: 0 0 4px 4px; background: var(--n-dot); z-index: 2;
    }

    .note-header {
      height: 36px; padding: 0 8px 0 12px;
      display: flex; align-items: center; justify-content: space-between;
      background: color-mix(in srgb, var(--n-bar) 56%, transparent);
      border-bottom: 1px solid color-mix(in srgb, var(--n-border) 70%, transparent);
      cursor: grab; user-select: none;
    }
    .note-header:active { cursor: grabbing; }

    .note-swatches { display: flex; align-items: center; gap: 5px; opacity: 0.44; transition: opacity 0.2s; }
    .sticky-note:hover .note-swatches { opacity: 1; }
    .swatch-dot { width: 11px; height: 11px; border-radius: 50%; border: 1.5px solid rgba(0, 0, 0, 0.12); transition: transform 0.15s var(--ease-spring), box-shadow 0.15s; flex-shrink: 0; }
    .swatch-dot:hover { transform: scale(1.22); }
    .swatch-dot.active { box-shadow: 0 0 0 2px var(--n-bg), 0 0 0 3.5px var(--n-dot); }

    .note-actions { display: flex; align-items: center; gap: 1px; }
    .note-btn { width: 24px; height: 24px; border-radius: 6px; display: grid; place-items: center; color: var(--n-sub); opacity: 0.5; transition: all 0.15s ease; }
    .sticky-note:hover .note-btn, .note-btn.is-pinned { opacity: 1; }
    .note-btn:hover { background: rgba(0, 0, 0, 0.06); color: var(--n-text); }
    [data-theme="dark"] .note-btn:hover { background: rgba(255, 255, 255, 0.09); }
    .note-btn.is-pinned { color: var(--n-dot); }

    /* 正文点击弹出居中独立弹窗 */
    .note-click-area {
      cursor: pointer;
      position: relative;
      transition: background-color 0.16s ease;
    }
    .note-click-area:hover { background: color-mix(in srgb, var(--n-bar) 18%, transparent); }

    .note-body { padding: 13px 15px 10px; display: flex; flex-direction: column; gap: 8px; }
    .note-title { font-size: 14.5px; font-weight: 660; line-height: 1.4; letter-spacing: -0.01em; }
    .note-content { font-size: 12.8px; line-height: 1.64; opacity: 0.9; white-space: pre-wrap; display: -webkit-box; -webkit-line-clamp: 5; -webkit-box-orient: vertical; overflow: hidden; }

    .checklist { display: flex; flex-direction: column; gap: 6px; margin-top: 2px; }
    .check-item { display: flex; align-items: flex-start; gap: 8px; font-size: 12.5px; line-height: 1.45; cursor: pointer; padding: 1px 0; }
    .check-box { width: 15px; height: 15px; margin-top: 2px; border-radius: 5px; border: 1.6px solid color-mix(in srgb, var(--n-sub) 65%, transparent); display: grid; place-items: center; flex-shrink: 0; transition: all 0.16s var(--ease-spring); }
    .check-box svg { width: 10px; height: 10px; stroke: #fff; stroke-width: 2.6; opacity: 0; transform: scale(0.5); transition: all 0.16s var(--ease-spring); }
    .check-item.done .check-box { background: var(--n-dot); border-color: var(--n-dot); }
    .check-item.done .check-box svg { opacity: 1; transform: scale(1); }
    .check-item.done .check-label { text-decoration: line-through; color: var(--n-sub); opacity: 0.76; }

    .code-snippet {
      margin-top: 2px; padding: 8px 10px; border-radius: var(--radius-sm);
      background: rgba(0, 0, 0, 0.05); border: 1px solid color-mix(in srgb, var(--n-border) 80%, transparent);
      font-family: var(--font-mono); font-size: 11px; line-height: 1.55; overflow-x: auto;
      max-height: 98px; overflow-y: hidden;
    }
    [data-theme="dark"] .code-snippet { background: rgba(0, 0, 0, 0.28); }

    .quote-block { border-left: 2.5px solid var(--n-dot); padding: 2px 0 2px 10px; color: var(--n-sub); font-size: 12.4px; line-height: 1.6; }

    .note-meta-row { padding: 0 15px 10px; display: flex; align-items: center; justify-content: space-between; gap: 8px; }
    .note-tags { display: flex; flex-wrap: wrap; gap: 4px; }
    .tag-pill { padding: 2px 7px; border-radius: 6px; background: color-mix(in srgb, var(--n-dot) 12%, transparent); color: var(--n-sub); font-size: 10.5px; font-weight: 560; }
    .note-time { font-family: var(--font-mono); font-size: 10px; color: var(--n-sub); opacity: 0.82; white-space: nowrap; }

    .edit-pill-hint {
      position: absolute; right: 12px; top: 12px;
      padding: 2px 7px; border-radius: 99px;
      background: color-mix(in srgb, var(--n-bg) 88%, #fff);
      border: 1px solid var(--n-border);
      font-size: 10px; font-weight: 600; color: var(--n-sub);
      opacity: 0; transform: translateY(-2px);
      transition: all 0.16s ease; pointer-events: none;
    }
    .note-click-area:hover .edit-pill-hint { opacity: 1; transform: translateY(0); }

    /* ============================================
       ★ 核心组件：【待办 / 已完成】可点击/可拖拽滑动按钮 ★
    ============================================ */
    .note-status-bar {
      padding: 9px 12px 11px;
      border-top: 1px dashed color-mix(in srgb, var(--n-border) 95%, transparent);
      background: color-mix(in srgb, var(--n-bar) 26%, transparent);
    }

    .status-switch {
      position: relative; display: grid; grid-template-columns: 1fr 1fr; align-items: center;
      height: 32px; padding: 3px; border-radius: var(--radius-pill);
      background: color-mix(in srgb, var(--n-text) 8%, transparent);
      border: 1px solid color-mix(in srgb, var(--n-text) 6.5%, transparent);
      user-select: none; touch-action: none; cursor: pointer;
    }
    [data-theme="dark"] .status-switch { background: rgba(0, 0, 0, 0.3); border-color: rgba(255, 255, 255, 0.09); }

    .status-thumb {
      position: absolute; top: 3px; left: 3px;
      width: calc(50% - 3px); height: calc(100% - 6px);
      border-radius: var(--radius-pill); background: #FFFFFF;
      box-shadow: 0 2px 6px rgba(0, 0, 0, 0.13), 0 0 0 0.5px rgba(0, 0, 0, 0.05);
      transform: translateX(0%);
      transition: transform 0.22s var(--ease-bounce), background-color 0.2s ease;
      pointer-events: none;
    }
    [data-theme="dark"] .status-thumb { background: rgba(255, 255, 255, 0.18); box-shadow: 0 2px 8px rgba(0, 0, 0, 0.38); }
    .status-switch.is-completed .status-thumb {
      transform: translateX(100%); background: var(--status-done-solid);
      box-shadow: 0 2px 8px rgba(22, 163, 74, 0.36);
    }

    .status-opt {
      position: relative; z-index: 2; height: 100%;
      display: inline-flex; align-items: center; justify-content: center; gap: 4px;
      font-size: 11.6px; font-weight: 620; color: var(--n-sub);
      border-radius: var(--radius-pill); transition: color 0.18s ease; pointer-events: none;
    }
    .status-switch:not(.is-completed) .status-opt.opt-todo { color: #1F1F23; }
    [data-theme="dark"] .status-switch:not(.is-completed) .status-opt.opt-todo { color: #FFFFFF; }
    .status-switch.is-completed .status-opt.opt-done { color: #FFFFFF; }
    .status-opt .mini-dot { width: 6px; height: 6px; border-radius: 50%; background: currentColor; opacity: 0.72; }

    .status-switch.compact { height: 25px; padding: 2px; width: 118px; flex-shrink: 0; }
    .status-switch.compact .status-thumb { top: 2px; left: 2px; width: calc(50% - 2px); height: calc(100% - 4px); }
    .status-switch.compact .status-opt { font-size: 10.3px; gap: 2.5px; }

    /* ============================================
       ★ 已完成侧栏 ★
    ============================================ */
    .completed-sidebar {
      position: fixed; top: 84px; right: 16px; bottom: 16px;
      width: var(--sidebar-w); max-width: calc(100vw - 32px); z-index: 820;
      display: flex; flex-direction: column; border-radius: var(--radius-xl);
      background: var(--surface); backdrop-filter: blur(22px) saturate(165%);
      -webkit-backdrop-filter: blur(22px) saturate(165%);
      border: 1px solid var(--border); box-shadow: var(--shadow-float);
      overflow: hidden; transform: translateX(calc(100% + 28px)); opacity: 0; pointer-events: none;
      transition: transform 0.3s var(--ease-spring), opacity 0.24s ease;
    }
    body.sidebar-open .completed-sidebar { transform: translateX(0); opacity: 1; pointer-events: auto; }

    .sidebar-head { padding: 15px 14px 11px 16px; display: flex; align-items: center; justify-content: space-between; border-bottom: 1px solid var(--border); }
    .sidebar-title-wrap { display: flex; align-items: center; gap: 7px; font-size: 14px; font-weight: 680; }
    .sidebar-head-actions { display: flex; align-items: center; gap: 4px; }
    .sort-btn { display: inline-flex; align-items: center; gap: 4px; height: 28px; padding: 0 9px; border-radius: 8px; background: var(--surface-muted); border: 1px solid var(--border); font-size: 11px; font-weight: 560; color: var(--text-secondary); white-space: nowrap; }
    .sort-btn:hover { color: var(--text-primary); border-color: var(--border-strong); }

    .sidebar-search-wrap { padding: 11px 14px 9px; border-bottom: 1px solid var(--border); display: flex; flex-direction: column; gap: 6px; }
    .sidebar-search-box { height: 36px; padding: 0 9px 0 11px; border-radius: 10px; background: var(--surface-solid); border: 1px solid var(--border); display: flex; align-items: center; gap: 7px; color: var(--text-muted); transition: all 0.18s; }
    .sidebar-search-box:focus-within { border-color: var(--status-done-solid); box-shadow: 0 0 0 3px color-mix(in srgb, var(--status-done-solid) 15%, transparent); }
    .sidebar-search-box input { flex: 1; font-size: 12.2px; color: var(--text-primary); min-width: 0; }
    .sidebar-search-meta { display: flex; align-items: center; justify-content: space-between; font-size: 10.8px; color: var(--text-muted); padding: 0 2px; }
    .scope-chip { font-weight: 580; color: var(--status-done-text); }

    .sidebar-list { flex: 1; overflow-y: auto; padding: 10px 13px 16px; display: flex; flex-direction: column; gap: 10px; }
    .sidebar-list::-webkit-scrollbar { width: 5px; }
    .sidebar-list::-webkit-scrollbar-thumb { background: var(--border-strong); border-radius: 99px; }

    .date-group-label { display: flex; align-items: center; gap: 8px; font-size: 11px; font-weight: 650; color: var(--text-muted); padding: 4px 2px 0; }
    .date-group-label::after { content: ""; flex: 1; height: 1px; background: var(--border); }

    .completed-card {
      border-radius: 14px; background: color-mix(in srgb, var(--n-bg) 78%, var(--surface-solid));
      border: 1px solid var(--n-border); color: var(--n-text); overflow: hidden;
      transition: transform 0.2s var(--ease-spring), box-shadow 0.2s ease, opacity 0.2s ease;
    }
    .completed-card:hover { box-shadow: var(--shadow-note); transform: translateY(-1px); }
    .completed-card.leaving-to-todo { opacity: 0; transform: translateX(-80px) scale(0.92); pointer-events: none; }
    .completed-card.flash-focus { animation: focusPulseSidebar 1.1s var(--ease-spring); }
    @keyframes focusPulseSidebar { 0%, 100% { box-shadow: none; } 30%, 60% { box-shadow: 0 0 0 3.5px var(--status-done-solid), var(--shadow-note-hover); } }

    .cc-body { padding: 11px 13px 9px; display: flex; flex-direction: column; gap: 5px; cursor: pointer; }
    .cc-top { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; }
    .cc-title { font-size: 13px; font-weight: 640; line-height: 1.38; color: var(--n-text); }
    .cc-excerpt { font-size: 11.8px; line-height: 1.5; color: var(--n-sub); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
    .cc-time-row { display: flex; align-items: center; justify-content: space-between; gap: 6px; margin-top: 2px; font-family: var(--font-mono); font-size: 10.2px; color: var(--n-sub); }
    .cc-footer { padding: 7px 11px 9px; border-top: 1px dashed color-mix(in srgb, var(--n-border) 88%, transparent); display: flex; align-items: center; justify-content: space-between; gap: 8px; background: color-mix(in srgb, var(--n-bar) 22%, transparent); }
    .cc-del-btn { width: 24px; height: 24px; border-radius: 6px; display: grid; place-items: center; color: var(--n-sub); opacity: 0.45; transition: all 0.15s; flex-shrink: 0; }
    .completed-card:hover .cc-del-btn { opacity: 1; }
    .cc-del-btn:hover { background: rgba(239, 68, 68, 0.12); color: #DC2626; }
    .sidebar-empty { padding: 46px 18px; text-align: center; color: var(--text-muted); font-size: 12.5px; line-height: 1.65; }

    /* ============================================
       ★ 画面居中独立编辑弹窗（Note Editor Modal）★
    ============================================ */
    .modal-backdrop {
      position: fixed; inset: 0; z-index: 1500;
      display: grid; place-items: center;
      padding: 20px;
      background: var(--scrim);
      backdrop-filter: blur(8px);
      -webkit-backdrop-filter: blur(8px);
      opacity: 0; pointer-events: none;
      transition: opacity 0.22s var(--ease-spring);
    }
    .modal-backdrop.open { opacity: 1; pointer-events: auto; }

    .editor-modal {
      width: min(630px, 100%);
      max-height: min(84vh, 720px);
      display: flex; flex-direction: column;
      border-radius: var(--radius-2xl);
      background: var(--n-bg);
      color: var(--n-text);
      border: 1px solid var(--n-border);
      box-shadow: var(--shadow-modal);
      overflow: hidden;
      transform: scale(0.92) translateY(16px);
      transition: transform 0.26s var(--ease-bounce), background-color 0.24s ease, border-color 0.24s ease;
    }
    .modal-backdrop.open .editor-modal { transform: scale(1) translateY(0); }

    .modal-head {
      padding: 13px 16px;
      display: flex; align-items: center; justify-content: space-between; gap: 12px;
      background: color-mix(in srgb, var(--n-bar) 60%, transparent);
      border-bottom: 1px solid color-mix(in srgb, var(--n-border) 80%, transparent);
    }
    .modal-head-left { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
    .modal-head-right { display: flex; align-items: center; gap: 4px; }

    .modal-swatches { display: flex; align-items: center; gap: 6px; }
    .modal-swatches .swatch-dot { width: 15px; height: 15px; }

    .modal-ctrl-strip {
      padding: 10px 20px;
      display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 10px;
      border-bottom: 1px dashed color-mix(in srgb, var(--n-border) 95%, transparent);
      background: color-mix(in srgb, var(--n-bar) 22%, transparent);
    }

    .type-tabs {
      display: flex; align-items: center; gap: 2px;
      padding: 3px; border-radius: 10px;
      background: color-mix(in srgb, var(--n-text) 7%, transparent);
    }
    [data-theme="dark"] .type-tabs { background: rgba(0, 0, 0, 0.26); }
    .type-tab {
      padding: 4px 10px; border-radius: 7px; font-size: 11.5px; font-weight: 600;
      color: var(--n-sub); transition: all 0.16s ease;
    }
    .type-tab.active {
      background: var(--surface-solid); color: var(--text-primary);
      box-shadow: 0 1px 4px rgba(0, 0, 0, 0.1);
    }

    .modal-body {
      flex: 1; overflow-y: auto;
      padding: 18px 22px 16px;
      display: flex; flex-direction: column; gap: 14px;
    }
    .modal-body::-webkit-scrollbar { width: 6px; }
    .modal-body::-webkit-scrollbar-thumb { background: color-mix(in srgb, var(--n-sub) 30%, transparent); border-radius: 99px; }

    .modal-title-input {
      width: 100%; font-size: 20px; font-weight: 700; line-height: 1.35;
      letter-spacing: -0.02em; color: var(--n-text);
    }
    .modal-title-input::placeholder { color: var(--n-sub); opacity: 0.55; }

    .modal-textarea {
      width: 100%; min-height: 180px; font-size: 14px; line-height: 1.75;
      color: var(--n-text); padding: 2px 0;
    }
    .modal-textarea::placeholder { color: var(--n-sub); opacity: 0.55; }

    .modal-code-textarea {
      width: 100%; min-height: 165px; padding: 13px 15px; border-radius: 12px;
      background: rgba(0, 0, 0, 0.055); border: 1px solid var(--n-border);
      font-family: var(--font-mono); font-size: 12.5px; line-height: 1.65; color: var(--n-text);
    }
    [data-theme="dark"] .modal-code-textarea { background: rgba(0, 0, 0, 0.34); }

    .modal-quote-wrap {
      border-left: 3.5px solid var(--n-dot); padding-left: 14px;
    }

    /* 弹窗内待办清单编辑器 */
    .modal-checklist { display: flex; flex-direction: column; gap: 8px; }
    .mc-progress { font-size: 11.5px; font-weight: 600; color: var(--n-sub); font-family: var(--font-mono); margin-bottom: 2px; }
    .mc-item {
      display: flex; align-items: center; gap: 9px;
      padding: 7px 10px; border-radius: 10px;
      background: color-mix(in srgb, var(--surface-solid) 42%, transparent);
      border: 1px solid color-mix(in srgb, var(--n-border) 75%, transparent);
    }
    .mc-item input[type="text"] { flex: 1; font-size: 13.5px; color: var(--n-text); }
    .mc-item.done input[type="text"] { text-decoration: line-through; color: var(--n-sub); opacity: 0.78; }
    .mc-del { width: 22px; height: 22px; border-radius: 6px; display: grid; place-items: center; color: var(--n-sub); opacity: 0.55; }
    .mc-del:hover { opacity: 1; background: rgba(239, 68, 68, 0.14); color: #DC2626; }

    .mc-add-row { display: flex; align-items: center; gap: 8px; margin-top: 4px; }
    .mc-add-input {
      flex: 1; height: 36px; padding: 0 12px; border-radius: 10px;
      background: color-mix(in srgb, var(--surface-solid) 55%, transparent);
      border: 1px dashed var(--n-border); font-size: 13px; color: var(--n-text);
    }
    .mc-add-input:focus { border-style: solid; border-color: var(--n-dot); }

    /* 弹窗内标签编辑区 */
    .modal-tags-editor {
      display: flex; flex-wrap: wrap; align-items: center; gap: 6px;
      padding-top: 10px; border-top: 1px dashed color-mix(in srgb, var(--n-border) 80%, transparent);
    }
    .modal-tag-chip {
      display: inline-flex; align-items: center; gap: 4px;
      padding: 3px 8px; border-radius: 7px;
      background: color-mix(in srgb, var(--n-dot) 14%, transparent);
      color: var(--n-sub); font-size: 11.5px; font-weight: 600;
    }
    .modal-tag-chip button { display: grid; place-items: center; color: inherit; opacity: 0.65; }
    .modal-tag-chip button:hover { opacity: 1; }
    .modal-tag-input {
      height: 26px; width: 116px; padding: 0 8px; border-radius: 7px;
      background: color-mix(in srgb, var(--surface-solid) 50%, transparent);
      border: 1px dashed var(--n-border); font-size: 11.5px; color: var(--n-text);
    }

    .modal-foot {
      padding: 12px 20px;
      border-top: 1px solid color-mix(in srgb, var(--n-border) 85%, transparent);
      background: color-mix(in srgb, var(--n-bar) 36%, transparent);
      display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap;
    }
    .modal-foot-left { display: flex; align-items: center; gap: 12px; font-size: 11.5px; color: var(--n-sub); }
    .btn-danger-ghost {
      display: inline-flex; align-items: center; gap: 5px;
      padding: 6px 10px; border-radius: 9px; font-size: 12px; font-weight: 560;
      color: var(--n-sub); transition: all 0.15s;
    }
    .btn-danger-ghost:hover { background: rgba(239, 68, 68, 0.12); color: #DC2626; }

    /* ============================================
       6. View B: 浏览器插件弹窗形态
    ============================================ */
    .popup-showcase { min-height: 100vh; padding: 96px 24px 60px; display: flex; flex-direction: column; align-items: center; justify-content: center; }
    .browser-mock-wrap { display: flex; flex-direction: column; align-items: flex-end; max-width: 100%; }
    .browser-toolbar-mock { width: min(740px, 92vw); height: 44px; padding: 0 14px; border-radius: 14px; background: var(--surface); border: 1px solid var(--border); box-shadow: var(--shadow-note); display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px; gap: 12px; }
    .mock-dots { display: flex; gap: 6px; }
    .mock-dots span { width: 10px; height: 10px; border-radius: 50%; }
    .mock-dots span:nth-child(1) { background: #FB7185; opacity: 0.8; }
    .mock-dots span:nth-child(2) { background: #FBBF24; opacity: 0.8; }
    .mock-dots span:nth-child(3) { background: #34D399; opacity: 0.8; }
    .mock-urlbar { flex: 1; max-width: 360px; height: 26px; padding: 0 12px; border-radius: 8px; background: var(--surface-muted); font-family: var(--font-mono); font-size: 11px; color: var(--text-muted); display: flex; align-items: center; }
    .mock-ext-active { width: 28px; height: 28px; border-radius: 8px; background: color-mix(in srgb, #F59E0B 16%, transparent); border: 1px solid rgba(245, 158, 11, 0.35); display: grid; place-items: center; position: relative; }
    .mock-ext-active::after { content: ""; position: absolute; bottom: -15px; left: 50%; transform: translateX(-50%) rotate(45deg); width: 10px; height: 10px; background: var(--surface-solid); border-left: 1px solid var(--border); border-top: 1px solid var(--border); z-index: 5; }

    .ext-popup { width: 398px; max-width: 92vw; height: 590px; border-radius: var(--radius-xl); background: var(--surface-solid); border: 1px solid var(--border); box-shadow: 0 28px 70px -18px rgba(0, 0, 0, 0.22); display: flex; flex-direction: column; overflow: hidden; }
    .popup-head { padding: 15px 16px 12px; display: flex; align-items: center; justify-content: space-between; border-bottom: 1px solid var(--border); }
    .popup-title-row { display: flex; align-items: center; gap: 8px; font-weight: 660; font-size: 14.5px; }
    .popup-badge { font-size: 10.5px; font-weight: 560; padding: 2px 7px; border-radius: var(--radius-pill); background: var(--surface-muted); color: var(--text-secondary); font-family: var(--font-mono); }
    .popup-search-wrap { padding: 10px 15px 8px; }
    .popup-search { height: 36px; padding: 0 11px; border-radius: 10px; background: var(--surface-muted); border: 1px solid var(--border); display: flex; align-items: center; gap: 8px; color: var(--text-muted); }
    .popup-search input { flex: 1; font-size: 12.5px; color: var(--text-primary); }
    .popup-list { flex: 1; overflow-y: auto; padding: 4px 15px 12px; display: flex; flex-direction: column; gap: 9px; }
    .popup-list::-webkit-scrollbar { width: 5px; }
    .popup-list::-webkit-scrollbar-thumb { background: var(--border-strong); border-radius: 99px; }

    .mini-card { padding: 11px 12px 9px; border-radius: var(--radius-md); background: var(--n-bg); border: 1px solid var(--n-border); color: var(--n-text); display: flex; flex-direction: column; gap: 6px; cursor: pointer; transition: transform 0.16s var(--ease-spring), box-shadow 0.16s ease; }
    .mini-card:hover { transform: translateY(-1px); box-shadow: var(--shadow-note); }
    .mini-card-top { display: flex; align-items: center; gap: 6px; }
    .mini-card-title { font-size: 12.8px; font-weight: 640; flex: 1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .mini-card-excerpt { font-size: 11.8px; color: var(--n-sub); line-height: 1.45; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
    .mini-card-foot { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding-top: 5px; border-top: 1px dashed color-mix(in srgb, var(--n-border) 85%, transparent); }
    .mini-card-time { font-family: var(--font-mono); font-size: 10px; color: var(--n-sub); }

    .popup-composer { padding: 10px 14px 12px; border-top: 1px solid var(--border); background: color-mix(in srgb, var(--surface-solid) 92%, var(--surface-muted)); display: flex; flex-direction: column; gap: 8px; }
    .composer-row { display: flex; align-items: center; gap: 8px; }
    .composer-input { flex: 1; height: 35px; padding: 0 11px; border-radius: 10px; background: var(--surface-muted); font-size: 12.5px; color: var(--text-primary); }
    .composer-foot { display: flex; align-items: center; justify-content: space-between; font-size: 11px; color: var(--text-muted); }
    .composer-colors { display: flex; gap: 6px; align-items: center; }

    /* ============================================
       7. View C: 视觉规范
    ============================================ */
    .spec-container { max-width: 1040px; margin: 0 auto; padding: 98px 24px 80px; display: flex; flex-direction: column; gap: 28px; }
    .spec-hero { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: flex-end; gap: 14px; padding-bottom: 18px; border-bottom: 1px solid var(--border); }
    .spec-hero h1 { font-size: 25px; font-weight: 700; letter-spacing: -0.025em; }
    .spec-hero p { font-size: 13.5px; color: var(--text-secondary); margin-top: 6px; max-width: 620px; line-height: 1.6; }
    .spec-section { display: flex; flex-direction: column; gap: 13px; }
    .spec-section h2 { font-size: 15px; font-weight: 660; display: flex; align-items: center; gap: 8px; }
    .spec-section h2 span { font-family: var(--font-mono); font-size: 11px; color: var(--text-muted); font-weight: 500; }
    .palette-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(156px, 1fr)); gap: 12px; }
    .palette-card { border-radius: var(--radius-lg); overflow: hidden; background: var(--surface-solid); border: 1px solid var(--border); cursor: pointer; transition: transform 0.18s var(--ease-spring); }
    .palette-card:hover { transform: translateY(-2px); }
    .palette-swatch { height: 70px; background: var(--n-bg); border-bottom: 1px solid var(--n-border); padding: 10px 12px; display: flex; align-items: flex-end; justify-content: space-between; }
    .palette-accent { width: 15px; height: 15px; border-radius: 50%; background: var(--n-dot); }
    .palette-usage { font-size: 10.5px; font-weight: 600; color: var(--n-sub); }
    .palette-info { padding: 10px 12px; display: flex; flex-direction: column; gap: 2px; }
    .palette-name { font-size: 13px; font-weight: 650; }
    .palette-hex { font-family: var(--font-mono); font-size: 10.8px; color: var(--text-muted); }
    .token-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 14px; }
    .spec-panel { padding: 20px; border-radius: var(--radius-lg); background: var(--surface-solid); border: 1px solid var(--border); display: flex; flex-direction: column; gap: 13px; }
    .demo-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding-bottom: 10px; border-bottom: 1px dashed var(--border); }
    .demo-row:last-child { border-bottom: none; padding-bottom: 0; }
    .token-meta { font-family: var(--font-mono); font-size: 11px; color: var(--text-muted); }

    /* Toast */
    .toast {
      position: fixed; bottom: 24px; left: 50%; transform: translateX(-50%) translateY(16px);
      display: flex; align-items: center; gap: 12px; padding: 9px 14px 9px 16px;
      border-radius: var(--radius-pill); background: var(--accent); color: var(--accent-text);
      font-size: 12.5px; font-weight: 560; opacity: 0; pointer-events: none;
      transition: all 0.24s var(--ease-spring); z-index: 1650; box-shadow: 0 12px 28px rgba(0, 0, 0, 0.26);
    }
    .toast.show { opacity: 1; pointer-events: auto; transform: translateX(-50%) translateY(0); }
    .toast-undo { padding: 3px 10px; border-radius: var(--radius-pill); background: rgba(255, 255, 255, 0.18); color: inherit; font-size: 11.5px; font-weight: 650; }
    [data-theme="dark"] .toast-undo { background: rgba(0, 0, 0, 0.14); }

    @media (max-width: 1080px) {
      .topbar { flex-wrap: wrap; padding: 8px 10px; }
      .global-search-wrap { order: 3; max-width: none; width: 100%; flex-basis: 100%; }
      .board-stage { padding-top: 132px; }
      .completed-sidebar { top: 126px; }
      .spec-container { padding-top: 140px; }
      .popup-showcase { padding-top: 142px; }
      body.sidebar-open .board-stage { padding-right: 0; }
    }
    @media (max-width: 760px) {
      .brand-name-text, .divider-v, .board-hint, .kbd-hint { display: none; }
      .board-stage { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 14px; padding: 132px 14px 80px; }
      .sticky-note { position: relative !important; left: auto !important; top: auto !important; width: 100% !important; transform: none !important; }
    }
  `;

    const EXTRA_CSS = `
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
.ctr-notes-root .board-hint { position: absolute; }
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
.ctr-notes-root.is-compact .brand-name-text, .ctr-notes-root.is-compact .divider-v, .ctr-notes-root.is-compact .board-hint, .ctr-notes-root.is-compact .kbd-hint { display: none; }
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

    // Session-side injection selector styles (rendered in the trimmer sidebar,
    // outside the full-page notes canvas).
    const INJECT_CSS = `
.ctr-inj, .ctr-inj * { box-sizing: border-box; }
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
.ctr-inj-search { width: 100%; min-width: 0; padding: 5px 7px; border: 1px solid var(--dsw-alias-border-subtle, #cbd5e1); border-radius: 7px; background: transparent; color: inherit; font: inherit; font-size: 11px; outline: none; }
.ctr-inj-list { display: flex; flex-direction: column; gap: 3px; max-height: 132px; overflow: auto; padding-right: 2px; }
.ctr-inj-add { text-align: left; justify-content: flex-start; }
.ctr-inj-mode { border-radius: 999px; padding: 2px 8px; font: inherit; font-size: 11px; cursor: pointer; border: 1px solid var(--dsw-alias-border-subtle, #cbd5e1); background: transparent; color: var(--dsw-alias-text-muted, #94a3b8); }
.ctr-inj-mode.is-ask { border-color: rgba(245, 158, 11, 0.45); background: rgba(245, 158, 11, 0.12); color: #b45309; font-weight: 600; }
.ctr-inj-mode.is-direct { border-color: rgba(239, 68, 68, 0.45); background: rgba(239, 68, 68, 0.12); color: #b91c1c; font-weight: 600; }
.ctr-inj-mode:disabled { opacity: 0.5; cursor: not-allowed; }
.ctr-inj-hr { height: 1px; background: var(--dsw-alias-border-subtle, rgba(0, 0, 0, 0.08)); margin: 1px 0; }
`;

    /** Prefix every rule in the reference stylesheet with the notes root so DSH chrome is untouched. */
    function scopeNotesCss(css, scope) {
      const text = String(css || '').replace(/\/\*[\s\S]*?\*\//g, '');
      let i = 0;
      function scopedSelector(selector) {
        return selector.split(',').map((part) => {
          const s = part.trim();
          if (!s) return s;
          if (s === ':root' || s === 'html' || s === 'body') return scope;
          if (s === '*') return `${scope}, ${scope} *`;
          if (s.startsWith(scope)) return s;
          if (s.startsWith('body.sidebar-open')) return `${scope}.is-sidebar-open${s.slice('body.sidebar-open'.length)}`;
          if (s.startsWith('[data-theme=')) return `${scope}${s}`;
          return `${scope} ${s}`;
        }).join(', ');
      }
      function parseRules(input) {
        let out = '';
        let p = 0;
        while (p < input.length) {
          while (p < input.length && /\s/.test(input[p])) p += 1;
          if (p >= input.length) break;
          if (input[p] === '@') {
            const start = p;
            while (p < input.length && input[p] !== '{' && input[p] !== ';') p += 1;
            if (input[p] === ';') { out += input.slice(start, p + 1) + '\n'; p += 1; continue; }
            if (input[p] !== '{') break;
            const prelude = input.slice(start, p).trim();
            p += 1;
            let depth = 1;
            const innerStart = p;
            while (p < input.length && depth > 0) {
              if (input[p] === '{') depth += 1;
              else if (input[p] === '}') depth -= 1;
              p += 1;
            }
            const inner = input.slice(innerStart, p - 1);
            if (prelude.startsWith('@keyframes') || prelude.startsWith('@-webkit-keyframes')) out += `${prelude} {${inner}}\n`;
            else if (prelude.startsWith('@media') || prelude.startsWith('@supports') || prelude.startsWith('@container')) out += `${prelude} {${parseRules(inner)}}\n`;
            else out += `${prelude} {${inner}}\n`;
            continue;
          }
          const start = p;
          while (p < input.length && input[p] !== '{') p += 1;
          if (p >= input.length) break;
          const selector = input.slice(start, p).trim();
          p += 1;
          let depth = 1;
          const bodyStart = p;
          while (p < input.length && depth > 0) {
            if (input[p] === '{') depth += 1;
            else if (input[p] === '}') depth -= 1;
            p += 1;
          }
          const body = input.slice(bodyStart, p - 1).trim();
          out += `${scopedSelector(selector)} { ${body} }\n`;
        }
        return out;
      }
      void i;
      return parseRules(text);
    }

    const NOTES_CSS = scopeNotesCss(`${REFERENCE_CSS}\n${EXTRA_CSS}`, '.ctr-notes-root');

    function sget(ctx, name) {
      try { return ctx && typeof ctx.get === 'function' ? ctx.get(name) : undefined; } catch { return undefined; }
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
    function statusLabel(status) { return status === 'completed' ? '已完成' : '待办'; }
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

    /* ------------------------------------------------------------- main page */
    function NotesPage({ ctx }) {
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
      const [tagInput, setTagInput] = useState('');
      const [newTaskText, setNewTaskText] = useState('');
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
      const titleInputRef = useRef(null);
      const addInputRef = useRef(null);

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
        const workspace = sget(ctx, 'uiWorkspace');
        if (!workspace || typeof workspace.pickDirectory !== 'function') {
          setFolderError('当前环境没有可用的文件夹选择器；请直接输入文件夹绝对路径。');
          return;
        }
        try {
          const picked = await workspace.pickDirectory();
          if (picked) { setFolderDraft(picked); setFolderError(''); }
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
            applyDraft(null); setTagInput(''); setNewTaskText(''); setSaveError(''); setDirtyFlag(false);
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
        setTagInput('');
        setNewTaskText('');
        setSaveError('');
        setDirtyFlag(false);
        applySearchOpen(false);
        setTimeout(() => { try { if (titleInputRef.current) titleInputRef.current.focus(); } catch { /* ignore */ } }, 140);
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
          applyDraft(null); setTagInput(''); setNewTaskText(''); setSaveError(''); setDirtyFlag(false);
        }
      }

      function changeKind(nextKind) {
        const current = draftRef.current;
        if (!current || current.kind === nextKind) return;
        let body = current.body || '';
        if (nextKind === 'checklist') {
          const sourceText = current.kind === 'code' ? (() => { const p = parseCodeBody(body); return [p.intro, p.code].filter(Boolean).join('\n'); })() : body;
          const lines = sourceText.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
          const items = lines.length ? lines.map((text) => ({ done: false, text })) : [{ done: false, text: '' }];
          body = serializeTasks(items);
        } else if (current.kind === 'checklist') {
          body = parseTasks(current.body).map((item) => item.text).join('\n');
        } else if (current.kind === 'code' && nextKind !== 'code') {
          const parsed = parseCodeBody(current.body);
          body = [parsed.intro, parsed.code].filter(Boolean).join('\n');
        }
        updateDraft({ kind: nextKind, body }, { immediate: true });
        setNewTaskText('');
      }

      function addTaskFromInput() {
        const text = newTaskText.trim();
        if (!text) return;
        const current = draftRef.current;
        if (!current) return;
        const items = parseTasks(current.body);
        items.push({ done: false, text });
        updateDraft({ body: serializeTasks(items) }, { immediate: true });
        setNewTaskText('');
      }
      function updateTaskText(index, text) {
        const current = draftRef.current;
        if (!current) return;
        const items = parseTasks(current.body);
        if (index < 0 || index >= items.length) return;
        items[index].text = text;
        updateDraft({ body: serializeTasks(items) });
      }
      function toggleModalTask(index) {
        const current = draftRef.current;
        if (!current) return;
        const items = parseTasks(current.body);
        if (index < 0 || index >= items.length) return;
        items[index].done = !items[index].done;
        updateDraft({ body: serializeTasks(items) }, { immediate: true });
      }
      function removeModalTask(index) {
        const current = draftRef.current;
        if (!current) return;
        const items = parseTasks(current.body);
        items.splice(index, 1);
        updateDraft({ body: serializeTasks(items) }, { immediate: true });
      }
      function addTagFromInput() {
        const raw = tagInput.trim();
        if (!raw) return;
        const value = raw.replace(/^#+/, '').trim();
        if (!value) return;
        const current = draftRef.current;
        if (!current) return;
        const tags = noteTags(current);
        if (!tags.includes(value)) updateDraft({ tags: [...tags, value] }, { immediate: true });
        setTagInput('');
      }
      function removeTag(index) {
        const current = draftRef.current;
        if (!current) return;
        const tags = noteTags(current);
        updateDraft({ tags: tags.filter((_, i) => i !== index) }, { immediate: true });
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

      /* ------------------------------------------------------------ derived UI */
      const displayNotes = notes.map((note) => (draft && draft.id === note.id ? { ...note, ...draft } : note));
      const todoNotes = displayNotes.filter((n) => !n.trashed && n.status === 'todo')
        .sort((a, b) => timeMs(b.created) - timeMs(a.created));
      const completedAll = displayNotes.filter((n) => !n.trashed && n.status === 'completed');
      const trashNotes = displayNotes.filter((n) => n.trashed === true)
        .sort((a, b) => timeMs(b.trashedAt || b.updated) - timeMs(a.trashedAt || a.updated));

      const trimmedSearch = searchQuery.trim();
      const sq = trimmedSearch.toLowerCase();
      const searchMatches = displayNotes.filter((n) => !n.trashed)
        .sort((a, b) => (a.status !== b.status ? (a.status === 'todo' ? -1 : 1) : timeMs(b.completed || b.created) - timeMs(a.completed || a.created)))
        .filter((n) => !sq || `${statusLabel(n.status)} ${n.title || ''} ${plainText(n)} ${noteTags(n).map((t) => '#' + t).join(' ')}`.toLowerCase().includes(sq));
      const searchTodoCount = searchMatches.filter((n) => n.status === 'todo').length;
      const searchDoneCount = searchMatches.length - searchTodoCount;

      const sidebarQ = sidebarQuery.trim().toLowerCase();
      const sortedCompleted = completedAll.slice().sort((a, b) => {
        const diff = timeMs(a.completed || a.created) - timeMs(b.completed || b.created);
        return sidebarSort === 'desc' ? -diff : diff;
      });
      const sidebarFiltered = sidebarQ
        ? sortedCompleted.filter((n) => `${n.title || ''} ${plainText(n)} ${noteTags(n).map((t) => '#' + t).join(' ')}`.toLowerCase().includes(sidebarQ))
        : sortedCompleted;
      const sidebarGroups = [];
      let lastGroup = '';
      for (const note of sidebarFiltered) {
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
      const draftTasks = draft && draft.kind === 'checklist' ? parseTasks(draft.body) : [];
      const draftDoneCount = draftTasks.filter((item) => item.done).length;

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
                    h('button', { type: 'button', className: 'btn-primary', style: { borderRadius: '10px' }, onClick: () => { setLoadError(''); setLoading(true); notesApi('list', {}).then((res) => { if (!aliveRef.current) return; hydrateFromResponse(res, true); setFolderDraft(res.folder || ''); setLoading(false); if (!res.folder) applyFolderOpen(true); }).catch((err) => { if (aliveRef.current) { setLoadError(errText(err)); setLoading(false); } }); } }, '重试'),
                  )
                : list.length === 0
                  ? renderEmptyHint(view === 'board' && folder && completedAll.length === 0 && !loading ? null : null)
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
              h('button', { type: 'button', className: 'sort-btn', id: 'sidebarSortBtn', title: '切换完成时间排序', onClick: toggleSidebarSort }, h('span', null, sidebarSort === 'desc' ? '最新优先 ↓' : '最早优先 ↑')),
              h('button', { type: 'button', className: 'icon-btn', style: { width: 28, height: 28 }, id: 'sidebarCloseBtn', title: '收起', 'aria-label': '收起已完成侧栏', onClick: closeSidebar }, h(Icon, { name: 'x', size: 14 })),
            ),
          ),
          h('div', { className: 'sidebar-search-wrap' },
            h('div', { className: 'sidebar-search-box' },
              h(Icon, { name: 'search', size: 13.5 }),
              h('input', {
                ref: sidebarInputRef, id: 'sidebarSearchInput', type: 'text', value: sidebarQuery, placeholder: '仅搜索已完成侧栏…', autoComplete: 'off', 'aria-label': '仅搜索已完成侧栏',
                onChange: (event) => setSidebarQuery(event && event.target ? event.target.value : ''),
              }),
              h('button', { type: 'button', id: 'sidebarSearchClear', className: 'clear-btn' + (sidebarQuery ? ' show' : ''), title: '清空', 'aria-label': '清空已完成侧栏搜索', onClick: clearSidebarSearch }, h(Icon, { name: 'x', size: 10.5, style: { strokeWidth: 2.5 } })),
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
          ),
        );
      }

      function renderEditorModal() {
        if (!draft) return null;
        const editingId = draft.id;
        return h('div', { className: 'modal-backdrop open', id: 'editorBackdrop', 'aria-hidden': 'false', onClick: (event) => { if (event && event.target === event.currentTarget) closeEditor(); } },
          h('div', { className: 'editor-modal', id: 'editorModal', role: 'dialog', 'aria-modal': 'true', 'aria-label': '编辑便签', 'data-color': draft.color || 'yellow' },
            h('div', { className: 'modal-head' },
              h('div', { className: 'modal-head-left' },
                statusTag(draft.status),
                h('div', { className: 'modal-swatches', id: 'modalSwatches' }, COLOR_META.map((c) =>
                  h('button', {
                    key: c.key, type: 'button', className: 'swatch-dot' + (draft.color === c.key ? ' active' : ''),
                    style: { background: `var(--note-${c.key}-dot)` }, title: c.name, 'aria-label': `颜色：${c.name}`, 'data-mcolor': c.key,
                    onClick: () => changeColor(editingId, c.key),
                  }))),
              ),
              h('div', { className: 'modal-head-right' },
                h('button', { type: 'button', className: 'icon-btn', id: 'modalPinBtn', title: draft.pinned ? '取消置顶' : '置顶', style: { width: 30, height: 30, color: draft.pinned ? 'var(--n-dot)' : undefined }, onClick: () => togglePin(editingId) }, h(Icon, { name: 'pin', size: 14.5 })),
                h('button', { type: 'button', className: 'icon-btn', id: 'modalCloseBtn', title: '关闭弹窗 (ESC)', 'aria-label': '关闭编辑弹窗', style: { width: 30, height: 30 }, onClick: closeEditor }, h(Icon, { name: 'x', size: 16 })),
              ),
            ),
            h('div', { className: 'modal-ctrl-strip' },
              h('div', { style: { display: 'flex', alignItems: 'center', gap: '10px' } },
                h(StatusSwitch, { status: draft.status, onChange: (target) => applyStatus(editingId, target), style: { width: '168px', height: '32px' } }),
                h('span', { style: { fontFamily: 'var(--font-mono)', fontSize: '10.8px', color: 'var(--n-sub)' } }, draft.status === 'completed'
                  ? `完成于 ${formatShortTime(draft.completed || new Date().toISOString())}`
                  : `创建于 ${formatShortTime(draft.created)}`),
              ),
              h('div', { className: 'type-tabs', id: 'modalTypeTabs', role: 'tablist', 'aria-label': '便签类型' }, TYPE_META.map((type) =>
                h('button', { key: type.key, type: 'button', role: 'tab', 'aria-selected': draft.kind === type.key ? 'true' : 'false', className: 'type-tab' + (draft.kind === type.key ? ' active' : ''), 'data-type': type.key, onClick: () => changeKind(type.key) }, type.label))),
            ),
            h('div', { className: 'modal-body' },
              h('input', {
                ref: titleInputRef, type: 'text', className: 'modal-title-input', id: 'modalTitleInput', placeholder: '输入便签标题…', value: draft.title || '', maxLength: 200, 'aria-label': '便签标题',
                onChange: (event) => updateDraft({ title: event && event.target ? event.target.value : '' }),
              }),
              draft.kind === 'checklist'
                ? h('div', { className: 'modal-checklist', id: 'modalChecklist' },
                    h('div', { className: 'mc-progress', id: 'mcProgress' }, `清单进度：${draftDoneCount} / ${draftTasks.length}`),
                    draftTasks.map((item, idx) => h('div', { key: idx, className: 'mc-item' + (item.done ? ' done' : ''), 'data-idx': idx },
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
                      return h('div', { style: { display: 'flex', flexDirection: 'column', gap: '10px' } },
                        h('textarea', {
                          className: 'modal-textarea', id: 'modalContentInput', placeholder: '补充代码说明…', value: parsed.intro, maxLength: 7900, 'aria-label': '便签代码说明', style: { minHeight: '66px' },
                          onChange: (event) => updateDraft({ body: composeCodeBody(event && event.target ? event.target.value : '', parsed.code) }),
                        }),
                        h('textarea', {
                          className: 'modal-code-textarea', id: 'modalCodeInput', spellCheck: false, placeholder: '// 在此粘贴或编辑代码片段…', value: parsed.code, maxLength: 8000, 'aria-label': '便签代码片段',
                          onChange: (event) => updateDraft({ body: composeCodeBody(parsed.intro, event && event.target ? event.target.value : '') }),
                        }),
                      );
                    })()
                  : draft.kind === 'quote'
                    ? h('div', { className: 'modal-quote-wrap' },
                        h('textarea', {
                          className: 'modal-textarea', id: 'modalQuoteInput', placeholder: '输入摘录或引用金句…', value: draft.body || '', maxLength: 8000, 'aria-label': '便签引用正文',
                          onChange: (event) => updateDraft({ body: event && event.target ? event.target.value : '' }),
                        }),
                      )
                    : h('textarea', {
                        className: 'modal-textarea', id: 'modalContentInput', placeholder: '在这里写下详细内容…', value: draft.body || '', maxLength: 8000, 'aria-label': '便签正文',
                        onChange: (event) => updateDraft({ body: event && event.target ? event.target.value : '' }),
                      }),
              h('div', { className: 'modal-tags-editor', id: 'modalTagsEditor' },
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
                h('button', { type: 'button', className: 'btn-danger-ghost', id: 'modalDeleteBtn', title: '移入垃圾桶，可在垃圾桶恢复', onClick: () => moveToTrash(editingId) }, h(Icon, { name: 'trash', size: 13.5 }), '删除'),
                h('span', { title: saveError || '改动实时保存', style: saveError ? { color: '#DC2626' } : undefined }, saveError ? `● 保存失败：${saveError}` : '● 改动实时保存'),
              ),
              h('button', { type: 'button', className: 'btn-primary', id: 'modalDoneBtn', style: { borderRadius: '10px' }, onClick: closeEditor }, '完成并关闭'),
            ),
          ),
        );
      }

      function renderFolderModal() {
        if (!folderOpen) return null;
        return h('div', { className: 'modal-backdrop open', id: 'folderBackdrop', 'aria-hidden': 'false', onClick: (event) => { if (event && event.target === event.currentTarget) closeFolderModal(); } },
          h('div', { className: 'editor-modal folder-modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': '设置便签文件夹', 'data-color': 'yellow' },
            h('div', { className: 'modal-head' },
              h('div', { className: 'folder-head-title' },
                h('span', { className: 'folder-head-mark' }, h(Icon, { name: 'folder', size: 15, style: { strokeWidth: 2 } })),
                '拾贴 Memoir · 便签文件夹',
              ),
              h('div', { className: 'modal-head-right' },
                folder ? h('button', { type: 'button', className: 'icon-btn', title: '关闭', 'aria-label': '关闭文件夹设置', style: { width: 30, height: 30 }, onClick: closeFolderModal }, h(Icon, { name: 'x', size: 16 })) : null,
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
                onChange: (event) => { setFolderDraft(event && event.target ? event.target.value : ''); if (folderError) setFolderError(''); },
                onKeyDown: (event) => { if (event && event.key === 'Enter') { event.preventDefault(); applyFolderPath(); } },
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
                h('button', { type: 'button', className: 'folder-btn-ghost', disabled: folderBusy, onClick: pickFolder }, h(Icon, { name: 'folder', size: 13 }), '选择文件夹…'),
                h('button', { type: 'button', className: 'folder-btn-primary', disabled: folderBusy || !folderDraft.trim(), onClick: applyFolderPath }, folderBusy ? '检查中…' : '使用这个文件夹'),
              ),
            ),
          ),
        );
      }

      function renderPurgeModal() {
        if (!confirmPurge) return null;
        return h('div', { className: 'modal-backdrop open', id: 'purgeBackdrop', 'aria-hidden': 'false', onClick: (event) => { if (event && event.target === event.currentTarget) closePurgeConfirm(); } },
          h('div', { className: 'editor-modal confirm-modal', role: 'alertdialog', 'aria-modal': 'true', 'aria-label': '确认彻底删除便签', 'data-color': 'coral' },
            h('div', { className: 'modal-head' },
              h('div', { className: 'modal-head-left' }, h('span', { className: 'status-tag todo' }, '【彻底删除】'), h('span', { style: { fontSize: '12px', color: 'var(--n-sub)' } }, '删除 Markdown 文件')),
              h('button', { type: 'button', className: 'icon-btn', title: '取消', 'aria-label': '取消彻底删除', disabled: purgeBusy, style: { width: 30, height: 30 }, onClick: closePurgeConfirm }, h(Icon, { name: 'x', size: 16 })),
            ),
            h('div', { className: 'modal-body' },
              h('div', { className: 'confirm-title' }, '彻底删除这张便签？'),
              h('div', { className: 'confirm-text' }, '将永久删除《', h('b', null, confirmPurge.title || '无标题便签'), '》对应的 Markdown 文件，无法恢复。普通「删除」只会先移入垃圾桶。'),
            ),
            h('div', { className: 'modal-foot' },
              h('div', { className: 'modal-foot-left' }, h('span', null, '此操作不可撤销')),
              h('div', { className: 'folder-foot-right' },
                h('button', { type: 'button', className: 'folder-btn-ghost', disabled: purgeBusy, onClick: closePurgeConfirm }, '取消'),
                h('button', { type: 'button', className: 'btn-danger-solid', disabled: purgeBusy, onClick: confirmPurgeNow }, h(Icon, { name: 'trash', size: 13 }), purgeBusy ? '删除中…' : '彻底删除'),
              ),
            ),
          ),
        );
      }

      const hints = view === 'trash'
        ? ['垃圾桶中的便签不参与上下文注入', ' · ', '「恢复」会回到原来的待办/已完成状态', ' · ', '只有「彻底删除」才会删除 Markdown 文件']
        : ['点击便签', ' 居中弹窗编辑', ' · ', '顶部圆点换色', ' · ', '点击或拖动底部滑块互转 ', '待办 / 已完成'];

      return h('div', { ref: rootRef, className: rootClass, 'data-theme': theme },
        h('style', null, NOTES_CSS),
        h('div', { className: 'ctr-board-scroll' },
          renderTopbar(),
          renderBoardView(),
        ),
        renderSidebar(),
        view === 'board' || view === 'trash'
          ? h('div', { className: 'board-hint' },
              h('span', null, view === 'trash' ? hints[0] : h(React.Fragment, null, h('b', null, '点击便签'), ' 居中弹窗编辑')),
              ' · ',
              view === 'trash' ? null : h(React.Fragment, null, h('span', null, '顶部圆点换色'), ' · ', h('span', null, '点击或拖动底部滑块互转 ', h('b', null, '待办 / 已完成'))),
              view === 'trash' ? h(React.Fragment, null, '恢复后回到原状态', ' · ', '彻底删除会移除 Markdown 文件') : null,
            )
          : null,
        renderEditorModal(),
        renderFolderModal(),
        renderPurgeModal(),
        h('div', { className: 'toast' + (toast ? ' show' : '') + (toast && toast.kind === 'error' ? ' is-error' : ''), id: 'toast', role: 'status' },
          h('span', { id: 'toastText' }, toast ? toast.message : ''),
          toast && toast.undo ? h('button', { type: 'button', className: 'toast-undo', id: 'toastUndo', onClick: undoToast }, '撤销') : null,
        ),
      );
    }

    /* ------------------------------------------ session-side injection block */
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
        h('style', null, INJECT_CSS),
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
      __test: {
        parseTagsText, parseChecklistItems, checklistToMarkdown, previewPlain, apiUrl,
        scopeNotesCss, REFERENCE_CSS, EXTRA_CSS,
      },
    };
  },
});
