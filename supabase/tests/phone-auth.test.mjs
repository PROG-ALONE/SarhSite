import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";

const source = await readFile(new URL("../../store-backend.js", import.meta.url), "utf8");

function setup() {
  const calls = { requests: [], resends: [], verifications: [], signUps: [], profiles: [] };
  const handlers = {
    request: async () => ({ error: null }),
    resend: async () => ({ error: null }),
    verify: async () => ({ data: { user: { id: "phone-user" }, session: {} }, error: null }),
    signUp: async () => ({ data: { user: { id: "phone-user" }, session: null }, error: null }),
  };
  const sdk = {
    auth: {
      signInWithOtp: (payload) => {
        calls.requests.push(JSON.parse(JSON.stringify(payload)));
        return handlers.request(payload);
      },
      resend: (payload) => {
        calls.resends.push(JSON.parse(JSON.stringify(payload)));
        return handlers.resend(payload);
      },
      verifyOtp: (payload) => {
        calls.verifications.push(JSON.parse(JSON.stringify(payload)));
        return handlers.verify(payload);
      },
      signUp: (payload) => {
        calls.signUps.push(JSON.parse(JSON.stringify(payload)));
        return handlers.signUp(payload);
      },
      signOut: async () => ({ error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    },
    from: () => ({
      upsert: async (profile) => {
        calls.profiles.push(JSON.parse(JSON.stringify(profile)));
        return { error: null };
      },
    }),
  };
  const window = {
    SARH_CONFIG: { supabaseUrl: "https://example.supabase.co", supabaseAnonKey: "a".repeat(30) },
    localStorage: { removeItem() {} },
    fetch: async () => { throw new Error("unexpected network request"); },
    supabase: { createClient: () => sdk },
    SarhI18n: { t: (_key, fallback) => fallback },
  };
  runInNewContext(source, { window, URL, Response });
  return { store: window.SarhStore, calls, handlers };
}

test("phone OTP uses the selected E.164 number for login and verification", async () => {
  const { store, calls } = setup();
  const numbers = [
    ["+9647701234567", "Iraq"],
    ["+966551234567", "Saudi Arabia"],
    ["+971501234567", "UAE"],
    ["+201012345678", "Egypt"],
    ["+447911123456", "United Kingdom"],
    ["+14155552671", "United States"],
  ];
  for (const [phone, username] of numbers) {
    const result = await store.requestOtp(phone, username, "phone");
    assert.equal(typeof result.channel, "string");
    assert.equal(calls.requests.at(-1).phone, phone, "phone must be sent once in E.164 form");
    assert.equal(calls.requests.at(-1).email, undefined);
    assert.deepEqual(calls.requests.at(-1).options, {
      shouldCreateUser: true,
      data: { username },
    });
    await store.verifyOtp("123456");
    assert.deepEqual(calls.verifications.at(-1), { phone, token: "123456", type: "sms" });
  }
});

test("empty, local, duplicated, and malformed phone input is rejected before calling Supabase", async () => {
  const { store, calls } = setup();
  for (const phone of ["", "+964", "07701234567", "9647701234567", "+9649647701234567", "+9647701", "+964770123456789012", "+96477abc4567"]) {
    await assert.rejects(store.requestOtp(phone, "Bad", "phone"), /رقماً دولياً/);
  }
  assert.equal(calls.requests.length, 0);
  await assert.rejects(store.verifyOtp("123456"), /اطلب رمز/);
});

test("login phone OTP resend calls signInWithOtp with the same number", async () => {
  const { store, calls, handlers } = setup();
  await store.requestOtp("+966551234567", "", "phone");
  const result = await store.resendOtp();
  assert.equal(typeof result.channel, "string");
  assert.equal(calls.requests.length, 2);
  assert.deepEqual(calls.requests[1], {
    phone: "+966551234567",
    options: { shouldCreateUser: true, data: {} },
  });
  assert.equal(calls.resends.length, 0);
  await store.requestOtp("+9647701234567", "Ali", "phone");
  handlers.request = async () => ({ error: new Error("rate limited") });
  await assert.rejects(store.resendOtp(), /rate limited/);
  await store.verifyOtp("123456");
});

test("signup phone resend uses resend type sms and verification stays sms", async () => {
  const { store, calls } = setup();
  const signup = await store.signUpWithPassword("+9647701234567", "secret123", "Ali", "phone");
  assert.equal(signup.needsVerification, true);
  assert.equal(calls.signUps[0].phone, "+9647701234567");
  const resent = await store.resendOtp();
  assert.equal(typeof resent.channel, "string");
  assert.deepEqual(calls.resends[0], { type: "sms", phone: "+9647701234567" });
  await store.verifySignup("654321");
  assert.deepEqual(calls.verifications[0], { phone: "+9647701234567", token: "654321", type: "sms" });
});

test("signup email resend uses resend type signup and email OTP paths still work", async () => {
  const { store, calls, handlers } = setup();
  handlers.verify = async () => ({ data: { user: { id: "email-user", email: "a@example.test" }, session: {} }, error: null });
  await store.requestOtp("a@example.test", "Alice", "email");
  assert.equal(calls.requests[0].email, "a@example.test");
  await store.verifyOtp("123456");
  assert.deepEqual(calls.verifications[0], { email: "a@example.test", token: "123456", type: "email" });

  await store.signUpWithPassword("b@example.test", "secret123", "Bob", "email");
  await store.resendOtp();
  assert.deepEqual(calls.resends[0], { type: "signup", email: "b@example.test" });
  await store.verifySignup("654321");
  assert.deepEqual(calls.verifications[1], { email: "b@example.test", token: "654321", type: "signup" });
});

test("resend without a pending OTP request is rejected", async () => {
  const { store, calls } = setup();
  await assert.rejects(store.resendOtp(), /اطلب رمز/);
  assert.equal(calls.requests.length + calls.resends.length, 0);
});
