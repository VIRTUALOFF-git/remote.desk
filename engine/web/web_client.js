// Update this and the asset cache keys with: node scripts/set-version.js <version>
const WEB_CLIENT_VERSION = "2026.12.14.vo2";
// Interface text lives in i18n.js; the key is shown if it failed to load.
const uiText = (key, params) => (window.I18N ? window.I18N.t(key, params) : key);

const elements = {
  clientVersion: document.getElementById("client-version"),
  connectedClientVersion: document.getElementById("connected-client-version"),
  connectionForm: document.getElementById("connection-form"),
  transmissionIdInput: document.getElementById("transmission-id"),
  transmissionPwdInput: document.getElementById("transmission-pwd"),
  connectionFeedback: document.getElementById("connection-feedback"),
  displaySelect: document.getElementById("display-id"),
  connectBtn: document.getElementById("connect"),
  retrySignalingBtn: document.getElementById("retry-signaling"),
  disconnectBtn: document.getElementById("disconnect"),
  media: document.getElementById("media"),
  videoContainer: document.getElementById("video-container"),
  video: document.getElementById("video"),
  audio: document.getElementById("audio"),
  audioToggleBtn: document.getElementById("audio-toggle"),
  connectionOverlay: document.getElementById("connection-overlay"),
  connectedOverlay: document.getElementById("connected-overlay"),
  connectingOverlay: document.getElementById("connecting-overlay"),
  connectingMessageText: document.getElementById("connecting-message-text"),
  retryVideo: document.getElementById("retry-video"),
  connectionStatusLed: document.getElementById("connection-status-led"),
  connectionStatusIndicator: document.getElementById("connection-status-indicator"),
  connectedStatusLed: document.getElementById("connected-status-led"),
  disconnectConnected: document.getElementById("disconnect-connected"),
};

function renderClientVersion() {
  for (const label of [elements.clientVersion, elements.connectedClientVersion]) {
    if (!label) continue;
    label.textContent = uiText("connect.version", { version: WEB_CLIENT_VERSION });
    label.hidden = false;
  }
}
renderClientVersion();
// Static texts are re-applied by i18n.js; refresh the ones rendered from state here.
window.addEventListener?.("i18n:change", () => {
  renderClientVersion();
  updateAudioToggleState();
});

// Config section (can be overridden by setting window.VIRTUALOFF_CONFIG before this script runs)
const DEFAULT_CONFIG = {
  signalingUrl: "wss://remote.virtualoff.ru:9099",
  iceServers: [
    { urls: ["stun:remote.virtualoff.ru:3478"] },
  ],
  heartbeatIntervalMs: 3000,
  heartbeatTimeoutMs: 10000,
  reconnectDelayMs: 2000,
  reconnectMaxDelayMs: 30000,
  reconnectMaxAttempts: 8,
  connectionTimeoutMs: 20000,
  iceDisconnectedTimeoutMs: 5000,
  interactionGuardEnabled: true,
  interactionGuardScope: "video", // "video" | "global" | "none"
  clientTag: "web",
};
const CONFIG = Object.assign({}, DEFAULT_CONFIG, window.VIRTUALOFF_CONFIG || {});

const control = window.VirtualoffControl;
const turnCredentials = window.VirtualoffTurnCredentials;
let pc = null;
let dynamicTurnCredentials = null;
let clientId = "000000";
let isLoggedIn = false;
let websocket = null;
let heartbeatTimer = null;
let reconnectTimer = null;
let reconnectAttempt = 0;
let loginRejected = false;
let retryAfterMs = 0;
let loginIdentity = null;
let sessionTicket = null;

function reportSession() {
  if (!sessionTicket || !isLoggedIn) return;
  // Let ICE finish or recover from a brief interruption before deciding.
  // Explicit disconnect and terminal failures set the session inactive first.
  if (isConnectionSessionActive && pc &&
      !["connected", "completed", "failed", "closed"].includes(pc.iceConnectionState)) return;
  const alive = isConnectionSessionActive && pc &&
    (pc.iceConnectionState === "connected" || pc.iceConnectionState === "completed");
  const route = pc?.virtualoffIceDiagnostics?.state.route;
  const observation = alive && pc.virtualoffRouteGeneration && (route === "direct" || route === "relay")
    ? {route_generation: pc.virtualoffRouteGeneration, route} : {};
  sendSignaling({...sessionTicket, ...observation, type: "session_report", alive: Boolean(alive)},
    {label: "session_report", suppressWarning: true});
}
function signalingClock() { return globalThis.performance?.now() ?? Date.now(); }
let lastPongAt = Date.now();
let serverHeartbeat = false;
let joinDeliveryEnabled = false;
let verificationTimer = null;
let verificationId = 0;

function verifySignaling() {
  if (signalingConnectionState === SignalingConnectionState.disconnected && !loginRejected && !reconnectTimer) {
    retrySignalingNow();
    return;
  }
  if (!serverHeartbeat || !isLoggedIn || verificationTimer !== null) return;
  const nonce = String(++verificationId);
  verificationTimer = setTimeout(() => {
    verificationTimer = null;
    triggerReconnect("verification_timeout");
  }, 15000);
  sendSignaling({ type: "ping", nonce }, {
    label: "verify", onFailure: () => triggerReconnect("verification_send_failed"),
  });
}
window.addEventListener?.("online", verifySignaling);
window.addEventListener?.("pageshow", verifySignaling);
document.addEventListener?.("visibilitychange", () => {
  pc?.virtualoffQos?.updateFrameWait();
  if (document.visibilityState === "visible") verifySignaling();
});
if (typeof navigator !== "undefined") navigator.connection?.addEventListener?.("change", verifySignaling);
let connectHintTimer = null;
let connectionTimeoutTimer = null;
let iceDisconnectedTimer = null;
let isConnectionSessionActive = false;
let connectionSession = null;
let connectionAttempt = 0;
const MAX_PENDING_ICE_CANDIDATES = 256;
const ICE_CANDIDATE_TTL_MS = 30000;
let trackIndex = 0; // Track index for display_id (0, 1, 2, ...)
const trackMap = new Map(); // Map<index, track> - stores tracks by their display_id index

// Pin routing to the connection attempt, not to editable form fields. Older
// signaling servers may omit routing fields; validate every field they supply.
function isCurrentSessionMessage(message) {
  const session = connectionSession;
  return isConnectionSessionActive && session &&
    (message.transmission_id === undefined || message.transmission_id === session.transmissionId) &&
    (message.remote_user_id === undefined || message.remote_user_id === session.transmissionId);
}

function iceUfrags(sdp) {
  return new Set(Array.from((sdp || "").matchAll(/^a=ice-ufrag:([^\s]+)\s*$/gm), match => match[1]));
}

function parseRemoteIceCandidate(message) {
  if (typeof message.candidate !== "string" || message.candidate.length > 4096 ||
      /[\r\n\0]/.test(message.candidate)) return null;
  const candidate = message.candidate.replace(/^a=/, "").trim();
  if (candidate && !candidate.startsWith("candidate:")) return null;
  const init = { candidate };
  if (message.mid !== undefined && message.mid !== null) {
    if (typeof message.mid !== "string" || !message.mid || message.mid.length > 256 ||
        /[\s\0]/.test(message.mid)) return null;
    init.sdpMid = message.mid;
  }
  if (message.sdpMLineIndex !== undefined && message.sdpMLineIndex !== null) {
    if (!Number.isInteger(message.sdpMLineIndex) || message.sdpMLineIndex < 0 ||
        message.sdpMLineIndex > 65535) return null;
    init.sdpMLineIndex = message.sdpMLineIndex;
  }
  if (candidate && init.sdpMid === undefined && init.sdpMLineIndex === undefined) return null;
  const embedded = candidate.match(/(?:^|\s)ufrag\s+(\S+)(?:\s|$)/)?.[1];
  for (const ufrag of [message.ufrag, message.usernameFragment, embedded]) {
    if (ufrag === undefined || ufrag === null) continue;
    if (typeof ufrag !== "string" || !ufrag || ufrag.length > 256 || /[\s\0]/.test(ufrag) ||
        (init.usernameFragment && init.usernameFragment !== ufrag)) return null;
    init.usernameFragment = ufrag;
  }
  return init;
}

function receiveRemoteIceCandidate(message) {
  if (!isCurrentSessionMessage(message)) return;
  const session = connectionSession;
  const init = parseRemoteIceCandidate(message);
  if (!init) {
    session.rejectedCandidates++;
    return;
  }
  if (session.retiredUfrags.has(init.usernameFragment)) {
    session.rejectedCandidates++;
    return;
  }
  const now = Date.now();
  session.pendingCandidates = session.pendingCandidates.filter(entry => now - entry.at < ICE_CANDIDATE_TTL_MS);
  const key = JSON.stringify(init);
  if (session.pendingCandidates.some(entry => entry.key === key) ||
      pc?.virtualoffCandidateKeys?.has(key)) return;
  if (session.pendingCandidates.length + (pc?.virtualoffPendingCandidateAdds || 0) >= MAX_PENDING_ICE_CANDIDATES) {
    session.rejectedCandidates++;
    return;
  }
  session.pendingCandidates.push({ init, key, at: now });
  if (pc?.virtualoffRemoteDescriptionReady) flushRemoteIceCandidates(pc);
}

