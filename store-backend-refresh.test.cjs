"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

function fixture() {
  let session = null;
  let listener;
  let options;
  let responseStatus = 400;
  const events = [];
  const signOuts = [];
  const auth = {
    onAuthStateChange(callback) {
      listener = callback;
      return { data: { subscription: { unsubscribe() {} } } };
    },
    async getSession() { return { data: { session }, error: null }; },
    async signOut(input) {
      signOuts.push(input);
      session = null;
      listener("SIGNED_OUT", null);
      return { error: null };
    }
  };
  const window = {
    SARH_CONFIG: { supabaseUrl: "http://127.0.0.1:54321", supabaseAnonKey: "test-anon-key-long-enough" },
    localStorage: { removeItem() {} },
    fetch: async () => new Response(JSON.stringify({ error_code: "refresh_token_not_found" }), {
      status: responseStatus, headers: { "content-type": "application/json" }
    }),
    setTimeout,
    dispatchEvent(event) { events.push(event.type); },
    supabase: { createClient(_url, _key, value) { options = value; return { auth }; } }
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "store-backend.js"), "utf8"), {
    window, URL, Event, console, setTimeout
  });
  return {
    auth, events, signOuts,
    setStatus(value) { responseStatus = value; },
    setSession(token) {
      session = { refresh_token: token, user: { id: "test-user" } };
      listener("SIGNED_IN", session);
    },
    refresh(token, url = "http://127.0.0.1:54321/auth/v1/token?grant_type=refresh_token") {
      return options.global.fetch(url, { method: "POST", body: JSON.stringify({ refresh_token: token }) });
    }
  };
}

test("SARH clears only the session whose refresh token was definitively rejected", async () => {
  const subject = fixture();
  subject.setSession("old-test-refresh");
  await subject.refresh("old-test-refresh");
  subject.setSession("new-test-refresh");
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(subject.signOuts.length, 0);
  assert.deepEqual(subject.events, []);

  await subject.refresh("new-test-refresh");
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(subject.signOuts.length, 1);
  assert.equal(subject.signOuts[0].scope, "local");
  assert.deepEqual(subject.events, ["sarh:session-expired"]);
});

test("SARH retains the session for transient errors and unrelated auth requests", async () => {
  const subject = fixture();
  subject.setSession("test-refresh");
  subject.setStatus(503);
  await subject.refresh("test-refresh");
  subject.setStatus(400);
  await subject.refresh("test-refresh", "http://127.0.0.1:54321/auth/v1/token?grant_type=password");
  await subject.refresh("test-refresh", "http://127.0.0.1:9999/auth/v1/token?grant_type=refresh_token");
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(subject.signOuts.length, 0);
  assert.deepEqual(subject.events, []);
});
