import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const api = process.env.VITE_API_BASE || "http://8.220.191.169:3001";
const adb = (...args) => execFileSync("adb", args, { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 }).trim();
const screenshot = () => execFileSync("adb", ["exec-out", "screencap", "-p"], { maxBuffer: 16 * 1024 * 1024 });
mkdirSync("artifacts", { recursive: true });
for (let attempt = 0; ; attempt++) {
  const response = await fetch(api + "/v1/config", { method: "OPTIONS", headers: {
    Origin: "https://localhost", "Access-Control-Request-Method": "GET",
    "Access-Control-Request-Headers": "content-type,x-device-id",
  } });
  if (response.headers.get("access-control-allow-origin") === "https://localhost") break;
  if (attempt >= 60) throw new Error("Native app API origin was not enabled by the test deployment");
  await sleep(5000);
}
let targets;
for (let attempt = 0; ; attempt++) {
  let pid;
  try { pid = adb("shell", "pidof", "com.minitv.app").split(" ")[0]; }
  catch {
    if (attempt >= 15) {
      const log = adb("logcat", "-d", "-s", "AndroidRuntime:E", "chromium:E", "Capacitor:E");
      writeFileSync("artifacts/android-startup.log", log);
      writeFileSync("artifacts/android-failure.png", screenshot());
      console.log(log.slice(-6000));
      throw new Error("Android activity stopped before WebView initialization");
    }
    await sleep(1000);
    continue;
  }
  const socket = adb("shell", "cat", "/proc/net/unix").match(new RegExp(`@webview_devtools_remote_${pid}\\b`));
  if (socket) {
    adb("forward", "tcp:9222", `localabstract:webview_devtools_remote_${pid}`);
    targets = await (await fetch("http://127.0.0.1:9222/json/list")).json();
    if (targets.some((target) => target.type === "page" && target.webSocketDebuggerUrl && /^https?:\/\/localhost/.test(target.url))) break;
  }
  if (attempt >= 30) {
    writeFileSync("artifacts/android-startup.log", adb("logcat", "-d", "-s", "AndroidRuntime:E", "chromium:E", "Capacitor:E"));
    writeFileSync("artifacts/android-failure.png", screenshot());
    throw new Error("Android WebView debugging target did not appear: " + JSON.stringify(targets?.map(({url,title})=>({url,title}))));
  }
  await sleep(1000);
}
const target = targets.find((target) => target.type === "page" && target.webSocketDebuggerUrl && /^https?:\/\/localhost/.test(target.url));
console.log(JSON.stringify({ debugTarget: target.url, title: target.title }));
let nextId = 0;
const pending = new Map();
const events = [];
let socket;
const rejectAll = (reason) => {
  for (const [id, callback] of pending) {
    pending.delete(id);
    callback.reject(new Error(reason));
  }
};
const openSocket = async () => {
  const freshTargets = await (await fetch("http://127.0.0.1:9222/json/list")).json();
  const fresh = freshTargets.find((item) => item.type === "page" && item.webSocketDebuggerUrl && /^https?:\/\/localhost/.test(item.url)) ?? target;
  const ws = new WebSocket(fresh.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener("open", resolve, { once: true });
    ws.addEventListener("error", () => reject(new Error("Android WebView DevTools socket failed to open")), { once: true });
  });
  ws.addEventListener("close", (event) => rejectAll(`Android WebView DevTools socket closed (code=${event.code})`));
  ws.addEventListener("error", () => rejectAll("Android WebView DevTools socket error"));
  ws.addEventListener("message", (event) => {
    const message = JSON.parse(event.data);
    if (["Runtime.exceptionThrown", "Network.loadingFailed", "Network.responseReceived"].includes(message.method)) {
      const value = message.params;
      events.push(message.method === "Network.responseReceived" ? {
        event: message.method, status: value.response.status, url: value.response.url.split("?")[0],
      } : { event: message.method, details: value });
    }
    const callback = pending.get(message.id);
    if (callback) { pending.delete(message.id); message.error ? callback.reject(new Error(message.error.message)) : callback.resolve(message.result); }
  });
  socket = ws;
};
const sendCdp = async (method, params) => {
  if (!socket || socket.readyState !== WebSocket.OPEN) {
    await openSocket();
  }
  const id = ++nextId;
  return await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`CDP ${method} timed out`));
    }, 30000);
    pending.set(id, {
      resolve: (val) => { clearTimeout(timer); resolve(val); },
      reject: (err) => { clearTimeout(timer); reject(err); },
    });
    socket.send(JSON.stringify(params ? { id, method, params } : { id, method }));
  });
};
const evaluate = async (expression) => {
  const result = await sendCdp("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.text);
  return result.result.value;
};
const command = (method) => sendCdp(method);
await openSocket();
await command("Runtime.enable");
await command("Network.enable");
const waitFor = async (expression, timeout = 90000, recovery) => {
  const end = Date.now() + timeout;
  let nextRecovery = Date.now();
  while (Date.now() < end) {
    if (await evaluate(expression)) return;
    if (recovery && Date.now() >= nextRecovery) {
      await evaluate(recovery);
      nextRecovery = Date.now() + 5000;
    }
    await sleep(500);
  }
  throw new Error("Android WebView condition timed out: " + expression);
};
try {
  console.log(JSON.stringify(await evaluate("({origin:location.origin,url:location.href,title:document.title,body:document.body.innerText.slice(0,600),ready:document.readyState})")));
  // A freshly booted emulator can lose its first requests while networking
  // settles. Use the real retry button; loaded content is still required.
  await waitFor("Boolean(document.querySelector('.home-page .headline'))", 90000,
    "document.querySelector('.retry')?.click()");
  const native = await evaluate("({platform:window.Capacitor.getPlatform(),origin:location.origin,title:document.title})");
  assert.equal(native.platform, "android");
  assert.equal(native.origin, "https://localhost");
  // Allow the Android compositor to paint the loaded page before screencap.
  await sleep(1500);
  writeFileSync("artifacts/android-home.png", screenshot());
  await evaluate("document.querySelector('.tabs [data-tab=foryou]').click()");
  await waitFor("Boolean(document.querySelector('.feed video')?.currentSrc.startsWith('blob:') && document.querySelector('.feed video').currentTime > 1)");
  const video = await evaluate("(()=>{const v=document.querySelector('.feed video');return {source:v.currentSrc.split(':')[0],time:v.currentTime,duration:v.duration,width:v.videoWidth,height:v.videoHeight,error:v.error?.code}})()");
  assert.equal(video.source, "blob");
  assert(video.time > 1 && video.width > 0 && !video.error);
  writeFileSync("artifacts/android-feed.png", screenshot());
  adb("shell", "input", "keyevent", "4");
  await waitFor("Boolean(document.querySelector('.home-page'))", 15000);
  const result = { native, video, checks: ["installed APK starts", "test API accessible", "packaged frontend", "MediaSource/blob playback", "Android back button"] };
  writeFileSync("artifacts/android-verification.json", JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result));
} catch (error) {
  try {
    const diagnostic = await evaluate("({origin:location.origin,url:location.href,title:document.title,body:document.body.innerText.slice(0,2000),ready:document.readyState})");
    diagnostic.api = await evaluate(`fetch(${JSON.stringify(api + "/health")},{signal:AbortSignal.timeout(15000)}).then(async r=>({status:r.status,body:await r.text()})).catch(e=>({error:String(e)}))`);
    diagnostic.events = events.slice(-30);
    writeFileSync("artifacts/android-failure.json", JSON.stringify(diagnostic, null, 2));
    console.log(JSON.stringify(diagnostic));
  } catch (diagError) {
    console.log("Diagnostic collection failed:", String(diagError));
  }
  writeFileSync("artifacts/android-failure.png", screenshot());
  throw error;
} finally {
  socket?.close();
}