function flushRemoteIceCandidates(peer) {
  const session = peer.virtualoffSession;
  if (peer !== pc || session !== connectionSession || !isConnectionSessionActive ||
      !peer.virtualoffRemoteDescriptionReady) return;
  const pending = session.pendingCandidates;
  session.pendingCandidates = [];
  for (const entry of pending) {
    const ufrag = entry.init.usernameFragment;
    if (Date.now() - entry.at >= ICE_CANDIDATE_TTL_MS || session.retiredUfrags.has(ufrag)) continue;
    if (ufrag && !peer.virtualoffRemoteUfrags.has(ufrag)) {
      // A candidate for the next offer can arrive before that offer. Keep it
      // bounded and separate from the current ICE generation.
      session.pendingCandidates.push(entry);
      continue;
    }
    if (peer.virtualoffCandidateKeys.has(entry.key)) continue;
    if (peer.virtualoffCandidateKeys.size >= 512)
      peer.virtualoffCandidateKeys.delete(peer.virtualoffCandidateKeys.values().next().value);
    peer.virtualoffCandidateKeys.add(entry.key);
    peer.virtualoffPendingCandidateAdds++;
    peer.virtualoffCandidateChain = peer.virtualoffCandidateChain.then(async () => {
      try {
        if (!isConnectionSessionActive || peer !== pc || connectionSession !== session) return;
        await peer.addIceCandidate(entry.init);
        if (peer === pc) peer.virtualoffIceDiagnostics.candidate("remote", entry.init.candidate);
      } catch (err) {
        if (peer !== pc) return;
        session.rejectedCandidates++;
        peer.virtualoffIceDiagnostics.event("candidate_error", { name: err.name });
        console.warn("[VIRTUALOFF Remote] Could not add ICE candidate", err.name);
      } finally {
        peer.virtualoffPendingCandidateAdds--;
      }
    });
  }
}

// Keep diagnostics useful before media arrives and after failure, without
// recording SDP, ICE/TURN credentials, device IDs, or candidate IP addresses.
function describeIceCandidate(candidate) {
  const fields = typeof candidate === "string" ? candidate.replace(/^a=/, "").split(/\s+/) : null;
  const address = fields ? fields[4] : candidate?.address;
  const type = fields ? fields[7] : candidate?.candidateType;
  const protocol = (fields ? fields[2] : candidate?.protocol)?.toLowerCase();
  return {
    type: ["host", "srflx", "prflx", "relay"].includes(type) ? type : "unknown",
    protocol: ["udp", "tcp"].includes(protocol) ? protocol : "unknown",
    family: !address ? "unknown" : address.endsWith(".local") ? "mdns" : address.includes(":") ? "ipv6" : "ipv4",
    relay_protocol: candidate?.relayProtocol,
  };
}

function selectedIcePair(stats) {
  let pair = null;
  stats.forEach(report => {
    if (report.type === "transport" && report.selectedCandidatePairId)
      pair = stats.get(report.selectedCandidatePairId) || pair;
  });
  if (pair) return pair;
  const nominated = [];
  stats.forEach(report => {
    if (report.type !== "candidate-pair" || report.state !== "succeeded") return;
    if (report.selected) pair = report;
    if (report.nominated) nominated.push(report);
  });
  return pair || (nominated.length === 1 ? nominated[0] : null);
}

function selectedRoute(local, remote) {
  if (local?.candidateType === "relay" || remote?.candidateType === "relay") return "relay";
  const directTypes = ["host", "srflx", "prflx"];
  return directTypes.includes(local?.candidateType) && directTypes.includes(remote?.candidateType)
    ? "direct" : "unknown";
}

class BrowserIceDiagnostics {
  constructor(peer) {
    this.peer = peer;
    this.session = peer.virtualoffSession;
    this.startedAt = Date.now();
    this.state = {
      version: 1, attempt: this.session.id, generation: this.session.generation,
      started_at: new Date(this.startedAt).toISOString(), elapsed_ms: 0,
      route: "unknown", first_route: null, route_at_30s: null,
      local_candidates: [], remote_candidates: [], candidate_pairs: [], events: [],
    };
    window.VirtualoffIceDiagnostics = this.state;
    this.event("created");
    for (const event of ["icegatheringstatechange", "signalingstatechange", "connectionstatechange"]) {
      peer.addEventListener(event, () => {
        if (peer === pc) this.event(event);
      });
    }
    peer.addEventListener("icecandidateerror", event => {
      if (peer !== pc) return;
      this.event("server_error", { code: event.errorCode,
        scheme: /^(stuns?|turns?):/.exec(event.url || "")?.[1] });
    });
  }

  event(type, detail = {}) {
    this.state.elapsed_ms = Date.now() - this.startedAt;
    this.state.ice_state = this.peer.iceConnectionState;
    this.state.gathering_state = this.peer.iceGatheringState;
    this.state.connection_state = this.peer.connectionState;
    this.state.signaling_state = this.peer.signalingState;
    this.state.pending_candidates = this.session.pendingCandidates.length;
    this.state.rejected_candidates = this.session.rejectedCandidates;
    this.state.events.push({ at_ms: this.state.elapsed_ms, type, ...detail,
      ice_state: this.state.ice_state, gathering_state: this.state.gathering_state });
    if (this.state.events.length > 128) this.state.events.shift();
  }

  candidate(side, candidate) {
    if (!candidate) return this.event(`${side}_gathering_complete`);
    const summary = { at_ms: Date.now() - this.startedAt, ...describeIceCandidate(candidate) };
    const list = this.state[`${side}_candidates`];
    if (list.length < 128) list.push(summary);
    const key = `first_${side}_${summary.type}_ms`;
    if (this.state[key] === undefined) this.state[key] = summary.at_ms;
  }

  sample(stats, pair) {
    const local = pair && stats.get(pair.localCandidateId);
    const remote = pair && stats.get(pair.remoteCandidateId);
    const route = selectedRoute(local, remote);
    if (this.peer === pc && this.peer.virtualoffRouteGeneration && isLoggedIn &&
        route !== "unknown" && this.reportedRoute !== route &&
        sendSignaling({type: "session_route", transmission_id: this.session.transmissionId,
          remote_user_id: this.session.transmissionId, route_generation: this.peer.virtualoffRouteGeneration,
          route}, {label: "session_route", suppressWarning: true})) {
      this.reportedRoute = route;
    }
    this.state.elapsed_ms = Date.now() - this.startedAt;
    this.state.pending_candidates = this.session.pendingCandidates.length;
    this.state.rejected_candidates = this.session.rejectedCandidates;
    if (this.state.route !== route) {
      this.state.route = route;
      this.event("route", { route });
    }
    if (route !== "unknown" && !this.state.first_route) {
      this.state.first_route = route;
      this.state.first_route_ms = this.state.elapsed_ms;
    }
    if (this.state.elapsed_ms >= 30000 && this.state.route_at_30s === null)
      this.state.route_at_30s = route;
    const pairs = [];
    stats.forEach(report => {
      if (report.type !== "candidate-pair" || pairs.length >= 128) return;
      pairs.push({ state: report.state, nominated: report.nominated, selected: report === pair,
        local: describeIceCandidate(stats.get(report.localCandidateId)),
        remote: describeIceCandidate(stats.get(report.remoteCandidateId)),
        requests_sent: report.requestsSent, responses_received: report.responsesReceived,
        rtt_ms: Number.isFinite(report.currentRoundTripTime) ? Math.round(report.currentRoundTripTime * 1000) : undefined });
    });
    this.state.candidate_pairs = pairs;
  }
}

// The desktop/mobile wire format: quality 0/1/2, preference 0/1/2.
// Web defaults: 60 fps halves the wait for the next frame, and the balanced
// priority lowers resolution a little instead of freezing on a weak network.
const DEFAULT_VIDEO_SETTINGS = Object.freeze({ quality: 2, frame_rate: 60, preference: 2 });
const STANDARD_FRAME_RATES = Object.freeze([30, 60]);
const HIGH_REFRESH_FRAME_RATES = Object.freeze([...STANDARD_FRAME_RATES, 120, 144]);
class BrowserVideoSettings {
  constructor(peer) {
    this.peer = peer;
    this.channel = null;
    this.timer = null;
    this.closed = false;
    this.attempted = false;
    this.requestId = 0;
    this.requests = new Map();
    this.state = { status: "waiting", supported: false, frameRates: STANDARD_FRAME_RATES,
      selection: { ...DEFAULT_VIDEO_SETTINGS }, requested: null, applied: null };
  }

  notify() { window.VirtualoffSessionControls?.renderSettings(this.state); }

  bind(channel) {
    this.channel = channel;
    window.VirtualoffVideoSettings = this.state;
    this.notify();
    channel.addEventListener("open", () => this.requestInitialSettings());
    channel.addEventListener("close", () => {
      if (this.channel === channel) this.close();
    });
  }

  current(channel = this.channel) {
    return !this.closed && this.peer === pc && channel === this.channel &&
      control.dataChannel === channel;
  }

  requestInitialSettings() {
    if (!this.attempted) this.request(this.state.selection);
  }

  request(values = DEFAULT_VIDEO_SETTINGS) {
    if (!this.current() || !this.state.supported || this.channel.readyState !== "open" || !values ||
        !Number.isInteger(values.quality) || values.quality < 0 || values.quality > 2 ||
        !this.state.frameRates.includes(values.frame_rate) || !Number.isInteger(values.preference) ||
        values.preference < 0 || values.preference > 2) return false;
    this.attempted = true;
    this.requestId = (this.requestId + 1) >>> 0;
    const requested = { quality: values.quality, frame_rate: values.frame_rate,
      preference: values.preference, request_id: this.requestId };
    this.state.requested = requested;
    this.state.selection = { ...requested };
    this.state.status = "pending";
    this.clearTimer();
    this.requests.set(requested.request_id, requested);
    // Bound history while still accepting delayed acknowledgements of superseded requests.
    if (this.requests.size > 64) this.requests.delete(this.requests.keys().next().value);
    // Preserve the reliable input epoch barrier used by the native protocol.
    if (!control.send({ type: 11, video_settings: requested })) {
      this.requests.delete(requested.request_id);
      this.rollback("failed");
      return false;
    }
    this.timer = setTimeout(() => {
      this.timer = null;
      if (this.current() && this.requestId === requested.request_id &&
          this.state.status === "pending") this.rollback("timeout");
    }, 5000);
    this.notify();
    return true;
  }

  clearTimer() {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }

  rollback(status) {
    this.state.status = status;
    this.state.selection = { ...(this.state.applied || DEFAULT_VIDEO_SETTINGS) };
    this.notify();
  }

