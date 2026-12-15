import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";

const source = await readFile(new URL("../../store-backend.js", import.meta.url), "utf8");

function deferred() {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
}

function setup() {
  const calls = { requests: [], verifications: [], profiles: [], signOuts: 0 };
  const handlers = {
    request: async () => ({ error: null }),
    verify: async () => ({ data: { user: { id: "user-a" }, session: {} }, error: null }),
  };
  const sdk = {
    auth: {
      signInWithOtp: (payload) => {
        calls.requests.push(payload);
        return handlers.request(payload);
      },
      verifyOtp: (payload) => {
        calls.verifications.push(payload);
        return handlers.verify(payload);
      },
      signOut: async () => { calls.signOuts++; return { error: null }; },
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    },
    from: () => ({
      upsert: async (profile) => { calls.profiles.push(profile); return { error: null }; },
    }),
  };
  const window = {
    SARH_CONFIG: { supabaseUrl: "https://example.supabase.co", supabaseAnonKey: "a".repeat(30) },
    localStorage: { removeItem() {} },
    fetch: async () => { throw new Error("unexpected network request"); },
    supabase: { createClient: () => sdk },
  };
  runInNewContext(source, { window, URL, Response });
  return { store: window.SarhStore, calls, handlers };
}

test("verification cannot overlap a new OTP request or sign-out", async () => {
  const { store, calls, handlers } = setup();
  await store.requestOtp("a@example.test", "Alice", "email");
  const verification = deferred();
  handlers.verify = () => verification.promise;
  const verifying = store.verifyOtp("123456");

  await assert.rejects(store.requestOtp("b@example.test", "Bob", "email"), /انتظر/);
  await assert.rejects(store.verifyOtp("123456"), /انتظر/);
  await assert.rejects(store.signOut(), /انتظر/);
  assert.equal(calls.requests.length, 1);
  assert.equal(calls.signOuts, 0);

  verification.resolve({ data: { user: { id: "user-a" }, session: {} }, error: null });
  await verifying;
  assert.equal(calls.verifications[0].email, "a@example.test");
  assert.equal(calls.profiles[0].username, "Alice");
  await store.signOut();
  assert.equal(calls.signOuts, 1);
});

test("a failed replacement request invalidates the previous pending identity", async () => {
  const { store, calls, handlers } = setup();
  await store.requestOtp("a@example.test", "Alice", "email");
  handlers.request = async () => ({ error: new Error("request failed") });
  await assert.rejects(store.requestOtp("b@example.test", "Bob", "email"), /request failed/);
  await assert.rejects(store.verifyOtp("123456"), /اطلب رمز/);
  assert.equal(calls.verifications.length, 0);

  handlers.request = async () => ({ error: null });
  await store.requestOtp("b@example.test", "Bob", "email");
  await store.verifyOtp("123456");
  assert.equal(calls.verifications[0].email, "b@example.test");
  assert.equal(calls.profiles[0].username, "Bob");
});

test("in-flight request blocks verification and releases the lock after failure", async () => {
  const { store, calls, handlers } = setup();
  const request = deferred();
  handlers.request = () => request.promise;
  const requesting = store.requestOtp("a@example.test", "Alice", "email");
  await assert.rejects(store.verifyOtp("123456"), /انتظر/);
  await assert.rejects(store.requestOtp("b@example.test", "Bob", "email"), /انتظر/);
  request.resolve({ error: new Error("request failed") });
  await assert.rejects(requesting, /request failed/);
  await assert.rejects(store.verifyOtp("123456"), /اطلب رمز/);
  assert.equal(calls.requests.length, 1);
  assert.equal(calls.verifications.length, 0);
});

test("verification errors allow retry, while invalid replacement requests clear the old attempt", async () => {
  const { store, calls, handlers } = setup();
  await store.requestOtp("a@example.test", "Alice", "email");
  handlers.verify = async () => ({ error: new Error("invalid code") });
  await assert.rejects(store.verifyOtp("123456"), /invalid code/);
  handlers.verify = async () => ({ data: { user: { id: "user-a" }, session: {} }, error: null });
  await store.verifyOtp("654321");
  assert.equal(calls.profiles[0].username, "Alice");

  await store.requestOtp("a@example.test", "Alice", "email");
  await assert.rejects(store.requestOtp("not-an-email", "Bob", "email"));
  await assert.rejects(store.verifyOtp("123456"), /اطلب رمز/);
  assert.equal(calls.verifications.length, 2);
});
