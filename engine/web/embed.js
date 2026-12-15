'use strict';

// Встроенный режим для окна сеанса консоли: /control/?id=…&embed=1 внутри iframe.
// Своя панель просмотрщика скрыта, кнопки консоли шлют сюда команды через postMessage,
// а мы раз в секунду отдаём консоли сводку: этап подключения, канал, мониторы.
// Принимаем сообщения только от родительского окна с того же адреса.
(function (root) {
  const SOURCE_CONSOLE = 'vo-console';
  const SOURCE_VIEWER = 'vo-viewer';
  const PAGES = ['main', 'clipboard', 'files', 'display', 'video', 'network'];
  const MAX_DISPLAYS = 32;
  const ROUTES = ['direct', 'relay'];
  const SNAPSHOT_INTERVAL_MS = 1000;
  /** Ctrl+Alt+Del — служебная команда ядра (ControlType.service_command, ServiceCommandFlag.send_sas). */
  const SAS_ACTION = Object.freeze({ type: 6, service_command: Object.freeze({ flag: 0 }) });

  function isEmbedded(search) {
    try {
      return new URLSearchParams(search || '').get('embed') === '1';
    } catch (_) {
      return false;
    }
  }

  /** view=1 — консоль открыла окно в режиме просмотра: мышь и клавиатура не уходят с самого начала. */
  function startsViewOnly(search) {
    try {
      return new URLSearchParams(search || '').get('view') === '1';
    } catch (_) {
      return false;
    }
  }

  function parseCommand(data) {
    if (!data || typeof data !== 'object' || data.source !== SOURCE_CONSOLE) return null;
    const { command, value } = data;
    switch (command) {
      case 'viewOnly':
      case 'privacy':
      case 'draw':
        return typeof value === 'boolean' ? { command, value } : null;
      case 'page':
        return PAGES.includes(value) ? { command, value } : null;
      case 'display':
        return Number.isInteger(value) && value >= 0 && value < MAX_DISPLAYS
          ? { command, value }
          : null;
      case 'ctrlAltDel':
      case 'disconnect':
      case 'closePanel':
        return { command };
      default:
        return null;
    }
  }

  function applyCommand(cmd, deps) {
    switch (cmd.command) {
      case 'viewOnly':
        return deps.setViewOnly(cmd.value);
      case 'page':
        return deps.showPage(cmd.value);
      case 'closePanel':
        return deps.closePanel();
      case 'display':
        return deps.selectDisplay(cmd.value);
      case 'ctrlAltDel':
        return deps.send(SAS_ACTION);
      case 'disconnect':
        return deps.disconnect();
      case 'privacy':
        return deps.setPrivacy(cmd.value);
      case 'draw':
        return deps.setDrawing(cmd.value);
      default:
        return undefined;
    }
  }

  function toChannel(stats) {
    if (!stats || typeof stats !== 'object') return null;
    const num = (v) => (Number.isFinite(v) ? v : 0);
    const width = num(stats.width),
      height = num(stats.height);
    return {
      route: ROUTES.includes(stats.route) ? stats.route : 'pending',
      rttMs: Math.round(num(stats.rtt_ms)),
      fps: Math.round(num(stats.fps)),
      resolution: width && height ? `${width}×${height}` : '',
      mbps: Math.round(num(stats.received_bps) / 100_000) / 10,
    };
  }

  const PRIVACY_STATES = ['unsupported', 'off', 'starting', 'on', 'stopping', 'failed'];

  /** Шторка, рисование и служба Windows — из session_tools.js; без сведений всё недоступно. */
  function toolsState(tools) {
    const privacy = tools?.privacy,
      drawing = tools?.drawing;
    return {
      privacy: {
        supported: privacy?.supported === true,
        state: PRIVACY_STATES.includes(privacy?.state) ? privacy.state : 'unsupported',
      },
      drawing: {
        active: drawing?.active === true,
        supported: typeof drawing?.supported === 'boolean' ? drawing.supported : null,
      },
      service: typeof tools?.service === 'boolean' ? tools.service : null,
    };
  }

  function buildSnapshot(view) {
    const phase = view.mediaVisible ? (view.connected ? 'connected' : 'connecting') : 'form';
    const displays = (view.displays || [])
      .map((option) => Number.parseInt(option.value, 10))
      .filter((index) => Number.isInteger(index) && index >= 0);
    const display = Number.parseInt(view.display, 10);
    return {
      phase,
      message: String(view.feedback || ''),
      tone: view.tone === 'error' ? 'error' : 'info',
      channel: phase === 'connected' ? toChannel(view.stats) : null,
      displays,
      display: Number.isInteger(display) && display >= 0 ? display : 0,
      viewOnly: Boolean(view.viewOnly),
      ...toolsState(view.tools),
    };
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
      isEmbedded,
      startsViewOnly,
      parseCommand,
      applyCommand,
      buildSnapshot,
      SAS_ACTION,
    };
    return;
  }

  if (!isEmbedded(root.location.search) || root.parent === root) return;
  const doc = root.document;
  const byId = (id) => doc.getElementById(id);
  doc.documentElement.classList.add('vo-embed');
  // Режим, который выбрал инженер в консоли. Просмотрщик сбрасывает его на «управление»
  // в начале каждого подключения (SessionControls.start) — возвращаем сразу, без окна в секунду.
  let wantViewOnly = startsViewOnly(root.location.search);
  root.VirtualoffControl?.setViewOnly(wantViewOnly);
  const sessionControls = root.VirtualoffSessionControls;
  if (sessionControls) {
    const start = sessionControls.start.bind(sessionControls);
    sessionControls.start = (...args) => {
      start(...args);
      if (wantViewOnly) {
        root.VirtualoffControl?.setViewOnly(true);
        sessionControls.updateMouse();
      }
    };
  }

  const deps = {
    setViewOnly(value) {
      wantViewOnly = value;
      const control = root.VirtualoffControl;
      if (!control || control.viewOnly === value) return;
      const button = byId('session-view-only');
      if (button && !button.disabled) button.click();
      else control.setViewOnly(value);
    },
    showPage: (page) => root.VirtualoffSessionControls?.showPage(page),
    closePanel: () => root.VirtualoffSessionControls?.close(),
    send(action) {
      const control = root.VirtualoffControl;
      if (control && !control.viewOnly) control.send(action);
    },
    selectDisplay(index) {
      const select = byId('display-id');
      if (!select || select.disabled || ![...select.options].some((o) => o.value === String(index)))
        return;
      select.value = String(index);
      select.dispatchEvent(new Event('change', { bubbles: true }));
    },
    disconnect: () => root.VirtualoffSession?.disconnect(),
    setPrivacy: (value) => root.VirtualoffSessionTools?.setPrivacy(value),
    setDrawing: (value) => root.VirtualoffSessionTools?.setDrawing(value),
  };

  root.addEventListener('message', (event) => {
    if (event.origin !== root.location.origin || event.source !== root.parent) return;
    const cmd = parseCommand(event.data);
    if (cmd) applyCommand(cmd, deps);
  });

  const visible = (el) => Boolean(el) && root.getComputedStyle(el).display !== 'none';
  let last = '';
  function report() {
    const feedback = byId('connection-feedback');
    const select = byId('display-id');
    const state = buildSnapshot({
      formVisible: visible(byId('connection-overlay')),
      mediaVisible: visible(byId('media')),
      connected: Boolean(root.VirtualoffSessionControls?.connected),
      feedback: feedback?.textContent,
      tone: feedback?.dataset.tone,
      stats: root.VirtualoffStats,
      displays: select
        ? [...select.options].map((o) => ({ value: o.value, label: o.textContent }))
        : [],
      display: select?.value,
      viewOnly: root.VirtualoffControl?.viewOnly,
      tools: root.VirtualoffSessionTools?.snapshot(),
    });
    const json = JSON.stringify(state);
    if (json === last) return;
    last = json;
    root.parent.postMessage({ source: SOURCE_VIEWER, type: 'state', state }, root.location.origin);
  }
  report();
  root.setInterval(report, SNAPSHOT_INTERVAL_MS);
  root.addEventListener('virtualoff-session-tools', report);
})(typeof window !== 'undefined' ? window : globalThis);