  receive(message) {
    if (message?.type === 3) {
      this.state.supported = message.host_info?.supports_video_settings === true;
      const frameRates = this.state.supported && message.host_info?.supports_high_frame_rate === true
        ? HIGH_REFRESH_FRAME_RATES : STANDARD_FRAME_RATES;
      if (this.state.frameRates !== frameRates && frameRates === STANDARD_FRAME_RATES) {
        this.clearTimer();
        this.requests.clear();
        this.attempted = false;
        this.state.requested = null;
        if (this.state.applied?.frame_rate > 60) this.state.applied = null;
        this.state.selection = { ...this.state.selection, frame_rate: Math.min(this.state.selection.frame_rate, 60) };
      }
      this.state.frameRates = frameRates;
      if (!this.state.supported) {
        this.clearTimer();
        this.requests.clear();
        this.attempted = false;
        this.rollback("unsupported");
      } else {
        this.requestInitialSettings();
        this.notify();
      }
    } else if (message?.type === 12 && this.state.supported) {
      const settings = message.video_settings;
      const requested = this.requests.get(settings?.request_id);
      if (!requested || typeof settings.accepted !== "boolean" ||
          !Object.entries(requested).every(([key, value]) => settings[key] === value)) return;
      this.requests.delete(settings.request_id);
      // Signed subtraction matches the native UInt32 sequence wrap rules.
      if (settings.accepted && (!this.state.applied ||
          ((settings.request_id - this.state.applied.request_id) | 0) >= 0)) {
        this.state.applied = { ...settings };
      }
      if (settings.request_id === this.requestId) {
        this.clearTimer();
        this.rollback(settings.accepted ? "applied" : "rejected");
      } else if (this.state.status !== "pending") {
        this.rollback(this.state.status);
      }
    }
  }

  close() {
    this.closed = true;
    this.clearTimer();
    this.requests.clear();
    if (window.VirtualoffVideoSettings === this.state) {
      window.VirtualoffVideoSettings = null;
      window.VirtualoffSessionControls?.renderSettings(null);
    }
  }
}

class BrowserQosSession {
  constructor(peer) {
    this.peer = peer;
    this.channel = null;
    this.timer = null;
    this.closed = false;
    this.busy = false;
    this.previous = new Map();
    this.sequence = 0;
    this.sender = null;
    this.frameDeadline = null;
    this.frameTimedOut = false;
    this.setAwaitingStream("Display1", 0);
  }

  setAwaitingStream(stream, displayIndex = null) {
    if (this.awaitingStream === stream && this.awaitingDisplay === displayIndex) return;
    // Learning the first track's actual ID must not extend the ICE deadline.
    if (this.awaitingDisplay !== displayIndex) {
      this.clearFrameDeadline();
      this.frameTimedOut = false;
    }
    this.awaitingDisplay = displayIndex;
    this.awaitingStream = stream;
    this.refreshDelay = 1000;
    this.nextRefresh = null;
    this.updateFrameWait();
  }

  clearFrameDeadline() {
    clearTimeout(this.frameDeadline);
    this.frameDeadline = null;
  }

  updateFrameWait() {
    if (this.closed || this.peer !== pc) return;
    const connected = ["connected", "completed"].includes(this.peer.iceConnectionState);
    if (!connected || !this.awaitingStream || document.hidden) {
      this.clearFrameDeadline();
    } else if (this.frameDeadline === null && !this.frameTimedOut) {
      this.frameDeadline = setTimeout(() => {
        this.frameDeadline = null;
        this.frameTimedOut = true;
        this.updateFrameWait();
      }, FIRST_FRAME_TIMEOUT_MS);
    }
    if (elements.retryVideo) elements.retryVideo.hidden = !(connected && this.awaitingStream && this.frameTimedOut);
    if (!connected) return;
    if (elements.connectingOverlay) elements.connectingOverlay.style.display = this.awaitingStream ? "flex" : "none";
    if (this.awaitingStream && elements.connectingMessageText) {
      elements.connectingMessageText.textContent = this.frameTimedOut ? uiText("video.noFrame") : uiText("video.waitingFrame");
    }
  }

  firstFrameRefresh() {
    if (!this.awaitingStream || document.hidden || this.channel?.readyState !== "open" ||
        this.channel.bufferedAmount > 4096 ||
        !["connected", "completed"].includes(this.peer.iceConnectionState)) return null;
    const now = signalingClock();
    if (this.nextRefresh === null) this.nextRefresh = now + this.refreshDelay;
    if (now < this.nextRefresh) return null;
    this.refreshDelay = Math.min(8000, this.refreshDelay * 2);
    this.nextRefresh = now + this.refreshDelay;
    return this.awaitingStream;
  }

  start() {
    if (this.closed || this.timer !== null || typeof this.peer.getStats !== "function") return;
    this.previous.clear();
    this.timer = setInterval(() => void this.sample(), 500);
    void this.sample();
  }

  attach(channel) {
    if (this.closed) return;
    this.channel = channel;
    const start = () => this.start();
    channel.addEventListener("open", start);
    channel.addEventListener("close", () => {
      if (this.channel === channel) {
        this.channel = null;
        this.sender = null;
      }
    });
    channel.addEventListener("message", ({ data }) => {
      if (this.closed || this.channel !== channel) return;
      if (typeof data !== "string" || data.length > 4096) return;
      try {
        const report = JSON.parse(data);
        if (report.type === "web_qos_status" && report.version === 1) this.sender = report;
      } catch (err) {}
    });
    if (channel.readyState === "open") start();
  }

  async sample() {
    if (this.busy || this.closed || this.peer !== pc) return;
    this.busy = true;
    try {
      const stats = await this.peer.getStats();
      if (this.closed || this.peer !== pc) return;
      const pair = selectedIcePair(stats);
      this.peer.virtualoffIceDiagnostics?.sample(stats, pair);
      const next = new Map();
      let packets = 0, lost = 0, jitterMs = 0, decodeMs = 0, fps = 0;
      let frozen = false, sampled = false, rttMs = 0;
      let receivedBps = 0;
      let width = 0, height = 0;
      const displayedTrack = elements.video?.srcObject?.getVideoTracks?.()[0]?.id;
      stats.forEach((report) => {
        if (report.type !== "inbound-rtp" ||
            (report.kind || report.mediaType) !== "video") return;
        const previous = this.previous.get(report.id);
        const current = { report, lastDecoded: previous?.lastDecoded ?? report.timestamp };
        next.set(report.id, current);
        if (!previous) return;
        const prev = previous.report;
        const elapsed = (report.timestamp - prev.timestamp) / 1000;
        const delta = (key) => Number.isFinite(report[key]) && Number.isFinite(prev[key]) &&
          report[key] >= prev[key] ? report[key] - prev[key] : 0;
        // Counters reset on a new SSRC/decoder; never mix across epochs.
        if (!(elapsed > 0 && elapsed <= 5) ||
            report.packetsReceived < prev.packetsReceived ||
            report.framesDecoded < prev.framesDecoded) {
          current.lastDecoded = report.timestamp;
          return;
        }
        sampled = true;
        const received = delta("packetsReceived"), missing = delta("packetsLost");
        packets += received + missing;
        lost += missing;
        receivedBps += delta("bytesReceived") * 8 / elapsed;
        // All tracks consume bandwidth, but an unselected display may not be
        // decoded by the browser. It must not be mistaken for a frozen screen.
        if (displayedTrack && report.trackIdentifier &&
            report.trackIdentifier !== displayedTrack) return;
        width = report.frameWidth || width;
        height = report.frameHeight || height;
        const frames = delta("framesDecoded");
        if (frames) current.lastDecoded = report.timestamp;
        // freezeCount can increment after playback has already recovered.
        // Only report an ongoing stall while new media is actually arriving;
        // idle sources and paused/background reception are not decoder load.
        if (received > 0 &&
            report.timestamp - current.lastDecoded >= 1500) frozen = true;
        const emitted = delta("jitterBufferEmittedCount");
        if (emitted) jitterMs = Math.max(jitterMs, delta("jitterBufferDelay") * 1000 / emitted);
        if (frames) decodeMs = Math.max(decodeMs, delta("totalDecodeTime") * 1000 / frames);
        fps = Math.max(fps, frames / elapsed);
      });
      this.previous = next;
      if (Number.isFinite(pair?.currentRoundTripTime)) rttMs = Math.round(pair.currentRoundTripTime * 1000);
      const channel = this.channel;
      const refreshStream = this.firstFrameRefresh();
      if (!sampled && !refreshStream) return;
      const remote = pair ? stats.get(pair.remoteCandidateId) : null;
      const local = pair ? stats.get(pair.localCandidateId) : null;
      const route = selectedRoute(local, remote);
      // ICE's candidate protocol can be UDP even when TURN uses TCP/TLS.
      // Only the local relay candidate exposes that browser-to-TURN transport.
      const relayProtocol = local?.candidateType === "relay" ? local.relayProtocol : undefined;
      const report = { type: "web_qos", version: 1, sequence: ++this.sequence,
        packets, lost, rtt_ms: rttMs, jitter_ms: jitterMs,
        received_bps: Math.round(receivedBps),
        // Older hosts interpret frozen as a request to refresh every display.
        decode_ms: decodeMs, fps, frozen: this.awaitingStream ? Boolean(refreshStream) : frozen, width, height,
        ...(refreshStream ? { refresh_stream: refreshStream } : {}),
        route, relay_protocol: relayProtocol || "unknown" };
      // Local network diagnostics also work with hosts without the QoS extension.
      if (channel?.readyState === "open" && channel.bufferedAmount <= 4096) {
        try { channel.send(JSON.stringify(report)); } catch (err) {}
      }
      const diagnostics = { ...report, frozen,
        protocol: relayProtocol || local?.protocol,
        local_candidate_type: local?.candidateType, remote_candidate_type: remote?.candidateType,
        sender: this.sender, video_settings: this.peer.virtualoffVideoSettings?.state };
      window.VirtualoffStats = diagnostics;
      const label = document.getElementById("connection-quality");
      if (label) {
        label.hidden = false;
        const routeLabel = route === "relay"
          ? `${uiText("route.relay")}${relayProtocol ? "/" + relayProtocol.toUpperCase() : ""}`
          : route === "direct" ? uiText("route.direct") : uiText("route.pending");
        label.textContent = `${width && height ? `${width}×${height} · ` : ""}${Math.round(fps)} fps · ${rttMs} ms · ${routeLabel}`;
        label.title = uiText("quality.tooltip", { buffer: Math.round(jitterMs), decode: Math.round(decodeMs),
          rate: (receivedBps / 1000000).toFixed(2), loss: (packets ? lost / packets * 100 : 0).toFixed(1) });
      }
      window.VirtualoffSessionControls?.renderNetwork(diagnostics);
    } catch (err) {
      // Missing stats or a closing channel must not interrupt remote control.
    } finally {
      this.busy = false;
    }
  }

