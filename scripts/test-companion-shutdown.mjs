import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const swift = readFileSync(new URL("../desktop/PaperlyCompanion/Sources/PaperlyCompanion/main.swift", import.meta.url), "utf8");
const script = swift.split('WKUserScript(source: """')[1].split('""", injectionTime:')[0];
const events = new Map();
const requests = [];
let tick;
let resolveHeartbeat;
let cleared = false;
const window = {
  webkit: { messageHandlers: { paperlyNative: { postMessage() {} } } },
  addEventListener: (name, handler) => events.set(name, handler),
  setInterval: (handler) => { tick = handler; return 1; },
  clearInterval: () => { cleared = true; },
};
vm.runInNewContext(script, {
  window, location: { pathname: "/floating-reader/paper" },
  document: { hasFocus: () => true, readyState: "complete" },
  fetch: (url) => {
    requests.push(url);
    return url.includes("active=0") ? Promise.resolve({ status: 204 })
      : new Promise((resolve) => { resolveHeartbeat = resolve; });
  },
});
events.get("DOMContentLoaded")();
await new Promise(setImmediate);
assert.deepEqual(requests, ["/api/companion/status"]);
const offline = window.__paperlyCompanionOffline();
tick();
assert.equal(cleared, true);
assert.equal(requests.length, 1, "offline must wait for the in-flight heartbeat");
resolveHeartbeat({ status: 204 });
await offline;
assert.deepEqual(requests, ["/api/companion/status", "/api/companion/status?active=0"]);
tick();
await new Promise(setImmediate);
assert.equal(requests.length, 2, "no heartbeat can reactivate presence after quit");
console.log("Companion shutdown: drains heartbeat, sends offline last, prevents reactivation.");
