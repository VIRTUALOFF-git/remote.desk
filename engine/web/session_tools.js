'use strict';

// Кнопки окна сеанса: «Чёрный экран» (шторка), Ctrl+Alt+Del (нужна служба Windows)
// и «Рисовать» — пометки инженера поверх экрана клиента.
// Формат сообщений — docs/specs/2026-12-15-session-tools.md.
(function (root) {
  const PRIVACY_STATES = ['unsupported', 'off', 'starting', 'on', 'stopping', 'failed'];
  const ANNOTATION_VERSION = 1;
  const MAX_POINTS = 256;
  const HELLO_TIMEOUT_MS = 3000;
  const FLUSH_POINTS = 24;
  const STROKE_COLOR = '#FF3B30';
  const STROKE_WIDTH = 4;
  const LOCAL_FADE_MS = 1500;
  const POINT_PRECISION = 10000;

  const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

  function parsePrivacyStatus(message) {
    if (!isObject(message) || message.type !== 10 || !isObject(message.privacy_status)) return null;
    const { state, supported } = message.privacy_status;
    if (!Number.isInteger(state) || !PRIVACY_STATES[state]) return null;
    return { supported: supported === true, state: PRIVACY_STATES[state] };
  }

  function parseServiceStatus(message) {
    if (!isObject(message) || message.type !== 5 || !isObject(message.service_status)) return null;
    const { available } = message.service_status;
    return typeof available === 'boolean' ? available : null;
  }

  function parseAnnotationStatus(message) {
    if (
      !isObject(message) ||
      message.type !== 'annotation_status' ||
      message.version !== ANNOTATION_VERSION ||
      typeof message.supported !== 'boolean'
    )
      return null;
    return message.supported;
  }

  /** Шторка без блокировки мыши и клавиатуры клиента: человек у ПК не теряет управление. */
  function privacyCommand(enable) {
    return { type: 9, privacy_command: { flag: enable ? 1 : 2, block_local_input: false } };
  }

  const clampUnit = (value) =>
    Math.round(Math.min(1, Math.max(0, value)) * POINT_PRECISION) / POINT_PRECISION;

  /** Точка окна → доли картинки экрана (0..1). rect — видимая часть видео без чёрных полос. */
  function toUnitPoint(clientX, clientY, rect) {
    if (!rect || !(rect.width > 0) || !(rect.height > 0)) return null;
    return [
      clampUnit((clientX - rect.left) / rect.width),
      clampUnit((clientY - rect.top) / rect.height),
    ];
  }

  function createTools({ send, setTimer, clearTimer, onChange = () => {} }) {
    let privacy, service, drawing, stroke;
    let helloTimer = null;
    let nextStrokeId = 1;

    const annotation = (op, extra = {}) => ({
      type: 'annotation',
      version: ANNOTATION_VERSION,
      op,
      ...extra,
    });
    const changed = () => onChange();

    function stopHello() {
      if (helloTimer !== null) clearTimer(helloTimer);
      helloTimer = null;
    }

    function reset() {
      stopHello();
      privacy = { supported: false, state: 'unsupported' };
      service = null;
      drawing = { active: false, supported: null };
      stroke = null;
      changed();
    }

    function receive(message) {
      const privacyStatus = parsePrivacyStatus(message);
      if (privacyStatus) {
        privacy = privacyStatus;
        changed();
        return true;
      }
      const serviceStatus = parseServiceStatus(message);
      if (serviceStatus !== null) {
        service = serviceStatus;
        changed();
        return true;
      }
      const annotationStatus = parseAnnotationStatus(message);
      if (annotationStatus !== null) {
        stopHello();
        drawing = { active: drawing.active && annotationStatus, supported: annotationStatus };
        changed();
        return true;
      }
      return false;
    }

    function setPrivacy(enable) {
      send(privacyCommand(Boolean(enable)));
    }

    function setDrawing(enable) {
      if (!enable) {
        if (drawing.active && drawing.supported) send(annotation('clear'));
        stopHello();
        stroke = null;
        drawing = { ...drawing, active: false };
        changed();
        return;
      }
      if (drawing.active || drawing.supported === false) return;
      if (drawing.supported === null) {
        // Канал ещё не готов — не делаем вывод «не умеет», просто не включаемся.
        if (!send(annotation('hello'))) return;
        drawing = { ...drawing, active: true };
        helloTimer = setTimer(() => {
          helloTimer = null;
          drawing = { active: false, supported: false };
          changed();
        }, HELLO_TIMEOUT_MS);
      } else {
        drawing = { ...drawing, active: true };
      }
      changed();
    }

    const canDraw = () => drawing.active && drawing.supported === true;

    function flush(done) {
      if (!stroke || (stroke.points.length === 0 && !done)) return;
      // Конец линии без новых точек: повторяем последнюю, чтобы сообщение было полным.
      const points = stroke.points.length ? stroke.points : [stroke.last];
      send(
        annotation('stroke', {
          id: stroke.id,
          display: stroke.display,
          color: STROKE_COLOR,
          width: STROKE_WIDTH,
          points,
          done,
        }),
      );
      stroke.points = [];
    }

    function beginStroke(display, point) {
      if (!canDraw() || !point) return false;
      stroke = { id: nextStrokeId, display, points: [point], last: point };
      nextStrokeId = nextStrokeId >= 1 << 30 ? 1 : nextStrokeId + 1;
      return true;
    }

    function extendStroke(point) {
      if (!stroke || !point) return;
      stroke.points.push(point);
      stroke.last = point;
      if (stroke.points.length >= Math.min(FLUSH_POINTS, MAX_POINTS)) flush(false);
    }

    function endStroke() {
      if (!stroke) return;
      flush(true);
      stroke = null;
    }

    const snapshot = () => ({ privacy: { ...privacy }, drawing: { ...drawing }, service });

    reset();
    return {
      receive,
      reset,
      setPrivacy,
      setDrawing,
      canDraw,
      beginStroke,
      extendStroke,
      endStroke,
      snapshot,
    };
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
      parsePrivacyStatus,
      parseServiceStatus,
      parseAnnotationStatus,
      privacyCommand,
      toUnitPoint,
      createTools,
      MAX_POINTS,
      HELLO_TIMEOUT_MS,
    };
    return;
  }

  const doc = root.document;
  const video = doc.getElementById('video');
  const control = root.VirtualoffControl;
  if (!video || !control) return;

  // Холст поверх видео: в режиме рисования мышь не уходит клиенту, линия сразу видна инженеру
  // и гаснет, когда её уже видно в картинке с экрана клиента.
  const canvas = doc.createElement('canvas');
  canvas.className = 'vo-draw-layer';
  Object.assign(canvas.style, {
    position: 'absolute',
    inset: '0',
    width: '100%',
    height: '100%',
    zIndex: '4',
    pointerEvents: 'none',
    cursor: 'crosshair',
    touchAction: 'none',
  });
  video.insertAdjacentElement('afterend', canvas);
  const context = canvas.getContext('2d');
  const trails = [];
  let current = null;
  let frame = 0;
  let tools = null;
  let wasActive = false;
  const MAX_TRAIL_POINTS = 2000;

  function paint() {
    frame = 0;
    const ratio = root.devicePixelRatio || 1;
    const width = Math.round(canvas.clientWidth * ratio),
      height = Math.round(canvas.clientHeight * ratio);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    context.clearRect(0, 0, width, height);
    const now = root.performance.now();
    const origin = canvas.getBoundingClientRect();
    for (let i = trails.length - 1; i >= 0; i -= 1) {
      const trail = trails[i];
      const age = trail === current ? 0 : now - trail.endedAt;
      if (age >= LOCAL_FADE_MS) {
        trails.splice(i, 1);
        continue;
      }
      context.globalAlpha = 1 - age / LOCAL_FADE_MS;
      context.strokeStyle = STROKE_COLOR;
      context.lineWidth = STROKE_WIDTH * ratio;
      context.lineCap = 'round';
      context.lineJoin = 'round';
      context.beginPath();
      trail.points.forEach(([x, y], index) => {
        const px = (x - origin.left) * ratio,
          py = (y - origin.top) * ratio;
        if (index === 0) context.moveTo(px, py);
        else context.lineTo(px, py);
      });
      if (trail.points.length === 1) {
        const [x, y] = trail.points[0];
        context.lineTo((x - origin.left) * ratio + 0.1, (y - origin.top) * ratio);
      }
      context.stroke();
    }
    context.globalAlpha = 1;
    if (trails.length) frame = root.requestAnimationFrame(paint);
  }

  const schedule = () => {
    if (!frame) frame = root.requestAnimationFrame(paint);
  };

  tools = createTools({
    send: (message) => control.send(message),
    setTimer: (fn, ms) => root.setTimeout(fn, ms),
    clearTimer: (id) => root.clearTimeout(id),
    onChange: () => {
      const active = tools !== null && tools.canDraw();
      canvas.style.pointerEvents = active ? 'auto' : 'none';
      if (active && !wasActive) {
        if (doc.pointerLockElement) doc.exitPointerLock?.();
        // Кнопка мыши, зажатая до режима рисования, не должна остаться нажатой на ПК.
        control.releaseMouseButtons?.();
      }
      wasActive = active;
      if (!active && (current || trails.length)) {
        current = null;
        trails.length = 0;
        schedule();
      }
      // Окно сеанса консоли сразу перерисует кнопки (embed.js).
      root.dispatchEvent(new Event('virtualoff-session-tools'));
    },
  });

  const videoRect = () => control.getRenderedVideoContentRect(video);
  const selectedDisplay = () => {
    const value = Number.parseInt(doc.getElementById('display-id')?.value, 10);
    return Number.isInteger(value) && value >= 0 ? value : 0;
  };
  const inside = (event, rect) =>
    event.clientX >= rect.left &&
    event.clientX <= rect.left + rect.width &&
    event.clientY >= rect.top &&
    event.clientY <= rect.top + rect.height;

  // Ни одно событие мыши с холста не должно дойти до управления удалённым ПК.
  const swallow = (event) => {
    event.stopPropagation();
    if (event.cancelable) event.preventDefault();
  };
  for (const type of [
    'pointerdown',
    'pointermove',
    'pointerup',
    'pointercancel',
    'wheel',
    'touchstart',
    'touchmove',
    'touchend',
    'touchcancel',
    'mousedown',
    'mousemove',
    'mouseup',
    'contextmenu',
    'click',
    'dblclick',
  ]) {
    canvas.addEventListener(type, swallow, { passive: false });
  }
  canvas.addEventListener('pointerdown', (event) => {
    if (!tools.canDraw() || event.button !== 0) return;
    const rect = videoRect();
    if (
      !inside(event, rect) ||
      !tools.beginStroke(selectedDisplay(), toUnitPoint(event.clientX, event.clientY, rect))
    )
      return;
    canvas.setPointerCapture?.(event.pointerId);
    current = { points: [[event.clientX, event.clientY]], endedAt: 0 };
    trails.push(current);
    schedule();
  });
  canvas.addEventListener('pointermove', (event) => {
    if (!current) return;
    tools.extendStroke(toUnitPoint(event.clientX, event.clientY, videoRect()));
    if (current.points.length < MAX_TRAIL_POINTS)
      current.points.push([event.clientX, event.clientY]);
    schedule();
  });
  const finish = () => {
    if (!current) return;
    tools.endStroke();
    current.endedAt = root.performance.now();
    current = null;
    schedule();
  };
  canvas.addEventListener('pointerup', finish);
  canvas.addEventListener('pointercancel', finish);
  canvas.addEventListener('lostpointercapture', finish);
  root.addEventListener('blur', finish);

  // Пока рисуем, клавиатура клиенту не уходит (управление слушает document в фазе захвата,
  // window получает событие раньше). Esc выключает рисование.
  for (const type of ['keydown', 'keyup', 'keypress']) {
    root.addEventListener(
      type,
      (event) => {
        if (!tools.canDraw()) return;
        event.stopImmediatePropagation();
        if (type === 'keydown' && event.key === 'Escape') {
          event.preventDefault();
          tools.setDrawing(false);
        }
      },
      true,
    );
  }

  root.VirtualoffSessionTools = {
    receive: tools.receive,
    reset: tools.reset,
    setPrivacy: tools.setPrivacy,
    setDrawing: tools.setDrawing,
    snapshot: tools.snapshot,
  };
})(typeof window !== 'undefined' ? window : globalThis);