  close() {
    this.closed = true;
    this.clearFrameDeadline();
    if (elements.retryVideo) elements.retryVideo.hidden = true;
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
    this.channel = null;
    this.previous.clear();
    window.VirtualoffStats = null;
    window.VirtualoffSessionControls?.renderNetwork(null);
    const label = document.getElementById("connection-quality");
    if (label) label.hidden = true;
  }
}

const SignalingConnectionState = Object.freeze({
  connecting: "connecting",
  connected: "connected",
  reconnecting: "reconnecting",
  disconnected: "disconnected",
});
let signalingConnectionState = SignalingConnectionState.disconnected;
const RECONNECT_BASE_DELAY_MS = Math.max(
  500,
  Number(CONFIG.reconnectDelayMs) || 1000
);
const RECONNECT_MAX_DELAY_MS = Math.max(
  RECONNECT_BASE_DELAY_MS,
  Number(CONFIG.reconnectMaxDelayMs) || 30000
);
const RECONNECT_MAX_ATTEMPTS = Number.isFinite(Number(CONFIG.reconnectMaxAttempts))
  ? Math.max(1, Number(CONFIG.reconnectMaxAttempts))
  : 8;
const FIRST_FRAME_TIMEOUT_MS = 20000;
const CONNECTION_TIMEOUT_MS = Math.max(
  1000,
  Number(CONFIG.connectionTimeoutMs) || 20000
);
// Сколько пользователь ПК может решать «Разрешить / Отклонить» (таймер на сервере).
const CONSENT_WAIT_MS = 30000;
// Отказы по согласию пользователя ПК: причина от сервера → текст для инженера.
const CONSENT_FAILURES = new Map([
  ["consent_denied", "feedback.consentDenied"],
  ["consent_timeout", "feedback.consentTimeout"],
  ["consent_unsupported", "feedback.consentUnsupported"],
  ["consent_join_failed", "feedback.consentJoinFailed"],
]);
const ICE_DISCONNECTED_TIMEOUT_MS = Math.max(
  1000,
  Number(CONFIG.iceDisconnectedTimeoutMs) || 5000
);

function setAudioToggleVisible(visible) {
  if (!elements.audioToggleBtn) return;
  elements.audioToggleBtn.disabled = !visible;
}

function updateAudioToggleState() {
  if (!elements.audioToggleBtn || !elements.audio) return;

  const hasAudio = !!elements.audio.srcObject;
  setAudioToggleVisible(hasAudio);
  if (!hasAudio) return;

  const isPlaying = !elements.audio.paused && !elements.audio.muted;
  elements.audioToggleBtn.classList.toggle("audio-is-playing", isPlaying);
  const actionLabel = isPlaying ? uiText("audio.on") : uiText("audio.off");
  const label = document.getElementById("audio-toggle-label");
  if (label) label.textContent = actionLabel;
  elements.audioToggleBtn.setAttribute(
    "aria-label",
    isPlaying ? uiText("audio.mute") : uiText("audio.play")
  );
  elements.audioToggleBtn.setAttribute(
    "aria-pressed",
    isPlaying ? "false" : "true"
  );
}

async function tryPlayRemoteAudio() {
  if (!elements.audio?.srcObject) return false;

  elements.audio.muted = false;
  try {
    await elements.audio.play();
    updateAudioToggleState();
    return true;
  } catch (err) {
    updateAudioToggleState();
    console.warn("Remote audio playback requires user interaction:", err);
    return false;
  }
}

async function toggleRemoteAudio() {
  if (!elements.audio?.srcObject) return;

  const isPlaying = !elements.audio.paused && !elements.audio.muted;
  if (isPlaying) {
    elements.audio.muted = true;
    updateAudioToggleState();
    return;
  }

  await tryPlayRemoteAudio();
}

function isSignalingOpen() {
  return !!websocket && websocket.readyState === WebSocket.OPEN;
}

function sendSignaling(payload, options = {}) {
  const {
    label = "signaling",
    onFailure = null,
    suppressWarning = false,
  } = options;

  if (!isSignalingOpen()) {
    if (!suppressWarning) {
      console.warn(`[VIRTUALOFF Remote] Skip signaling send (${label}): socket not open`);
    }
    if (typeof onFailure === "function") {
      try {
        onFailure("not_open");
      } catch (callbackErr) {
        console.error("sendSignaling onFailure callback failed", callbackErr);
      }
    }
    return false;
  }
  try {
    websocket.send(
      typeof payload === "string" ? payload : JSON.stringify(payload)
    );
    return true;
  } catch (err) {
    console.error(`[VIRTUALOFF Remote] Failed signaling send (${label})`, err);
    if (typeof onFailure === "function") {
      try {
        onFailure("send_error", err);
      } catch (callbackErr) {
        console.error("sendSignaling onFailure callback failed", callbackErr);
      }
    }
    return false;
  }
}

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function getIceServers() {
  // A negotiated list is authoritative, including an intentionally empty list.
  // Its freshness is checked before creating the peer, not during an active call.
  if (connectionSession?.iceConfig) return connectionSession.iceConfig.iceServers;
  const configuredServers = Array.isArray(CONFIG.iceServers)
    ? CONFIG.iceServers.slice()
    : [];

  if (!dynamicTurnCredentials) return configuredServers;
  if (dynamicTurnCredentials.expiresAt <= Math.floor(Date.now() / 1000)) {
    dynamicTurnCredentials = null;
    return configuredServers;
  }

  configuredServers.push(dynamicTurnCredentials.iceServer);
  return configuredServers;
}

function applyDynamicTurnCredentials(message) {
  if (!Object.prototype.hasOwnProperty.call(message, "turn")) return false;
  if (!turnCredentials?.parseTurnCredentials) {
    console.error("[VIRTUALOFF Remote] TURN credential helper is unavailable");
    return false;
  }

  const parsed = turnCredentials.parseTurnCredentials(message.turn);
  if (!parsed) {
    console.warn("[VIRTUALOFF Remote] Ignore malformed or expired dynamic TURN credentials");
    return false;
  }

  dynamicTurnCredentials = parsed;

  // setConfiguration only affects subsequent candidate gathering/ICE restarts;
  // it does not interrupt an already established relay allocation.
  if (pc && pc.signalingState !== "closed") {
    try {
      pc.setConfiguration({ iceServers: getIceServers() });
    } catch (err) {
      console.warn("[VIRTUALOFF Remote] Failed to update active peer TURN configuration", err);
    }
  }

  return true;
}

function parseSignalingMessage(rawData) {
  let message;
  try {
    message = JSON.parse(rawData);
  } catch (err) {
    console.warn("Invalid signaling message JSON", err);
    return null;
  }

  if (!isPlainObject(message)) {
    console.warn("Invalid signaling message payload type");
    return null;
  }

  if (typeof message.type !== "string" || message.type.length === 0) {
    console.warn("Invalid signaling message type");
    return null;
  }

  return message;
}

function setConnectionFeedback(message = "", tone = "") {
  if (!elements.connectionFeedback) return;
  elements.connectionFeedback.textContent = message;
  if (tone) {
    elements.connectionFeedback.dataset.tone = tone;
  } else {
    delete elements.connectionFeedback.dataset.tone;
  }
}

function getNormalizedTransmissionId() {
  return elements.transmissionIdInput?.value.replace(/\s+/g, "") || "";
}

// Служебный пропуск для прямого подключения приходит из консоли (prefill.js)
// и уходит серверу целиком; пароль, введённый вручную, — 6 символов.
const DIRECT_PASS_PATTERN = /^invite:[2-9A-HJ-NP-Z]{8}$/;

function getNormalizedTransmissionPwd() {
  const value = elements.transmissionPwdInput?.value.trim() || "";
  return DIRECT_PASS_PATTERN.test(value) ? value : value.slice(0, 6);
}

function isTransmissionPwdValid() {
  const pwd = getNormalizedTransmissionPwd();
  return pwd.length === 6 || DIRECT_PASS_PATTERN.test(pwd);
}

function isConnectionFormValid() {
  return (
    getNormalizedTransmissionId().length > 0 &&
    isTransmissionPwdValid()
  );
}

function validateConnectionForm(showFeedback = true) {
  const hasTransmissionId = getNormalizedTransmissionId().length > 0;
  const hasValidPassword = isTransmissionPwdValid();

  elements.transmissionIdInput?.setAttribute(
    "aria-invalid",
    hasTransmissionId ? "false" : "true"
  );
  elements.transmissionPwdInput?.setAttribute(
    "aria-invalid",
    hasValidPassword ? "false" : "true"
  );

  if (showFeedback) {
    if (!hasTransmissionId) {
      setConnectionFeedback(uiText("feedback.enterId"), "error");
    } else if (!hasValidPassword) {
      setConnectionFeedback(uiText("feedback.enterPwd"), "error");
    }
  }

  return hasTransmissionId && hasValidPassword;
}

function clearConnectionFieldErrors() {
  elements.transmissionIdInput?.setAttribute("aria-invalid", "false");
  elements.transmissionPwdInput?.setAttribute("aria-invalid", "false");
}

function updateConnectAvailability() {
  const canConnect =
    signalingConnectionState === SignalingConnectionState.connected &&
    isLoggedIn &&
    isConnectionFormValid();
  enableConnectButton(canConnect);
  if (elements.connectBtn && !connectHintTimer) {
    elements.connectBtn.textContent = uiText("connect.button");
  }
}

function showConnectInitializingHint() {
  if (!elements.connectBtn) return;
  if (connectHintTimer) {
    clearTimeout(connectHintTimer);
  }
  elements.connectBtn.textContent = uiText("connect.initializing");
  elements.connectBtn.disabled = true;
  connectHintTimer = setTimeout(() => {
    connectHintTimer = null;
    updateConnectAvailability();
  }, 1500);
}

