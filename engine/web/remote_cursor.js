// Local rendering of the remote pointer.
// The host sends the cursor shape and bitmap apart from the video, so the
// browser can show the pointer under the engineer's mouse at once instead of
// waiting for the next video frame (a full network round trip).
(function (root) {
  'use strict';

  // Same order as RemoteCursorShape on the host.
  const SHAPES = Object.freeze([
    'default',
    'none',
    'help',
    'pointer',
    'progress',
    'wait',
    'crosshair',
    'text',
    'alias',
    'copy',
    'move',
    'no-drop',
    'not-allowed',
    'grab',
    'grabbing',
    'col-resize',
    'row-resize',
    'n-resize',
    'e-resize',
    's-resize',
    'w-resize',
    'ne-resize',
    'nw-resize',
    'se-resize',
    'sw-resize',
    'ew-resize',
    'ns-resize',
    'nesw-resize',
    'nwse-resize',
  ]);
  const RenderMode = Object.freeze({ separate: 1, embedded: 2, hidden: 3, unknown: 4 });
  const HiddenReason = Object.freeze({ systemSuppressed: 2, noPointingDevice: 3 });
  const CURSOR_IMAGE_TYPE = 20;
  const MAX_IMAGE_EDGE = 256;
  const MAX_BASE64 = 64 * 1024;
  // Browsers ignore cursor images above 128px; 64 keeps large pointers usable.
  const MAX_CSS_EDGE = 64;
  const DEFAULT_CACHE_LIMIT = 32;
  const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;
  const PNG_URL = /^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/;
  const IMAGE_ID = /^[1-9][0-9]{0,19}$/;

  const isEdge = (value) => Number.isInteger(value) && value > 0 && value <= MAX_IMAGE_EDGE;

  function shapeKeyword(shape) {
    return Number.isInteger(shape) && SHAPES[shape] ? SHAPES[shape] : 'default';
  }

  function parseImage(message) {
    if (!message || message.type !== CURSOR_IMAGE_TYPE || message.encoding !== 'png') return null;
    const { image_id: id, width, height, hotspot_x: hotspotX, hotspot_y: hotspotY, data } = message;
    const scale = message.scale_factor ?? 1;
    if (
      typeof id !== 'string' ||
      !IMAGE_ID.test(id) ||
      !isEdge(width) ||
      !isEdge(height) ||
      !Number.isInteger(hotspotX) ||
      !Number.isInteger(hotspotY) ||
      hotspotX < 0 ||
      hotspotY < 0 ||
      hotspotX > width ||
      hotspotY > height ||
      !Number.isFinite(scale) ||
      scale <= 0 ||
      scale > 8 ||
      typeof data !== 'string' ||
      data.length > MAX_BASE64 ||
      !BASE64.test(data)
    )
      return null;
    return { id, width, height, hotspotX, hotspotY, scale, url: `data:image/png;base64,${data}` };
  }

  // Draws the bitmap at a smaller size; resolves to a PNG data URL or null.
  function canvasScale(image, width, height) {
    const doc = root.document;
    if (!doc?.createElement || typeof root.Image !== 'function') return Promise.resolve(null);
    return new Promise((resolve) => {
      const picture = new root.Image();
      picture.onload = () => {
        try {
          const canvas = doc.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const context = canvas.getContext('2d');
          context.imageSmoothingQuality = 'high';
          context.drawImage(picture, 0, 0, width, height);
          resolve(canvas.toDataURL('image/png'));
        } catch (_) {
          resolve(null);
        }
      };
      picture.onerror = () => resolve(null);
      picture.src = image.url;
    });
  }

  class CursorImageCache {
    constructor({ scale = canvasScale, onready = null, limit = DEFAULT_CACHE_LIMIT } = {}) {
      this.scale = scale;
      this.onready = onready;
      this.limit = limit;
      this.entries = new Map();
    }

    add(message) {
      const image = parseImage(message);
      if (!image) return false;
      const factor = Math.max(
        1,
        image.scale,
        image.width / MAX_CSS_EDGE,
        image.height / MAX_CSS_EDGE,
      );
      const width = Math.max(1, Math.round(image.width / factor));
      const height = Math.max(1, Math.round(image.height / factor));
      const hotspot = (value, edge) => Math.min(edge - 1, Math.round(value / factor));
      const store = (url) => {
        if (typeof url !== 'string' || !PNG_URL.test(url)) return;
        this.entries.delete(image.id);
        this.entries.set(
          image.id,
          `url("${url}") ${hotspot(image.hotspotX, width)} ${hotspot(image.hotspotY, height)}`,
        );
        while (this.entries.size > this.limit)
          this.entries.delete(this.entries.keys().next().value);
        this.onready?.(image.id);
      };
      if (factor === 1) Promise.resolve(image.url).then(store);
      else Promise.resolve(this.scale(image, width, height)).then(store, () => {});
      return true;
    }

    css(id) {
      return (typeof id === 'string' && this.entries.get(id)) || null;
    }

    clear() {
      this.entries.clear();
    }
  }

  // CSS cursor for the video element while the host draws no pointer into it.
  function cursorCss(state, cache) {
    if (!state) return 'default';
    if (state.render_mode === RenderMode.embedded) return 'none';
    if (state.render_mode === RenderMode.hidden) {
      const missing =
        state.hidden_reason === HiddenReason.systemSuppressed ||
        state.hidden_reason === HiddenReason.noPointingDevice;
      return missing ? 'default' : 'none';
    }
    if (state.render_mode === RenderMode.unknown || state.visible === false) return 'default';
    const keyword = shapeKeyword(state.shape);
    const fallback = keyword === 'none' ? 'default' : keyword;
    const image = cache?.css(state.image_id);
    return image ? `${image}, ${fallback}` : fallback;
  }

  root.VirtualoffRemoteCursor = Object.freeze({
    shapeKeyword,
    parseImage,
    CursorImageCache,
    cursorCss,
  });
})(window);
