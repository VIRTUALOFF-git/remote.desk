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
  /** Сочетания из меню «Клавиши» консоли: коды клавиш Windows. Чужие сочетания не принимаем. */
  const KEY_COMBOS = Object.freeze({
    taskManager: [17, 16, 27], // Ctrl+Shift+Esc
    run: [91, 82], // Win+R
    switchWindow: [18, 9], // Alt+Tab
    desktop: [91, 68], // Win+D
    explorer: [91, 69], // Win+E
    start: [91], // Win
  });
  /** Масштаб картинки → object-fit видео; пересчёт координат мыши в control.js знает все три. */
  const SCALE_FIT = Object.freeze({ fit: 'contain', real: 'scale-down', stretch: 'fill' });
  const FIT_SCALE = Object.freeze({ contain: 'fit', 'scale-down': 'real', fill: 'stretch' });
  /** Качество: «Авто» — значения по умолчанию просмотрщика (DEFAULT_VIDEO_SETTINGS). */
  const QUALITY = Object.freeze({
    auto: Object.freeze({ quality: 2, frame_rate: 60, preference: 2 }),
    text: Object.freeze({ quality: 2, frame_rate: 30, preference: 1 }),
    smooth: Object.freeze({ quality: 1, frame_rate: 60, preference: 0 }),
  });
  const has = (table, key) => typeof key === 'string' && Object.prototype.hasOwnProperty.call(table, key);

  /** Нажать клавиши по порядку и отпустить в обратном. */
  function keyActions(id) {
    const keys = KEY_COMBOS[id] || [];
    const action = (key, up) => ({ type: 1, keyboard: { key_value: key, flag: up ? 1 : 0 } });
    return [...keys.map((key) => action(key, false)), ...[...keys].reverse().map((key) => action(key, true))];
  }

  function qualityValues(name) {
    return has(QUALITY, name) ? { ...QUALITY[name] } : null;
  }

  /** Какой пункт меню соответствует текущим настройкам видео; свои настройки — null. */
  function qualityPreset(selection) {
    if (!selection) return null;
    const found = Object.entries(QUALITY).find(([, v]) =>
      v.quality === selection.quality && v.frame_rate === selection.frame_rate && v.preference === selection.preference);
    return found ? found[0] : null;
  }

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
      case 'keys':
        return has(KEY_COMBOS, value) ? { command, value } : null;
      case 'scale':
        return has(SCALE_FIT, value) ? { command, value } : null;
      case 'quality':
        return has(QUALITY, value) ? { command, value } : null;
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
      case 'keys':
        return deps.sendKeys(keyActions(cmd.value));
      case 'scale':
        return deps.setScale(SCALE_FIT[cmd.value]);
      case 'quality':
        return deps.requestVideo(qualityValues(cmd.value));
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

  function videoState(video) {
    if (!video || video.supported !== true) return { supported: false, preset: null, status: 'unsupported' };
    return { supported: true, preset: qualityPreset(video.selection), status: String(video.status || 'idle') };
  }

  /** Плашка на ПК и запрет файлов: сервер соединения сообщает их после допуска. */
  function noticeState(notice) {
    const known = typeof notice?.files === 'boolean' && typeof notice?.enforced === 'boolean';
    return {
      files: !known || notice.files ? 'allowed' : notice.enforced ? 'denied' : 'not-enforced',
      plaque: known ? notice.enforced : null,
      interrupted: notice?.interrupted === true,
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
      ...noticeState(view.notice),
      scale: has(FIT_SCALE, view.fit) ? FIT_SCALE[view.fit] : has(SCALE_FIT, view.scale) ? view.scale : 'fit',
      video: videoState(view.video),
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
      keyActions,
      qualityValues,
      qualityPreset,
      SCALE_FIT,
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
    sendKeys(actions) {
      const control = root.VirtualoffControl;
      if (!control || control.viewOnly) return;
      // Каждое действие отправляем отдельно: если «нажатие» не ушло, «отпускание» всё равно отправится — клавиша не залипнет.
      for (const action of actions) {
        try {
          control.send(action);
        } catch (error) {
          console.warn('Не удалось отправить клавишу', error);
        }
      }
    },
    setScale(fit) {
      const video = byId('video');
      if (!video) return;
      video.style.objectFit = fit;
      // Просмотрщик пересчитывает область картинки для мыши при изменении размеров окна.
      root.dispatchEvent(new Event('resize'));
    },
    requestVideo: (values) => values && root.VirtualoffSession?.requestVideoSettings(values),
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
      notice: root.VirtualoffSessionNotice,
      fit: byId('video')?.style.objectFit,
      video: root.VirtualoffVideoSettings,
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