function setSignalingConnectionState(nextState) {
  signalingConnectionState = nextState;

  updateConnectAvailability();

  if (nextState === SignalingConnectionState.connecting) {
    setConnectionFeedback(uiText("feedback.serverConnecting"), "info");
  } else if (nextState === SignalingConnectionState.reconnecting) {
    setConnectionFeedback(uiText("feedback.serverReconnecting"), "info");
  } else if (nextState === SignalingConnectionState.disconnected) {
    setConnectionFeedback(uiText("feedback.serverUnreachable"), "error");
  } else if (!isLoggedIn) {
    setConnectionFeedback(uiText("feedback.initializing"), "info");
  }

  if (elements.retrySignalingBtn) {
    const showRetry =
      nextState === SignalingConnectionState.reconnecting ||
      nextState === SignalingConnectionState.disconnected;
    elements.retrySignalingBtn.style.display = showRetry ? "inline-block" : "none";
    elements.retrySignalingBtn.disabled = false;
  }
}

function connectSignaling(isReconnect = false) {
  stopHeartbeat();
  isLoggedIn = false;
  joinDeliveryEnabled = false;
  clientId = "000000";
  dynamicTurnCredentials = null;
  if (connectHintTimer) {
    clearTimeout(connectHintTimer);
    connectHintTimer = null;
  }

  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }

  const previousSocket = websocket;
  if (previousSocket) {
    websocket = null;
    try {
      previousSocket.close();
    } catch (err) {}
  }

  setSignalingConnectionState(
    isReconnect
      ? SignalingConnectionState.reconnecting
      : SignalingConnectionState.connecting
  );

  let socket;
  try {
    socket = new WebSocket(CONFIG.signalingUrl);
  } catch (err) {
    console.error("Failed to create signaling websocket", err);
    scheduleReconnect("socket_create_failed");
    return;
  }

  websocket = socket;

  socket.addEventListener("message", (event) => {
    if (socket !== websocket) return;
    if (typeof event.data !== "string") return;

    const message = parseSignalingMessage(event.data);
    if (!message) return;

    if (message.type === "pong") {
      if (verificationTimer !== null && message.nonce === String(verificationId)) {
        clearTimeout(verificationTimer);
        verificationTimer = null;
      }
      lastPongAt = Date.now();
      return;
    }

    handleSignalingMessage(message);
  });

  socket.addEventListener("open", () => {
    if (socket !== websocket) return;
    setSignalingConnectionState(SignalingConnectionState.connected);
    sendLogin();
    startHeartbeat();
  });

  socket.addEventListener("close", () => {
    if (socket !== websocket) return;
    websocket = null;
    stopHeartbeat();
    scheduleReconnect("socket_closed");
  });

  socket.addEventListener("error", () => {
    if (socket !== websocket) return;
    scheduleReconnect("socket_error");
  });
}

function getNextReconnectDelayMs(nextAttempt) {
  return Math.min(
    RECONNECT_MAX_DELAY_MS,
    RECONNECT_BASE_DELAY_MS * Math.pow(2, Math.max(0, nextAttempt - 1))
  );
}

function scheduleReconnect(reason = "unknown") {
  if (reconnectTimer || loginRejected) return;

  stopHeartbeat();

  if (reconnectAttempt >= RECONNECT_MAX_ATTEMPTS) {
    setSignalingConnectionState(SignalingConnectionState.disconnected);
    return;
  }

  const nextAttempt = reconnectAttempt + 1;
  const baseDelay = Math.max(retryAfterMs, getNextReconnectDelayMs(nextAttempt));
  retryAfterMs = 0;
  const delayMs = Math.round(baseDelay * (1 + Math.random() * 0.25));
  setSignalingConnectionState(SignalingConnectionState.reconnecting);

  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    reconnectAttempt = nextAttempt;
    connectSignaling(true);
  }, delayMs);
}

function triggerReconnect(reason) {
  scheduleReconnect(reason);
  const socket = websocket;
  if (!socket) return;
  if (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING) {
    try {
      socket.close();
    } catch (err) {}
  }
}

function retrySignalingNow() {
  loginRejected = false;
  reconnectAttempt = 0;
  connectSignaling(true);
}

function clearConnectionTimeout() {
  if (!connectionTimeoutTimer) return;
  clearTimeout(connectionTimeoutTimer);
  connectionTimeoutTimer = null;
}

function startConnectionTimeout(timeoutMs = CONNECTION_TIMEOUT_MS) {
  clearConnectionTimeout();
  connectionTimeoutTimer = setTimeout(() => {
    connectionTimeoutTimer = null;
    failConnection(uiText("feedback.timeout"));
  }, timeoutMs);
}

function clearIceDisconnectedTimeout() {
  if (!iceDisconnectedTimer) return;
  clearTimeout(iceDisconnectedTimer);
  iceDisconnectedTimer = null;
}

function startIceDisconnectedTimeout(peer) {
  clearIceDisconnectedTimeout();
  iceDisconnectedTimer = setTimeout(() => {
    iceDisconnectedTimer = null;
    if (
      isConnectionSessionActive &&
      pc === peer &&
      peer.iceConnectionState === "disconnected"
    ) {
      failConnection(uiText("feedback.dropped"));
    }
  }, ICE_DISCONNECTED_TIMEOUT_MS);
}

function failConnection(message) {
  if (!isConnectionSessionActive) return;
  pc?.virtualoffIceDiagnostics?.event("failure");
  disconnect();
  setConnectionFeedback(message, "error");
}

function handleSignalingMessage(message) {
  if (!isPlainObject(message) || typeof message.type !== "string") {
    return;
  }
  if (["offer", "new_candidate_mid", "user_join_transmission"].includes(message.type) &&
      !isCurrentSessionMessage(message)) return;

  // login, user_join_transmission, and offer may all carry a freshly issued
  // credential. Applying it here guarantees offer handling sees it first.
  applyDynamicTurnCredentials(message);

  switch (message.type) {
    case "session_ticket":
      if (["transmission_id", "host_id", "guest_id", "token"].every(key =>
          typeof message[key] === "string") && message.token.length === 64 &&
          message.guest_id === clientId && connectionSession &&
          message.transmission_id === connectionSession.transmissionId) {
        sessionTicket = message;
      }
      break;
    case "session_resumed":
      break;
    case "login":
      if (message.status === "fail") {
        const transient = ["CREDENTIAL_SERVICE_BUSY", "CREDENTIAL_RATE_LIMITED", "AUTHENTICATION_THROTTLED"].includes(message.error_code);
        if (transient) {
          retryAfterMs = Math.min(900, Math.max(1, Number(message.retry_after) || 1)) * 1000;
          triggerReconnect("login_busy");
          setConnectionFeedback(uiText("feedback.serverBusyRetry"), "info");
        } else {
          loginRejected = true;
          stopHeartbeat();
          websocket?.close();
          setSignalingConnectionState(SignalingConnectionState.disconnected);
          setConnectionFeedback(uiText("feedback.loginRejected"), "error");
        }
        break;
      }
      if (typeof message.user_id === "string" && message.user_id.trim().length > 0) {
        const nextClientId = message.user_id.trim().split("@")[0];
        if (!nextClientId) {
          console.warn("Invalid login message user_id");
          break;
        }
        clientId = nextClientId;
        if (message.user_id.includes("@")) loginIdentity = message.user_id.trim();
        isLoggedIn = true;
        reconnectAttempt = 0;
        joinDeliveryEnabled = message.join_delivery_version === 1;
        if (message.heartbeat_seconds === 20) {
          stopHeartbeat();
          serverHeartbeat = true; // Browser answers WS control Ping, including with a throttled JS timer.
        }
        if (!sessionTicket && pc?.virtualoffIceDiagnostics) pc.virtualoffIceDiagnostics.reportedRoute = null;
        reportSession();
        if (connectHintTimer) {
          clearTimeout(connectHintTimer);
          connectHintTimer = null;
        }
        updateConnectAvailability();
        setConnectionFeedback();
      } else {
        console.warn("Invalid login message: missing user_id");
      }
      break;
    case "join_delivery":
      if (!isCurrentSessionMessage(message) || message.request_id !== String(connectionSession.id)) break;
      if (message.status === "waiting_consent") {
        // Пользователь ПК решает до 30 с: не обрываем вход раньше сервера.
        startConnectionTimeout(CONSENT_WAIT_MS + CONNECTION_TIMEOUT_MS);
        setConnectionFeedback(uiText("feedback.waitingConsent"), "info");
      }
      if (elements.connectingMessageText)
        elements.connectingMessageText.textContent = message.status === "checking"
          ? uiText("feedback.peerConfirming")
          : message.status === "waiting_consent" ? uiText("feedback.waitingConsent") : uiText("feedback.peerAccepted");
      break;
    // Правила сеанса от сервера соединения (docs/specs/2026-12-24-session-plaque.md).
    case "session_policy":
      if (!isConnectionSessionActive || !isCurrentSessionMessage(message) ||
          typeof message.files !== "boolean" || typeof message.enforced !== "boolean") break;
      window.VirtualoffSessionNotice = {
        files: message.files, enforced: message.enforced, interrupted: false };
      break;
    case "session_interrupted":
      if (!isConnectionSessionActive || !isCurrentSessionMessage(message)) break;
      failConnection(uiText("feedback.interrupted"));
      window.VirtualoffSessionNotice = { ...window.VirtualoffSessionNotice, interrupted: true };
      break;
    case "user_join_transmission":
      if (message.request_id !== undefined && message.request_id !== String(connectionSession?.id)) break;
      // Handle join transmission response
      if (message.status === "failed") {
        let errorMessage = uiText("feedback.failed");
        if (message.error_code === "REMOTE_UNRESPONSIVE") {
          errorMessage = uiText("feedback.peerNoResponse");
        } else if (message.error_code === "CREDENTIAL_SERVICE_BUSY" || message.error_code === "AUTHENTICATION_THROTTLED") {
          errorMessage = uiText("feedback.serviceBusy");
        } else if (message.reason === "No such transmission id") {
          errorMessage = uiText("feedback.noDevice");
        } else if (message.reason === "Incorrect password") {
          errorMessage = uiText("feedback.wrongPassword");
        } else if (CONSENT_FAILURES.has(message.reason)) {
          errorMessage = uiText(CONSENT_FAILURES.get(message.reason));
        }
        failConnection(errorMessage);
      }
      break;
    case "offer":
      if (!isConnectionSessionActive) return;
      if (typeof message.sdp !== "string" || message.sdp.length === 0) {
        console.warn("Invalid offer message: missing sdp");
        failConnection(uiText("feedback.failed"));
        break;
      }
      connectionSession.iceConfig = null;
      if (Object.prototype.hasOwnProperty.call(message, "ice")) {
        const config = turnCredentials?.parseIceConfiguration?.(message.ice);
        if (!config) {
          failConnection(uiText("feedback.invalidConfig"));
          break;
        }
        connectionSession.iceConfig = config;
      }
      try {
        handleOffer({ type: "offer", sdp: message.sdp }, message.route_generation);
      } catch (err) {
        console.error("Failed to create peer connection", err.name);
        failConnection(uiText("feedback.checkConfig"));
      }
      break;
    case "turn_credentials":
      if (message.status !== "success") {
        console.warn(
          "[VIRTUALOFF Remote] Failed to refresh dynamic TURN credentials:",
          message.reason || "Unknown error"
        );
      }
      break;
    case "new_candidate_mid":
      receiveRemoteIceCandidate(message);
      break;
    default:
      break;
  }
}

