import { test } from "node:test";
import assert from "node:assert/strict";
import { listenForSignOut, notifyOtherTabs } from "../../src/lib/auth/session-tabs.ts";

function browser({ storageBlocked = false, broadcastsBlocked = false } = {}) {
  const values = new Map();
  const tabs = [];
  const channels = new Set();
  const oldChannel = globalThis.BroadcastChannel;
  globalThis.BroadcastChannel = class {
    constructor(name) {
      if (broadcastsBlocked) throw new Error("not available");
      this.name = name;
      channels.add(this);
    }
    postMessage(data) {
      for (const receiver of channels) if (receiver !== this && receiver.name === this.name) receiver.onmessage?.({ data });
    }
    close() { channels.delete(this); }
  };
  function tab(pathname) {
    const listeners = new Map();
    const out = { reloads: 0, frozen: false };
    out.location = { pathname, reload: () => { out.reloads++; } };
    out.addEventListener = (name, fn) => listeners.set(name, fn);
    out.removeEventListener = (name) => listeners.delete(name);
    out.emit = (name, event) => { if (!out.frozen) listeners.get(name)?.(event); };
    out.localStorage = {
      getItem: (key) => { if (storageBlocked) throw new Error("blocked"); return values.get(key) ?? null; },
      setItem: (key, value) => {
        if (storageBlocked) throw new Error("blocked");
        values.set(key, value);
        for (const other of tabs) if (other !== out) other.emit("storage", { key, newValue: value });
      },
    };
    tabs.push(out);
    return out;
  }
  return { tab, restore: () => { globalThis.BroadcastChannel = oldChannel; } };
}

test("successful sign-out refreshes another protected tab without looping on login", () => {
  const b = browser();
  try {
    const staff = b.tab("/payments");
    const login = b.tab("/login");
    const stopStaff = listenForSignOut(staff);
    const stopLogin = listenForSignOut(login);
    const doc = { cookie: "other=1; jamy_signout_notice=1" };
    notifyOtherTabs(login, doc);
    assert.equal(staff.reloads, 1);
    assert.equal(login.reloads, 0);
    assert.match(doc.cookie, /Max-Age=0/);
    stopStaff(); stopLogin();
  } finally { b.restore(); }
});

test("opening login without a server sign-out notice does not refresh other tabs", () => {
  const b = browser();
  try {
    const staff = b.tab("/dashboard");
    const stop = listenForSignOut(staff);
    notifyOtherTabs(b.tab("/login"), { cookie: "ordinary=1" });
    assert.equal(staff.reloads, 0);
    stop();
  } finally { b.restore(); }
});

test("a tab restored from the back-forward cache detects a missed sign-out", () => {
  const b = browser({ broadcastsBlocked: true });
  try {
    const staff = b.tab("/payments");
    const stop = listenForSignOut(staff);
    staff.frozen = true;
    notifyOtherTabs(b.tab("/login"), { cookie: "jamy_signout_notice=1" });
    assert.equal(staff.reloads, 0);
    staff.frozen = false;
    staff.emit("pageshow", { persisted: true });
    assert.equal(staff.reloads, 1);
    stop();
  } finally { b.restore(); }
});

test("broadcast still works if local storage is unavailable", () => {
  const b = browser({ storageBlocked: true });
  try {
    const staff = b.tab("/dashboard");
    const stop = listenForSignOut(staff);
    notifyOtherTabs(b.tab("/login"), { cookie: "jamy_signout_notice=1" });
    assert.equal(staff.reloads, 1);
    stop();
  } finally { b.restore(); }
});

test("missing browser communication features do not crash sign-out", () => {
  const b = browser({ storageBlocked: true, broadcastsBlocked: true });
  try {
    const staff = b.tab("/dashboard");
    const stop = listenForSignOut(staff);
    assert.doesNotThrow(() => notifyOtherTabs(b.tab("/login"), { cookie: "jamy_signout_notice=1" }));
    stop();
  } finally { b.restore(); }
});
