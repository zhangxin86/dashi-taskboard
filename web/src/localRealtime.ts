import { getTaskboardRevision } from "./api";

const CHECK_MS = 2_000;
const OPEN_TIMEOUT_MS = 10_000;
const STALE_MS = 45_000; // The server sends a heartbeat every 20s.
const FALLBACK_MS = 15_000;

interface LocalStream {
  open: () => EventSource;
  eventNames: readonly string[];
  onEvent: (event: Event) => void;
  onConnected: () => void;
  onDisconnected: () => void;
  getLoadedRevision: () => number | undefined;
  catchUp: () => void;
}

export function watchLocalStream(board: LocalStream) {
  let source: EventSource | null = null;
  let lastTick = Date.now();
  let lastSignal = lastTick;
  let lastProbe = lastTick;
  let nextAttempt = 0;
  let backoff = CHECK_MS;
  let visible = true;
  let probe: AbortController | undefined;

  function disconnect() {
    if (!source) return;
    source.onopen = source.onerror = null;
    source.removeEventListener("heartbeat", heartbeat);
    for (const name of board.eventNames) source.removeEventListener(name, board.onEvent);
    source.close();
    source = null;
  }

  function failed() {
    // Own retries once an error is reported. Never run a native retry and a
    // replacement stream at the same time.
    disconnect();
    board.onDisconnected();
    nextAttempt = Date.now() + backoff;
    backoff = Math.min(30_000, backoff * 2);
  }

  function connect() {
    disconnect();
    lastTick = lastSignal = Date.now();
    source = board.open();
    for (const name of board.eventNames) source.addEventListener(name, board.onEvent);
    source.addEventListener("heartbeat", heartbeat);
    source.onopen = () => {
      lastSignal = Date.now();
      lastProbe = lastSignal;
      backoff = CHECK_MS;
      probe?.abort();
      board.onConnected();
    };
    source.onerror = failed;
  }

  function heartbeat(event: Event) {
    lastSignal = Date.now();
    // Heartbeats have no SSE id. lastEventId identifies the last mutation
    // delivered to this stream, including events for other projects.
    const { data, lastEventId } = event as MessageEvent<string>;
    const loaded = board.getLoadedRevision();
    if (loaded !== undefined && Number(data) > Math.max(loaded, Number(lastEventId))) {
      board.catchUp();
    }
  }

  async function checkRevision() {
    const since = board.getLoadedRevision();
    if (probe || since === undefined) return;
    lastProbe = Date.now();
    const controller = new AbortController();
    probe = controller;
    const timeout = window.setTimeout(() => controller.abort(), 4_000);
    try {
      const result = await getTaskboardRevision(since, controller.signal);
      if (!controller.signal.aborted && result.changed && board.getLoadedRevision() === since) {
        // On return from the sidebar an apparently open stream can be stale.
        if (source?.readyState === EventSource.OPEN) connect();
        else board.catchUp();
      }
    } catch {
      // Keep the last rendered revision until a read actually succeeds.
    } finally {
      window.clearTimeout(timeout);
      probe = undefined;
    }
  }

  function check(resume = false) {
    const now = Date.now();
    // Wall time advances across Mac sleep even when renderer timers stop.
    const woke = now - lastTick > OPEN_TIMEOUT_MS || now < lastTick;
    lastTick = now;
    const active = visible && !document.hidden;
    if ((woke && active) || (source?.readyState === EventSource.OPEN && now - lastSignal >= STALE_MS)) {
      connect();
      return;
    }
    if (source?.readyState === EventSource.CLOSED ||
        (source?.readyState === EventSource.CONNECTING && now - lastSignal >= OPEN_TIMEOUT_MS)) {
      failed();
    }
    if (!source && (resume || now >= nextAttempt)) connect();
    if (source?.readyState === EventSource.OPEN) {
      if (active && resume && now - lastProbe > 1_000) void checkRevision();
    } else if (active && now - lastProbe >= FALLBACK_MS) {
      void checkRevision();
    }
  }

  const resume = () => check(true);
  const online = () => {
    if (source?.readyState !== EventSource.CONNECTING || Date.now() - lastSignal > CHECK_MS) connect();
  };
  // The Codex sidebar can hide the iframe without a visibilitychange.
  const observer = new IntersectionObserver(([entry]) => {
    const returning = entry.isIntersecting && !visible;
    visible = entry.isIntersecting;
    if (returning) resume();
  });
  connect();
  observer.observe(document.documentElement);
  const timer = window.setInterval(check, CHECK_MS);
  document.addEventListener("visibilitychange", resume);
  window.addEventListener("pageshow", resume);
  window.addEventListener("focus", resume);
  window.addEventListener("online", online);
  return () => {
    observer.disconnect();
    window.clearInterval(timer);
    document.removeEventListener("visibilitychange", resume);
    window.removeEventListener("pageshow", resume);
    window.removeEventListener("focus", resume);
    window.removeEventListener("online", online);
    probe?.abort();
    disconnect();
  };
}