function startHeartbeat() {
  stopHeartbeat();
  lastPongAt = Date.now();
  heartbeatTimer = setInterval(() => {
    sendSignaling(
      { type: "ping", ts: Date.now() },
      {
        label: "ping",
        suppressWarning: true,
        onFailure: () => {
          triggerReconnect("ping_send_failed");
        },
      }
    );
    if (Date.now() - lastPongAt > CONFIG.heartbeatTimeoutMs) {
      triggerReconnect("heartbeat_timeout");
    }
  }, CONFIG.heartbeatIntervalMs);
}

function stopHeartbeat() {
  serverHeartbeat = false;
  clearTimeout(verificationTimer);
  verificationTimer = null;
  if (!heartbeatTimer) return;
  clearInterval(heartbeatTimer);
  heartbeatTimer = null;
}

function sendLogin() {
  sendSignaling(
    { type: "login", user_id: loginIdentity || CONFIG.clientTag, session_resume_version: 1, heartbeat_version: 1, heartbeat_profile: "web", join_delivery_version: 1 },
    {
      label: "login",
      onFailure: () => {
        triggerReconnect("login_send_failed");
      },
    }
  );
}

connectSignaling(false);

function handleOffer(offer, routeGeneration) {
  const remoteUfrags = iceUfrags(offer.sdp);
  if (pc) {
    for (const ufrag of pc.virtualoffRemoteUfrags) {
      if (!remoteUfrags.has(ufrag)) connectionSession.retiredUfrags.add(ufrag);
    }
    while (connectionSession.retiredUfrags.size > 64)
      connectionSession.retiredUfrags.delete(connectionSession.retiredUfrags.values().next().value);
    // Untagged candidates from a previous peer cannot safely cross generations.
    connectionSession.pendingCandidates = connectionSession.pendingCandidates.filter(entry =>
      entry.init.usernameFragment && !connectionSession.retiredUfrags.has(entry.init.usernameFragment));
    teardownPeerConnection();
    trackIndex = 0;
    trackMap.clear();
    if (elements.displaySelect) {
      elements.displaySelect.replaceChildren(Object.assign(document.createElement("option"), { value: "", selected: true, textContent: uiText("display.waiting") }));
    }
  }
  const peer = createPeerConnection();
  pc = peer;
  peer.virtualoffRouteGeneration = typeof routeGeneration === "string" && /^[0-9a-f]{32}$/.test(routeGeneration)
    ? routeGeneration : null;
  peer.virtualoffRemoteUfrags = remoteUfrags;
  peer.virtualoffQos.start();
  peer.setRemoteDescription(offer)
    .then(() => {
      if (!isConnectionSessionActive || peer !== pc) return;
      peer.virtualoffRemoteDescriptionReady = true;
      peer.virtualoffIceDiagnostics.event("remote_description");
      flushRemoteIceCandidates(peer);
      return sendAnswer(peer);
    })
    .catch((err) => {
      if (!isConnectionSessionActive || peer !== pc) return;
      console.error("Failed to handle offer", err);
      failConnection(uiText("feedback.failed"));
    });
}

function createPeerConnection() {
  const config = {
    iceServers: getIceServers(),
    iceTransportPolicy: "all",
  };

  const peer = new RTCPeerConnection(config);
  peer.virtualoffSession = connectionSession;
  connectionSession.generation++;
  peer.virtualoffRemoteUfrags = new Set();
  peer.virtualoffCandidateKeys = new Set();
  peer.virtualoffCandidateChain = Promise.resolve();
  peer.virtualoffPendingCandidateAdds = 0;
  peer.virtualoffRemoteDescriptionReady = false;
  peer.virtualoffIceDiagnostics = new BrowserIceDiagnostics(peer);
  peer.virtualoffVideoSettings = new BrowserVideoSettings(peer);
  peer.virtualoffDisplayResolutions = createDisplayResolutionSession(peer);
  peer.virtualoffFiles = window.VirtualoffFileTransferSession
    ? new window.VirtualoffFileTransferSession(peer) : null;
  peer.virtualoffClipboard = window.VirtualoffClipboardSession
    ? new window.VirtualoffClipboardSession(peer) : null;
  const qos = new BrowserQosSession(peer);
  peer.virtualoffQos = qos;

  peer.addEventListener("iceconnectionstatechange", () => {
    if (peer !== pc) return;
    const state = peer.iceConnectionState;
    peer.virtualoffIceDiagnostics.event("iceconnectionstatechange");
    void qos.sample();
    // Update status LED: connected when ICE state is "connected"
    const isConnected = state === "connected" || state === "completed";
    qos.updateFrameWait();
    updateStatusLed(elements.connectionStatusLed, isConnected, true);
    updateStatusLed(elements.connectedStatusLed, isConnected, false);
    
    if (state === "failed") {
      failConnection(uiText("feedback.checkNetwork"));
      return;
    }

    // Give transient disconnections a short recovery window.
    if (state === "disconnected") {
      if (elements.connectingOverlay && elements.connectingMessageText) {
        elements.connectingMessageText.textContent = uiText("video.recovering");
        elements.connectingOverlay.style.display = "flex";
      }
      startIceDisconnectedTimeout(peer);
    } else if (state === "connected" || state === "checking" || state === "completed") {
      if (state === "connected" || state === "completed") {
        clearConnectionTimeout();
        clearIceDisconnectedTimeout();
        reportSession();
      }
    }
  });
  const isConnected = peer.iceConnectionState === "connected";
  updateStatusLed(elements.connectionStatusLed, isConnected, true);
  updateStatusLed(elements.connectedStatusLed, isConnected, false);

  peer.onicecandidate = ({ candidate }) => {
    if (!isConnectionSessionActive || peer !== pc) return;
    peer.virtualoffIceDiagnostics.candidate("local", candidate?.candidate);
    // An empty candidate marks the end of a generation and is forwarded;
    // null only signals that all transports have finished gathering.
    if (!candidate) return;
    const session = peer.virtualoffSession;
    const ufrag = candidate.usernameFragment || iceUfrags(peer.localDescription?.sdp).values().next().value;
    sendSignaling(
      {
        type: "new_candidate_mid",
        transmission_id: session.transmissionId,
        user_id: session.userId,
        remote_user_id: session.transmissionId,
        candidate: candidate.candidate,
        mid: candidate.sdpMid,
        ...(Number.isInteger(candidate.sdpMLineIndex) ? { sdpMLineIndex: candidate.sdpMLineIndex } : {}),
        ...(ufrag ? { ufrag } : {}),
      },
      {
        label: "new_candidate_mid",
        onFailure: () => {
          triggerReconnect("candidate_send_failed");
        },
      }
    );
  };

  peer.ontrack = ({ track, receiver }) => {
    if (peer !== pc) return;
    if (track.kind === "video" && receiver && "jitterBufferTarget" in receiver) {
      // Show each frame as soon as it is decoded: interactive control needs
      // the freshest picture more than perfectly even motion.
      try { receiver.jitterBufferTarget = 0; } catch (err) {}
    }
    // Handle audio tracks
    if (track.kind === "audio" && elements.audio) {
      if (!elements.audio.srcObject) {
        // Keep the audio element audio-only even when the remote stream also
        // contains video tracks.
        elements.audio.srcObject = new MediaStream([track]);
        elements.audio.autoplay = true;
      } else {
        // Additional audio track: add to existing stream
        const hasTrack = elements.audio.srcObject
          .getAudioTracks()
          .some((audioTrack) => audioTrack.id === track.id);
        if (!hasTrack) {
          elements.audio.srcObject.addTrack(track);
        }
      }
      updateAudioToggleState();
      void tryPlayRemoteAudio();
      return;
    }
    
    // Handle video tracks
    if (track.kind !== "video" || !elements.video) return;
    
    // Use track index as display_id (0, 1, 2, ...)
    const currentIndex = trackIndex;
    trackIndex++;
    
    // Store track in map
    trackMap.set(currentIndex, track);
    
    if (!elements.video.srcObject) {
      // First track: create new stream
      elements.video.srcObject = new MediaStream([track]);
      elements.video.muted = true;
      elements.video.setAttribute("playsinline", "true");
      elements.video.setAttribute("webkit-playsinline", "true");
      elements.video.setAttribute("x5-video-player-type", "h5");
      elements.video.setAttribute("x5-video-player-fullscreen", "true");
      elements.video.autoplay = true;
      
      // Wait for first frame to be decoded before hiding connecting overlay
      waitForDisplayFrame(peer, track, currentIndex);
    }

    if (!elements.displaySelect) return;
    
    // Remove placeholder option "候选画面 ID..." when first track arrives
    if (currentIndex === 0) {
      const placeholderOption = Array.from(elements.displaySelect.options).find(
        (opt) => opt.value === ""
      );
      if (placeholderOption) {
        placeholderOption.remove();
      }
    }
    
    // Check if option with this index already exists
    const existingOption = Array.from(elements.displaySelect.options).find(
      (opt) => opt.value === String(currentIndex)
    );
    if (!existingOption) {
      const option = document.createElement("option");
      option.value = String(currentIndex);
      option.textContent = track.id || `Display ${currentIndex}`;
      elements.displaySelect.appendChild(option);
    }
    // Only set default value for the first track (index 0)
    // Don't auto-switch when additional tracks arrive
    if (currentIndex === 0 && !elements.displaySelect.value) {
      elements.displaySelect.value = String(currentIndex);
    }
    peer.virtualoffDisplayResolutions?.notify();
  };

  peer.ondatachannel = (event) => {
    if (peer !== pc) return;
    const channel = event.channel;
    if (peer.virtualoffFiles?.attach(channel)) return;
    if (peer.virtualoffClipboard?.attach(channel)) return;
    if (channel.label === "virtualoff-qos-v1") {
      qos.attach(channel);
      return;
    }
    if (channel.label === "cursor_image") {
      control.attachCursorImageChannel?.(channel);
      return;
    }
    if (channel.label === "virtualoff-input-v1") {
      const attach = () => {
        if (peer === pc) control.setMotionChannel?.(channel);
      };
      channel.addEventListener("open", attach);
      channel.addEventListener("close", () => {
        if (peer === pc && control.motionChannel === channel) control.setMotionChannel?.(null);
      });
      if (channel.readyState === "open") attach();
      return;
    }
    if (channel.label !== "ping-pong" && channel.label !== "data-stream") return;
    control.setDataChannel(channel);
    bindDataChannel(channel, peer);
  };

  return peer;
}

