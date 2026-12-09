/** Local development only; real phone events can be inspected without remote DevTools. */
export function installPlayerDebug(video: HTMLVideoElement, episodeId: number, feed: boolean): () => void {
  if (!import.meta.env.DEV) return () => undefined;
  const report = (event: Event) => {
    const target = event.target instanceof Element ? event.target.tagName : "";
    const source = video.currentSrc;
    void fetch("/__debug/player-events", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        event: event.type, episodeId, feed, sourceProtocol: source ? source.split(":")[0] : "",
        paused: video.paused, readyState: video.readyState, currentTime: video.currentTime,
        inline: video.playsInline, fullscreen: Boolean(document.fullscreenElement),
        visibility: document.visibilityState, targetTag: target, userAgent: navigator.userAgent,
        reason: event instanceof CustomEvent ? event.detail?.reason : undefined,
      }),
      keepalive: true,
    }).catch(() => undefined);
  };
  const mediaEvents = ["loadedmetadata", "play", "playing", "pause", "waiting", "stalled", "error", "webkitbeginfullscreen", "webkitendfullscreen", "mse-open", "mse-ready", "mse-error"];
  const documentEvents = ["touchstart", "touchend", "touchcancel", "fullscreenchange", "visibilitychange"];
  for (const event of mediaEvents) video.addEventListener(event, report);
  for (const event of documentEvents) document.addEventListener(event, report, true);
  return () => {
    for (const event of mediaEvents) video.removeEventListener(event, report);
    for (const event of documentEvents) document.removeEventListener(event, report, true);
  };
}
