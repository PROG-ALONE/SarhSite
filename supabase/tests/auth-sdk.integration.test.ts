import { createClient } from "npm:@supabase/supabase-js@2";

const supabaseUrl = Deno.env.get("SUPABASE_URL");
const supabaseKey = Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
const functionsApiKey = Deno.env.get("SUPABASE_ANON_KEY") || supabaseKey;
const mailpitUrl = Deno.env.get("SUPABASE_MAILPIT_URL");
const functionsUrl = Deno.env.get("SUPABASE_FUNCTIONS_URL");
const smsTestOtp = Deno.env.get("SUPABASE_SMS_TEST_OTP");
const smsTestPhone = Deno.env.get("SUPABASE_TEST_PHONE");
const stagingValidation = Deno.env.get("STAGING_VALIDATION");

const PRODUCTION_PROJECT_REF = "skdnerwznbdvmzxofngv";

function projectRefFromUrl(value: string | undefined): string | null {
  if (!value) return null;
  try {
    return new URL(value).hostname.split(".")[0] || null;
  } catch {
    return null;
  }
}

if (stagingValidation !== "true") {
  throw new Error("STAGING_VALIDATION must be explicitly set to true before auth tests.");
}
if (!supabaseUrl || !supabaseKey || !mailpitUrl) {
  throw new Error("Set local Supabase URL, publishable key and Mailpit URL.");
}
if (!projectRefFromUrl(supabaseUrl) || projectRefFromUrl(supabaseUrl) === PRODUCTION_PROJECT_REF || supabaseUrl.includes("skdnerwznbdvmzxofngv.supabase.co")) {
  throw new Error("Refusing to run auth tests against production Supabase project skdnerwznbdvmzxofngv.");
}

function testStorage() {
  const values = new Map<string, string>();
  return {
    values,
    storage: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => {
        values.set(key, value);
      },
      removeItem: (key: string) => {
        values.delete(key);
      },
    },
  };
}

function clientWithStorage(storage: ReturnType<typeof testStorage>["storage"]) {
  return createClient(supabaseUrl!, supabaseKey!, {
    auth: {
      autoRefreshToken: false,
      detectSessionInUrl: false,
      persistSession: true,
      storage,
    },
  });
}