function createDisplayResolutionSession(peer) {
  return window.VirtualoffDisplayResolutionSession ? new window.VirtualoffDisplayResolutionSession({
    server: peer.virtualoffSession.signalingUrl, remoteId: peer.virtualoffSession.transmissionId,
    isCurrent: channel => peer === pc && peer.virtualoffSession === connectionSession &&
      isConnectionSessionActive && control.dataChannel === channel,
    send: action => control.send(action),
    onchange: resolutions => {
      if (resolutions.closed) {
        if (window.VirtualoffDisplayResolutions !== resolutions) return;
        window.VirtualoffDisplayResolutions = null;
      } else {
        if (peer !== pc || !resolutions.current()) return;
        window.VirtualoffDisplayResolutions = resolutions;
      }
      window.VirtualoffSessionControls?.renderResolutions(window.VirtualoffDisplayResolutions);
    },
  }) : null;
}

function bindDataChannel(channel, peer) {
  // A new control channel may belong to another PC: forget privacy/drawing state.
  window.VirtualoffSessionTools?.reset();
  if (peer.virtualoffDisplayResolutions?.channel && peer.virtualoffDisplayResolutions.channel !== channel) {
    peer.virtualoffDisplayResolutions.close();
    peer.virtualoffDisplayResolutions = createDisplayResolutionSession(peer);
  }
  // Startup preferences must precede the file browser's host-info advertisement.
  peer.virtualoffDisplayResolutions?.bind(channel);
  if (peer.virtualoffVideoSettings.channel && peer.virtualoffVideoSettings.channel !== channel) {
    peer.virtualoffVideoSettings.close();
    peer.virtualoffVideoSettings = new BrowserVideoSettings(peer);
  }
  channel.binaryType = "arraybuffer";
  channel.addEventListener("message", async ({ data }) => {
    if (peer !== pc || channel !== control.dataChannel) return;
    try {
      if (data instanceof ArrayBuffer) data = new TextDecoder().decode(data);
      else if (typeof data?.text === "function") data = await data.text();
      if (peer !== pc || channel !== control.dataChannel || typeof data !== "string" || data.length > 65536) return;
      const message = JSON.parse(data);
      if (message?.type === 8) control.receiveCursorState(message.cursor_state);
      else if (window.VirtualoffSessionTools?.receive(message)) { /* privacy, service, drawing */ }
      else peer.virtualoffVideoSettings.receive(message);
    } catch (_) { /* Ignore unrelated or malformed control messages. */ }
  });
  peer.virtualoffVideoSettings.bind(channel);
  peer.virtualoffFiles?.browser?.bind(channel);
  let advertised = false;
  const opened = () => {
    if (peer !== pc || control.dataChannel !== channel) return;
    enableDataChannelUi(true);
    peer.virtualoffQos.start();
    // File support is determined by the registered channels, independently of QoS.
    peer.virtualoffFiles?.probe();
    peer.virtualoffClipboard?.probe();
    // Only probe hosts that advertise support in the channel's DCEP metadata.
    // Legacy hosts parse control messages as numeric action types and would
    // log an error for an unsolicited web_qos_hello.
    if (!advertised && channel.protocol === "virtualoff-control-v1") {
      try {
        channel.send(JSON.stringify({ type: "web_qos_hello", version: 1 }));
        advertised = true;
      } catch (err) {}
    }
  };
  channel.addEventListener("open", opened);
  if (channel.readyState === "open") opened();

  channel.addEventListener("close", () => {
    if (peer !== pc || control.dataChannel !== channel) return;
    enableDataChannelUi(false);
    control.setDataChannel(null);
    window.VirtualoffSessionTools?.reset();
  });

}

async function sendAnswer(peer) {
  const answer = await peer.createAnswer();
  if (!isConnectionSessionActive || peer !== pc) return;
  await peer.setLocalDescription(answer);
  if (!isConnectionSessionActive || peer !== pc) return;

  // Older desktops start gathering after receiving our answer. Send it now;
  // onicecandidate trickles candidates as they arrive, even if a STUN/TURN
  // server is slow or unreachable. The overall connection timeout still applies.
  const sent = sendSignaling(
    {
      type: "answer",
      transmission_id: peer.virtualoffSession.transmissionId,
      user_id: peer.virtualoffSession.userId,
      remote_user_id: peer.virtualoffSession.transmissionId,
      sdp: peer.localDescription.sdp,
    },
    {
      label: "answer",
      onFailure: () => {
        triggerReconnect("answer_send_failed");
      },
    }
  );
  if (!sent) {
    throw new Error("Failed to send answer");
  }
  peer.virtualoffIceDiagnostics.event("answer_sent");
}

function getTransmissionId() {
  const normalizedId = getNormalizedTransmissionId();
  if (elements.transmissionIdInput) {
    elements.transmissionIdInput.value = normalizedId;
  }
  return normalizedId;
}

function getTransmissionPwd() {
  return getNormalizedTransmissionPwd();
}

function sendJoinRequest() {
  return sendSignaling(
    {
      type: "join_transmission",
      ...(joinDeliveryEnabled ? { request_id: String(connectionSession.id) } : {}),
      user_id: clientId,
      transmission_id: `${getTransmissionId()}@${getTransmissionPwd()}`,
    },
    { label: "join_transmission" }
  );
}

function sendLeaveRequest() {
  return sendSignaling(
    {
      type: "user_leave_transmission",
      user_id: clientId,
      transmission_id: connectionSession?.transmissionId || getTransmissionId(),
    },
    {
      label: "user_leave_transmission",
      suppressWarning: true,
    }
  );
}

function connect() {
  if (!elements.connectBtn || !elements.disconnectBtn || !elements.media) return;
  if (isConnectionSessionActive) return;
  if (!validateConnectionForm()) {
    updateConnectAvailability();
    return;
  }
  if (!isSignalingOpen()) {
    showConnectInitializingHint();
    triggerReconnect("connect_without_signaling");
    return;
  }
  if (!isLoggedIn) {
    showConnectInitializingHint();
    return;
  }
  clearConnectionFieldErrors();
  setConnectionFeedback();
  connectionSession = {
    id: ++connectionAttempt, submittedAt: signalingClock(), transmissionId: getTransmissionId(), userId: clientId,
    signalingUrl: CONFIG.signalingUrl,
    generation: 0, pendingCandidates: [], retiredUfrags: new Set(), rejectedCandidates: 0,
  };
  window.VirtualoffIceDiagnostics = null;
  window.VirtualoffSessionNotice = null;
  isConnectionSessionActive = true;
  elements.connectBtn.style.display = "none";
  elements.disconnectBtn.style.display = "inline-block";
  elements.media.style.display = "flex";
  // Hide connection overlay, show connected overlay
  if (elements.connectionOverlay) {
    elements.connectionOverlay.style.display = "none";
  }
  if (elements.connectedOverlay) {
    elements.connectedOverlay.style.display = "block";
    window.VirtualoffSessionControls?.start(connectionSession.signalingUrl, connectionSession.transmissionId);
  }
  // Show connecting overlay
  if (elements.connectingOverlay) {
    elements.connectingOverlay.style.display = "flex";
  }
  // Reset connecting message text
  if (elements.connectingMessageText) {
    elements.connectingMessageText.textContent = uiText("video.connecting");
  }
  verifySignaling();
  if (!sendJoinRequest()) {
    triggerReconnect("join_send_failed");
    failConnection(uiText("feedback.serverLost"));
    return;
  }
  startConnectionTimeout();
}

function disconnect() {
  if (!elements.connectBtn || !elements.disconnectBtn || !elements.media) return;
  control?.setDataChannel(null);
  isConnectionSessionActive = false;
  reportSession();
  sessionTicket = null;
  clearConnectionTimeout();
  clearIceDisconnectedTimeout();
  setConnectionFeedback();
  elements.disconnectBtn.style.display = "none";
  elements.connectBtn.style.display = "inline-block";
  elements.media.style.display = "none";
  // Show connection overlay, hide connected overlay
  if (elements.connectionOverlay) {
    elements.connectionOverlay.style.display = "flex";
  }
  if (elements.connectedOverlay) {
    elements.connectedOverlay.style.display = "none";
  }
  // Hide connecting overlay
  if (elements.connectingOverlay) {
    elements.connectingOverlay.style.display = "none";
  }
  window.VirtualoffSessionControls?.stop();

  if (!sendLeaveRequest()) {
    console.warn("[VIRTUALOFF Remote] Skip leave_transmission: signaling unavailable during disconnect");
  }
  teardownPeerConnection();
  connectionSession = null;
  enableDataChannelUi(false);
  // Reset track index and clear display select options
  trackIndex = 0;
  trackMap.clear();
  if (elements.displaySelect) {
    elements.displaySelect.replaceChildren(Object.assign(document.createElement("option"), { value: "", selected: true, textContent: uiText("display.waiting") }));
  }
  // Reset status LEDs and hide indicator
  updateStatusLed(elements.connectionStatusLed, false, true);
  updateStatusLed(elements.connectedStatusLed, false, false);
  updateConnectAvailability();
}

