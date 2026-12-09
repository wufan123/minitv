import type { PlayerHandle } from "./hls";

type Parser = ReturnType<(typeof import("mp4box"))["createFile"]>;
type Pending = { data: ArrayBuffer; trackId: number; nextSample?: number };
type TrackBuffer = { buffer: SourceBuffer; pending: Pending[]; current: Pending | null; onUpdate: () => void };

/** Fragment an authorized progressive MP4 into MSE; never expose its direct URL to <video>. */
export function attachMp4Mse(video: HTMLVideoElement, url: string, onFailure: (reason: string) => void): PlayerHandle {
  if (typeof MediaSource === "undefined") throw new Error("MediaSource is unavailable");
  const media = new MediaSource();
  const blobUrl = URL.createObjectURL(media);
  const abort = new AbortController();
  const tracks: TrackBuffer[] = [];
  let parser: Parser | null = null;
  let reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  let stopped = false;
  let downloaded = false;
  let metadataReady = false;
  let resolveReady: () => void = () => undefined;
  const ready = new Promise<void>((resolve) => { resolveReady = resolve; });

  const startupBuffer = () => {
    if (video.buffered.length && (video.buffered.end(video.buffered.length - 1) - video.currentTime >= 3 || downloaded)) {
      resolveReady();
    }
  };

  const report = (event: string, reason = "") => video.dispatchEvent(new CustomEvent(event, { detail: { reason } }));
  const fail = (reason: string) => {
    if (stopped) return;
    abort.abort();
    video.pause();
    resolveReady();
    report("mse-error", reason);
    onFailure(reason);
  };
  const finish = () => {
    startupBuffer();
    if (!stopped && downloaded && metadataReady && media.readyState === "open"
      && tracks.every((track) => !track.buffer.updating && !track.pending.length && !track.current)) {
      media.endOfStream();
    }
  };
  const pump = (track: TrackBuffer) => {
    if (stopped || media.readyState !== "open" || track.buffer.updating) return;
    if (track.current?.nextSample !== undefined) {
      parser?.releaseUsedSamples(track.current.trackId, track.current.nextSample);
    }
    track.current = null;
    const next = track.pending.shift();
    if (!next) { finish(); return; }
    track.current = next;
    try { track.buffer.appendBuffer(next.data); }
    catch (error) { fail(error instanceof Error ? error.name : "append_failed"); }
  };
  const bufferError = () => fail("source_buffer_decode_error");

  const open = async () => {
    try {
      report("mse-open");
      const { createFile, MP4BoxBuffer } = await import("mp4box");
      if (stopped) return;
      parser = createFile(true);
      parser.onError = (_module, message) => fail("mp4_parse: " + message.slice(0, 160));
      parser.onSegment = (id, user, data, nextSample) => {
        if (stopped) return;
        const track = user as TrackBuffer;
        track.pending.push({ data, trackId: id, nextSample });
        pump(track);
      };
      parser.onReady = (info) => {
        if (stopped || media.readyState !== "open") return;
        try {
          const playable = info.tracks.filter((track) => track.video || track.audio);
          if (!playable.some((track) => track.video)) throw new Error("video_track_missing");
          for (const track of playable) {
            const mime = `${track.video ? "video" : "audio"}/mp4; codecs="${track.codec}"`;
            if (!MediaSource.isTypeSupported(mime)) throw new Error("unsupported_codec: " + track.codec);
            const state: TrackBuffer = { buffer: media.addSourceBuffer(mime), pending: [], current: null, onUpdate: () => undefined };
            state.onUpdate = () => pump(state);
            state.buffer.addEventListener("updateend", state.onUpdate);
            state.buffer.addEventListener("error", bufferError);
            tracks.push(state);
            // MP4Box requires a common sample count for every configured track.
            // Small fragments start playback without waiting for a complete GOP.
            parser!.setSegmentOptions(track.id, state, { nbSamples: 24, rapAlignement: false });
          }
          media.duration = info.duration / info.timescale;
          const initialization = parser!.initializeSegmentation("per-track");
          if (initialization.length !== tracks.length) throw new Error("track_initialization_incomplete");
          metadataReady = true;
          for (const init of initialization) {
            const state = init.user as TrackBuffer;
            state.pending.push({ data: init.buffer, trackId: init.id });
            pump(state);
          }
          parser!.start();
          report("mse-ready");
        } catch (error) { fail(error instanceof Error ? error.message : "metadata_failed"); }
      };
      const response = await fetch(url, { signal: abort.signal });
      if (!response.ok || !response.body) throw new Error(`media_fetch_${response.status}`);
      reader = response.body.getReader();
      let offset = 0;
      while (!stopped) {
        // Bound buffering while paused or viewing a long clip; fetching is cancelled on swipe.
        while (!stopped && video.buffered.length
          && video.buffered.end(video.buffered.length - 1) - video.currentTime > 30) {
          await new Promise((resolve) => window.setTimeout(resolve, 200));
        }
        if (stopped) break;
        const chunk = await reader.read();
        if (chunk.done) break;
        const bytes = new ArrayBuffer(chunk.value.byteLength);
        new Uint8Array(bytes).set(chunk.value);
        parser.appendBuffer(MP4BoxBuffer.fromArrayBuffer(bytes, offset));
        offset += chunk.value.byteLength;
      }
      if (!stopped) {
        parser.flush();
        downloaded = true;
        if (!metadataReady) throw new Error("mp4_metadata_missing");
        finish();
      }
    } catch (error) {
      if (!stopped && !abort.signal.aborted) fail(error instanceof Error ? error.message : "mse_failed");
    }
  };
  media.addEventListener("sourceopen", open, { once: true });
  video.src = blobUrl;
  return {
    video,
    ready,
    setQuality: () => undefined,
    destroy() {
      stopped = true;
      resolveReady();
      abort.abort();
      void reader?.cancel().catch(() => undefined);
      parser?.stop();
      for (const track of tracks) {
        track.pending.length = 0;
        track.current = null;
        track.buffer.removeEventListener("updateend", track.onUpdate);
        track.buffer.removeEventListener("error", bufferError);
      }
      media.removeEventListener("sourceopen", open);
      video.pause();
      video.removeAttribute("src");
      video.load();
      URL.revokeObjectURL(blobUrl);
      parser = null;
      reader = null;
    },
  };
}

export function localMediaUrl(url: string): string {
  const proxy = import.meta.env.VITE_PROXY_TARGET;
  if (!import.meta.env.DEV || !proxy) return url;
  const source = new URL(url, window.location.href);
  if (source.origin === new URL(proxy).origin && source.pathname.startsWith("/videos/")) {
    return source.pathname + source.search;
  }
  return url;
}
