import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const api = process.env.VITE_API_BASE || "http://8.220.191.169:3001";
const adb = (...args) => execFileSync("adb", args, { encoding: "utf8" }).trim();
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
  const pid = adb("shell", "pidof", "com.minitv.app").split(" ")[0];
  const socket = adb("shell", "cat", "/proc/net/unix").match(new RegExp(`@webview_devtools_remote_${pid}\\b`));
  if (socket) {
    adb("forward", "tcp:9222", `localabstract:webview_devtools_remote_${pid}`);
    targets = await (await fetch("http://127.0.0.1:9222/json/list")).json();
    if (targets.some((target) => target.type === "page" && target.webSocketDebuggerUrl)) break;
  }
  if (attempt >= 30) throw new Error("Android WebView debugging target did not appear");
  await sleep(1000);
}
const target = targets.find((target) => target.type === "page" && target.webSocketDebuggerUrl);
const socket = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((resolve, reject) => { socket.addEventListener("open", resolve); socket.addEventListener("error", reject); });
let nextId = 0;
const pending = new Map();
socket.addEventListener("message", (event) => {
  const message = JSON.parse(event.data);
  const callback = pending.get(message.id);
  if (callback) { pending.delete(message.id); message.error ? callback.reject(new Error(message.error.message)) : callback.resolve(message.result); }
});
const evaluate = async (expression) => {
  const id = ++nextId;
  const result = await new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    socket.send(JSON.stringify({ id, method: "Runtime.evaluate", params: { expression, awaitPromise: true, returnByValue: true } }));
  });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.text);
  return result.result.value;
};
const waitFor = async (expression, timeout = 90000) => {
  const end = Date.now() + timeout;
  while (Date.now() < end) { if (await evaluate(expression)) return; await sleep(500); }
  throw new Error("Android WebView condition timed out: " + expression);
};
try {
  await waitFor("Boolean(document.querySelector('.home-page .headline'))");
  const native = await evaluate("({platform:window.Capacitor.getPlatform(),origin:location.origin,title:document.title})");
  assert.equal(native.platform, "android");
  assert.equal(native.origin, "https://localhost");
  writeFileSync("artifacts/android-home.png", execFileSync("adb", ["exec-out", "screencap", "-p"]));
  await evaluate("document.querySelector('.tabs [data-tab=foryou]').click()");
  await waitFor("Boolean(document.querySelector('.feed video')?.currentSrc.startsWith('blob:') && document.querySelector('.feed video').currentTime > 1)");
  const video = await evaluate("(()=>{const v=document.querySelector('.feed video');return {source:v.currentSrc.split(':')[0],time:v.currentTime,duration:v.duration,width:v.videoWidth,height:v.videoHeight,error:v.error?.code}})()");
  assert.equal(video.source, "blob");
  assert(video.time > 1 && video.width > 0 && !video.error);
  writeFileSync("artifacts/android-feed.png", execFileSync("adb", ["exec-out", "screencap", "-p"]));
  adb("shell", "input", "keyevent", "4");
  await waitFor("Boolean(document.querySelector('.home-page'))", 15000);
  const result = { native, video, checks: ["installed APK starts", "test API accessible", "packaged frontend", "MediaSource/blob playback", "Android back button"] };
  writeFileSync("artifacts/android-verification.json", JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result));
} finally {
  socket.close();
}