function waitForDisplayFrame(peer, track, index) {
  const video = elements.video;
  if (!peer || peer !== pc || !video) return;
  peer.cancelFrameWait?.();
  const session = connectionSession;
  const stream = track.id || `Display${index + 1}`;
  peer.virtualoffQos.setAwaitingStream(stream, index);
  let callbackId = null;
  const cancel = () => {
    if (callbackId !== null) video.cancelVideoFrameCallback?.(callbackId);
    video.removeEventListener("loadeddata", ready);
    video.removeEventListener("canplay", ready);
    peer.cancelFrameWait = null;
  };
  const ready = () => {
    if (peer !== pc || peer.cancelFrameWait !== cancel || !session ||
        session !== connectionSession || !isConnectionSessionActive) return;
    cancel();
    peer.virtualoffQos.setAwaitingStream(null);
    window.VirtualoffSessionControls?.setVideoReady();
    if (session.firstFrame) return;
    session.firstFrame = true;
    if (joinDeliveryEnabled) sendSignaling({ type: "join_first_frame",
      transmission_id: session.transmissionId, request_id: String(session.id),
      elapsed_ms: Math.max(0, Math.round(signalingClock() - session.submittedAt)) },
      { label: "join_first_frame", suppressWarning: true });
  };
  peer.cancelFrameWait = cancel;
  if (video.requestVideoFrameCallback) callbackId = video.requestVideoFrameCallback(ready);
  else {
    video.addEventListener("loadeddata", ready);
    video.addEventListener("canplay", ready);
  }
}

function teardownPeerConnection() {
  if (!pc) return;

  pc.cancelFrameWait?.();
  pc.virtualoffIceDiagnostics?.event("closed");
  setAudioToggleVisible(false);
  pc.virtualoffQos?.close();
  pc.virtualoffVideoSettings?.close();
  pc.virtualoffDisplayResolutions?.close();
  pc.virtualoffFiles?.close();
  pc.virtualoffClipboard?.close();
  control.setDataChannel(null);

  try {
    pc.getSenders().forEach((sender) => sender.track?.stop?.());
  } catch (err) {}

  pc.close();
  pc = null;

  if (elements.video?.srcObject) {
    elements.video.srcObject.getTracks().forEach((track) => track.stop());
    elements.video.srcObject = null;
  }
  
  if (elements.audio?.srcObject) {
    elements.audio.srcObject.getTracks().forEach((track) => track.stop());
    elements.audio.srcObject = null;
  }
}

// Update status LED indicator
function updateStatusLed(ledElement, isConnected, showIndicator = true) {
  if (!ledElement) return;
  if (isConnected) {
    ledElement.classList.remove("status-led-off");
    ledElement.classList.add("status-led-on");
    // 显示指示灯容器
    if (showIndicator && elements.connectionStatusIndicator) {
      elements.connectionStatusIndicator.style.display = "flex";
    }
  } else {
    ledElement.classList.remove("status-led-on");
    ledElement.classList.add("status-led-off");
    // 隐藏指示灯容器（未连接时）
    if (showIndicator && elements.connectionStatusIndicator) {
      elements.connectionStatusIndicator.style.display = "none";
    }
  }
}


function enableConnectButton(enabled) {
  if (!elements.connectBtn) return;
  elements.connectBtn.disabled = !enabled;
}

function enableDataChannelUi(enabled) {
  window.VirtualoffSessionControls?.setConnected(enabled);
  if (elements.displaySelect) {
    elements.displaySelect.disabled = !enabled;
  }
}

function setDisplayId() {
  if (!elements.displaySelect) return;
  const raw = elements.displaySelect.value.trim();
  if (!raw) {
    // 如果值为空，不发送（保持原有行为）
    return;
  }
  const parsed = parseInt(raw, 10);
  // 检查解析结果：如果解析失败（NaN）或者不是有效数字，不发送
  if (isNaN(parsed) || !Number.isFinite(parsed)) {
    console.warn("setDisplayId: Invalid display_id value:", raw);
    return;
  }
  
  // Switch video track to the selected display_id
  const selectedTrack = trackMap.get(parsed);
  if (selectedTrack && elements.video) {
    // Don't stop tracks - just replace the stream
    // Stopping tracks makes them unusable
    const newStream = new MediaStream([selectedTrack]);
    elements.video.srcObject = newStream;
    elements.video.muted = true;
    elements.video.setAttribute("playsinline", "true");
    elements.video.setAttribute("webkit-playsinline", "true");
    elements.video.setAttribute("x5-video-player-type", "h5");
    elements.video.setAttribute("x5-video-player-fullscreen", "true");
    elements.video.autoplay = true;
    waitForDisplayFrame(pc, selectedTrack, parsed);
  }
  
  control.sendDisplayId(parsed);
  pc?.virtualoffDisplayResolutions?.notify();
}


if (elements.connectionForm) {
  elements.connectionForm.addEventListener("submit", (event) => {
    event.preventDefault();
    connect();
  });
  elements.connectionForm.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" || event.isComposing) return;
    event.preventDefault();
    connect();
  });
}

if (elements.transmissionIdInput && elements.transmissionPwdInput) {
  const onConnectionInput = () => {
    clearConnectionFieldErrors();
    if (
      signalingConnectionState === SignalingConnectionState.connected &&
      isLoggedIn
    ) {
      setConnectionFeedback();
    }
    updateConnectAvailability();
  };
  elements.transmissionIdInput.addEventListener("input", onConnectionInput);
  elements.transmissionPwdInput.addEventListener("input", onConnectionInput);
  elements.transmissionIdInput.addEventListener("blur", () => {
    if (getNormalizedTransmissionId()) return;
    elements.transmissionIdInput.setAttribute("aria-invalid", "true");
    setConnectionFeedback(uiText("feedback.enterId"), "error");
  });
  elements.transmissionPwdInput.addEventListener("blur", () => {
    if (isTransmissionPwdValid()) return;
    elements.transmissionPwdInput.setAttribute("aria-invalid", "true");
    setConnectionFeedback(uiText("feedback.enterPwd"), "error");
  });
}

if (elements.disconnectBtn) {
  elements.disconnectBtn.addEventListener("click", disconnect);
}

elements.retryVideo?.addEventListener("click", () => {
  if (!pc?.virtualoffQos?.frameTimedOut || !isConnectionSessionActive) return;
  disconnect();
  connect();
});

if (elements.disconnectConnected) {
  elements.disconnectConnected.addEventListener("click", () =>
    window.VirtualoffSessionControls?.showPage("disconnect"));
}

if (elements.audioToggleBtn) {
  elements.audioToggleBtn.addEventListener("click", () => {
    void toggleRemoteAudio();
  });
}

if (elements.retrySignalingBtn) {
  elements.retrySignalingBtn.addEventListener("click", retrySignalingNow);
}

if (elements.displaySelect) {
  elements.displaySelect.addEventListener("change", setDisplayId);
}

// Session controls own the mobile-style floating orb and menu.
window.VirtualoffSession = {
  defaultVideoSettings: DEFAULT_VIDEO_SETTINGS,
  requestVideoSettings(values) { return pc?.virtualoffVideoSettings?.request(values) || false; },
  requestDisplayResolution(resolutions, displayId, displayKey, mode) {
    if (control.viewOnly || resolutions !== pc?.virtualoffDisplayResolutions ||
        elements.displaySelect?.value !== String(displayId)) return false;
    return resolutions?.request(displayId, displayKey, mode) || false;
  },
  disconnect,
};

window.connect = connect;
window.disconnect = disconnect;
window.setDisplayId = setDisplayId;

function isEditableTarget(target) {
  if (!target || typeof Element === "undefined" || !(target instanceof Element)) {
    return false;
  }
  return !!target.closest(
    "input, textarea, select, [contenteditable='true'], [contenteditable='']"
  );
}

function shouldGuardInteraction(event) {
  if (!CONFIG.interactionGuardEnabled) return false;
  const scope = String(CONFIG.interactionGuardScope || "video").toLowerCase();
  if (scope === "none") return false;

  const target = event?.target;
  if (!target || typeof Element === "undefined" || !(target instanceof Element)) {
    return false;
  }

  // Always keep editable fields usable for accessibility/password manager flows.
  if (isEditableTarget(target)) return false;

  if (scope === "global") return true;
  if (scope !== "video") return false;

  // Default: only guard interactions inside the remote video interaction area.
  if (elements.videoContainer && elements.videoContainer.contains(target)) {
    return true;
  }
  if (elements.video && elements.video.contains(target)) {
    return true;
  }
  return false;
}

document.addEventListener("copy", (event) => {
  if (!shouldGuardInteraction(event)) return;
  event.preventDefault();
  return false;
});

document.addEventListener("cut", (event) => {
  if (!shouldGuardInteraction(event)) return;
  event.preventDefault();
  return false;
});

document.addEventListener("paste", (event) => {
  if (pc?.virtualoffClipboard?.handlePaste(event)) return;
  if (!shouldGuardInteraction(event)) return;
  event.preventDefault();
  return false;
});

document.addEventListener("contextmenu", (event) => {
  if (!shouldGuardInteraction(event)) return;
  event.preventDefault();
  return false;
});

document.addEventListener("selectstart", (event) => {
  if (!shouldGuardInteraction(event)) return;
  event.preventDefault();
  return false;
});

document.addEventListener("dragstart", (event) => {
  if (!shouldGuardInteraction(event)) return;
  event.preventDefault();
  return false;
});