async function waitForEmailOtp(email: string): Promise<string> {
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    const listResponse = await fetch(`${mailpitUrl}/api/v1/messages?limit=50`);
    if (!listResponse.ok) throw new Error(`Mailpit returned HTTP ${listResponse.status}.`);
    const list = await listResponse.json();
    const message = (list.messages ?? []).find((item: Record<string, unknown>) =>
      JSON.stringify(item).toLowerCase().includes(email.toLowerCase())
    );
    if (message) {
      const id = message.ID ?? message.Id ?? message.id;
      if (typeof id !== "string") throw new Error("Mailpit returned a message without an ID.");
      const detailResponse = await fetch(`${mailpitUrl}/api/v1/message/${encodeURIComponent(id)}`);
      if (!detailResponse.ok) throw new Error(`Mailpit message read returned HTTP ${detailResponse.status}.`);
      const detail: { Text?: string; HTML?: string } = await detailResponse.json();
      const body = [detail.Text, detail.HTML].filter(Boolean).join("\n");
      const otp = body.match(/\b\d{6,8}\b/)?.[0];
      if (otp) return otp;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error("No email OTP arrived in local Mailpit within 15 seconds.");
}

Deno.test("local Supabase Auth SDK: email OTP, session lifecycle and RLS", async () => {
  const email = `auth-sdk-${crypto.randomUUID()}@example.test`;
  const emailStorage = testStorage();
  const emailClient = clientWithStorage(emailStorage.storage);

  const emailOtpRequest = await emailClient.auth.signInWithOtp({
    email,
    options: { shouldCreateUser: true, data: { username: "SDK Email User" } },
  });
  if (emailOtpRequest.error) throw emailOtpRequest.error;

  const emailOtp = await waitForEmailOtp(email);
  const emailVerification = await emailClient.auth.verifyOtp({
    email,
    token: emailOtp,
    type: "email",
  });
  if (emailVerification.error || !emailVerification.data.user || !emailVerification.data.session) {
    throw emailVerification.error ?? new Error("Email OTP did not create an authenticated session.");
  }
  const emailUserId = emailVerification.data.user.id;

  const profileResult = await emailClient.from("profiles").select("id,username");
  if (profileResult.error) throw profileResult.error;
  if (profileResult.data.length !== 1 || profileResult.data[0].id !== emailUserId) {
    throw new Error("RLS did not restrict profile reads to the authenticated user.");
  }

  const orderResult = await emailClient.from("store_orders").select("id");
  if (orderResult.error) throw orderResult.error;
  if (orderResult.data.length !== 0) {
    throw new Error("A newly registered user unexpectedly read another account's orders.");
  }

  const adminResult = await emailClient.rpc("get_store_admin_analytics");
  if (!adminResult.error || adminResult.error.code !== "42501") {
    throw new Error("A normal user was not denied access to store admin analytics.");
  }

  if (functionsUrl) {
    const functionUrl = `${functionsUrl.replace(/\/+$/, "")}/store-account`;
    const anonymousFunction = await fetch(functionUrl, {
      method: "POST",
      headers: { apikey: functionsApiKey!, "Content-Type": "application/json" },
      body: "{}",
    });
    if (anonymousFunction.status !== 401) {
      throw new Error(`The store-account Edge Function accepted an anonymous request (${anonymousFunction.status}).`);
    }

    const accountResponse = await fetch(functionUrl, {
      method: "POST",
      headers: {
        apikey: functionsApiKey!,
        Authorization: "Bearer " + emailVerification.data.session.access_token,
        "Content-Type": "application/json",
      },
      body: "{}",
    });
    if (!accountResponse.ok) {
      const errorBody = await accountResponse.text();
      throw new Error(`The authenticated store-account request failed (${accountResponse.status}): ${errorBody}`);
    }
    const account = await accountResponse.json();
    if (account.profile?.username !== "SDK Email User" || account.is_admin !== false) {
      throw new Error("The store-account Edge Function returned unexpected account data or privileges.");
    }
  }

  const restoredClient = clientWithStorage(emailStorage.storage);
  const persisted = await restoredClient.auth.getSession();
  if (persisted.error || persisted.data.session?.user.id !== emailUserId) {
    throw persisted.error ?? new Error("The SDK did not restore the session from persistent storage.");
  }

  const previousRefreshToken = persisted.data.session.refresh_token;
  const refreshed = await restoredClient.auth.refreshSession();
  if (refreshed.error || refreshed.data.session?.user.id !== emailUserId) {
    throw refreshed.error ?? new Error("The SDK did not refresh the authenticated session.");
  }
  if (refreshed.data.session.refresh_token === previousRefreshToken) {
    throw new Error("The local Auth server did not rotate the refresh token.");
  }

  const signOut = await restoredClient.auth.signOut();
  if (signOut.error) throw signOut.error;
  const afterSignOut = await restoredClient.auth.getSession();
  if (afterSignOut.data.session !== null || emailStorage.values.size !== 0) {
    throw new Error("Signing out did not clear the SDK-managed persisted session.");
  }

});

Deno.test({
  name: "local Supabase Auth SDK: phone OTP signup and verification",
  ignore: !smsTestOtp || !smsTestPhone,
  fn: async () => {
  const phone = smsTestPhone!.startsWith("+") ? smsTestPhone! : `+${smsTestPhone}`;
  const phoneStorage = testStorage();
  const phoneClient = clientWithStorage(phoneStorage.storage);
  const phoneOtpRequest = await phoneClient.auth.signInWithOtp({
    phone,
    options: { shouldCreateUser: true, data: { username: "SDK Phone User" } },
  });
  if (phoneOtpRequest.error) throw phoneOtpRequest.error;

  const phoneVerification = await phoneClient.auth.verifyOtp({
    phone,
    token: smsTestOtp!,
    type: "sms",
  });
  if (phoneVerification.error || !phoneVerification.data.user || !phoneVerification.data.session) {
    throw phoneVerification.error ?? new Error("Phone OTP did not create an authenticated session.");
  }

  const phoneProfile = await phoneClient.from("profiles").select("id");
  if (phoneProfile.error) throw phoneProfile.error;
  if (phoneProfile.data.length !== 1 || phoneProfile.data[0].id !== phoneVerification.data.user.id) {
    throw new Error("Phone-authenticated user did not receive an isolated profile.");
  }

  await phoneClient.auth.signOut();
  },
});

Deno.test("store-backend uses one SDK client for account, admin and session operations", async () => {
  const source = await Deno.readTextFile(new URL("../../store-backend.js", import.meta.url));
  const legacyStorage = new Map<string, string>([["sarh-auth-session", "untrusted-session-data"]]);
  let clientCreations = 0;
  const sdkStorage = {
    getItem: (key: string) => legacyStorage.get(key) ?? null,
    setItem: (key: string, value: string) => {
      legacyStorage.set(key, value);
    },
    removeItem: (key: string) => {
      legacyStorage.delete(key);
    },
  };
  const createStoreWindow = () => {
    const appWindow: Record<string, unknown> = {
      SARH_CONFIG: {
        supabaseUrl,
        supabaseAnonKey: functionsApiKey,
        checkoutEnabled: false,
        productUrls: {},
      },
      localStorage: sdkStorage,
      supabase: {
        createClient: (...args: Parameters<typeof createClient>) => {
          clientCreations += 1;
          return createClient(...args);
        },
      },
    };
    new Function("window", source)(appWindow);
    return appWindow;
  };
  const appWindow = createStoreWindow();

  type StoreApi = {
    isConfigured(): boolean;
    requestOtp(identity: string, username: string, method: string): Promise<{ channel: string }>;
    verifyOtp(code: string): Promise<{ id: string; email?: string; phone?: string }>;
    currentUser(): Promise<{ user: { id: string }; profile: { username: string } | null } | null>;
    getMyAccount(): Promise<{
      profile: { username: string };
      is_admin: boolean;
      orders: unknown[];
    }>;
    adminAnalytics(): Promise<unknown>;
    signOut(): Promise<void>;
    onAuthStateChange(callback: (event: string) => void): { unsubscribe(): void };
  };
  const store = appWindow.SarhStore as StoreApi;
  if (!store?.isConfigured()) throw new Error("The browser store backend did not initialize.");
  if (legacyStorage.has("sarh-auth-session")) {
    throw new Error("The untrusted legacy session was not removed.");
  }

  new Function("window", source)(appWindow);
  if (clientCreations !== 1 || appWindow.SarhStore !== store) {
    throw new Error("Reloading the backend script created a second client or replaced its public API.");
  }

  const events: string[] = [];
  const subscription = store.onAuthStateChange((event) => events.push(event));
  const email = `sarh-store-${crypto.randomUUID()}@example.test`;
  try {
    const request = await store.requestOtp(email, "SARH Store User", "email");
    if (request.channel !== "البريد الإلكتروني") throw new Error("Email OTP used an unexpected channel.");

    const user = await store.verifyOtp(await waitForEmailOtp(email));
    if (user.email !== email) throw new Error("The store backend did not return the authenticated user.");
    if (!events.includes("SIGNED_IN")) throw new Error("The SDK auth-state listener did not report sign-in.");

    const current = await store.currentUser();
    if (current?.user.id !== user.id || current.profile?.username !== "SARH Store User") {
      throw new Error("The account profile did not load for the signed-in user.");
    }

    const account = await store.getMyAccount();
    if (account.profile.username !== "SARH Store User" || account.is_admin !== false || account.orders.length !== 0) {
      throw new Error("The account function exposed unexpected or cross-account data.");
    }

    let adminDenied = false;
    let adminError = "";
    try {
      await store.adminAnalytics();
    } catch (error) {
      const details = typeof error === "object" && error !== null
        ? error as { message?: unknown; code?: unknown }
        : null;
      adminError = typeof details?.message === "string" ? details.message : String(error);
      adminDenied = details?.code === "42501" ||
        (typeof details?.message === "string" && /permission|admin|صلاحية|مدير/i.test(details.message));
    }
    if (!adminDenied) {
      throw new Error(`The normal user was not denied store admin analytics: ${adminError || "no error returned"}`);
    }

    const reloadedWindow = createStoreWindow();
    const reloadedStore = reloadedWindow.SarhStore as StoreApi;
    if (Number(clientCreations) !== 2) {
      throw new Error("A page reload did not create exactly one fresh SDK client.");
    }
    const restoredUser = await reloadedStore.currentUser();
    if (restoredUser?.user.id !== user.id || restoredUser.profile?.username !== "SARH Store User") {
      throw new Error("The browser SDK did not restore the signed-in user and profile after reload.");
    }

    const reloadedClient = reloadedWindow.SARH_SUPABASE_CLIENT as ReturnType<typeof createClient>;
    const { data: beforeRefresh, error: beforeRefreshError } = await reloadedClient.auth.getSession();
    if (beforeRefreshError || !beforeRefresh.session) {
      throw beforeRefreshError ?? new Error("The reloaded page has no persisted session.");
    }
    const previousRefreshToken = beforeRefresh.session.refresh_token;
    const storedSessionKey = [...legacyStorage.keys()].find((key) => key.endsWith("-auth-token"));
    if (!storedSessionKey) throw new Error("The SDK did not persist its session under its own storage key.");
    const expiredSession = JSON.parse(legacyStorage.get(storedSessionKey)!) as { expires_at: number };
    expiredSession.expires_at = Math.floor(Date.now() / 1000) - 1;
    legacyStorage.set(storedSessionKey, JSON.stringify(expiredSession));
    const refreshedUser = await reloadedStore.currentUser();
    const { data: afterRefresh, error: afterRefreshError } = await reloadedClient.auth.getSession();
    if (afterRefreshError || refreshedUser?.user.id !== user.id || !afterRefresh.session) {
      throw afterRefreshError ?? new Error("The reloaded SDK could not restore and refresh an expired session.");
    }
    if (afterRefresh.session.refresh_token === previousRefreshToken) {
      throw new Error("The reloaded SDK did not rotate the expired refresh token.");
    }

    const reloadEvents: string[] = [];
    const reloadSubscription = reloadedStore.onAuthStateChange((event) => reloadEvents.push(event));
    await reloadedStore.signOut();
    reloadSubscription.unsubscribe();
    if (await reloadedStore.currentUser() !== null || !reloadEvents.includes("SIGNED_OUT")) {
      throw new Error("SDK sign-out did not clear the session and publish the auth-state change.");
    }

    let accountDenied = false;
    try {
      await reloadedStore.getMyAccount();
    } catch (error) {
      accountDenied = error instanceof Error && error.message.includes("سجّل الدخول");
    }
    if (!accountDenied) throw new Error("The account function was callable without an authenticated session.");

    await new Promise((resolve) => setTimeout(resolve, 1_100));
    await reloadedStore.requestOtp(email, "", "email");
    const signedInUser = await reloadedStore.verifyOtp(await waitForEmailOtp(email));
    if (signedInUser.id !== user.id) throw new Error("Email OTP sign-in created a second account.");
    await reloadedStore.signOut();

    if (smsTestOtp && smsTestPhone) {
      const phone = smsTestPhone.startsWith("+") ? smsTestPhone : `+${smsTestPhone}`;
      await new Promise((resolve) => setTimeout(resolve, 1_100));
      await reloadedStore.requestOtp(phone, "SARH Phone User", "phone");
      const phoneUser = await reloadedStore.verifyOtp(smsTestOtp);
      if (phoneUser.phone?.replace(/^\+/, "") !== phone.replace(/^\+/, "")) {
        throw new Error("The store backend did not verify the phone OTP.");
      }
      await reloadedStore.signOut();
    }
  } finally {
    subscription.unsubscribe();
  }
});

Deno.test("store-backend rejects unsuccessful and malformed activation responses", async () => {
  const source = await Deno.readTextFile(new URL("../../store-backend.js", import.meta.url));
  let result: unknown = { valid: false, message: "هذا الرمز مرتبط بحساب آخر." };
  const appWindow: Record<string, unknown> = {
    SARH_CONFIG: { supabaseUrl, supabaseAnonKey: functionsApiKey },
    localStorage: { removeItem: () => {} },
    supabase: {
      createClient: () => ({
        auth: {
          getSession: () => Promise.resolve({ data: { session: {} }, error: null }),
          onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
        },
        rpc: () => Promise.resolve({ data: result, error: null }),
      }),
    },
  };
  new Function("window", source)(appWindow);
  const store = appWindow.SarhStore as {
    activateProduct(code: string, slug: string): Promise<{ valid: boolean }>;
  };
  for (const [response, expectedMessage] of [
    [{ valid: false, message: "هذا الرمز مرتبط بحساب آخر." }, "هذا الرمز مرتبط بحساب آخر."],
    [null, "تعذّر التحقق من كود التفعيل."],
    [{}, "تعذّر التحقق من كود التفعيل."],
  ] as const) {
    result = response;
    let message = "";
    try {
      await store.activateProduct("SARH-TEST-ONLY-2222-3333", "khizana");
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
    if (message !== expectedMessage) throw new Error("Unsuccessful activation was not rejected correctly.");
  }
  result = { valid: true };
  if ((await store.activateProduct("SARH-TEST-ONLY-2222-3333", "khizana")).valid !== true) {
    throw new Error("Successful activation was not returned.");
  }
});

Deno.test("store-backend discards legacy sessions when Supabase is not configured", async () => {
  const source = await Deno.readTextFile(new URL("../../store-backend.js", import.meta.url));
  const storage = new Map<string, string>([["sarh-auth-session", "untrusted-session-data"]]);
  const appWindow: Record<string, unknown> = {
    SARH_CONFIG: { supabaseUrl: "", supabaseAnonKey: "" },
    localStorage: { removeItem: (key: string) => storage.delete(key) },
  };
  new Function("window", source)(appWindow);
  const store = appWindow.SarhStore as { isConfigured(): boolean };
  if (store.isConfigured() || storage.has("sarh-auth-session")) {
    throw new Error("The unconfigured app retained or trusted the legacy session.");
  }
});
