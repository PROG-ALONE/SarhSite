type Handler = (request: Request) => Promise<Response>;

const originalServe = Deno.serve;
let registered: Handler | undefined;
Object.defineProperty(Deno, "serve", {
  configurable: true,
  value: (handler: Handler) => {
    registered = handler;
  },
});
let checkout: Handler;
let webhook: Handler;
try {
  await import("../functions/create-store-checkout/index.ts");
  if (!registered) throw new Error("Checkout handler was not registered.");
  checkout = registered;
  registered = undefined;
  await import("../functions/wayl-webhook/index.ts");
  if (!registered) throw new Error("Webhook handler was not registered.");
  webhook = registered;
} finally {
  Object.defineProperty(Deno, "serve", { configurable: true, value: originalServe });
}

async function withEnv(values: Record<string, string>, run: () => Promise<void>) {
  const previous = Object.fromEntries(Object.keys(values).map((key) => [key, Deno.env.get(key)]));
  for (const [key, value] of Object.entries(values)) Deno.env.set(key, value);
  try {
    await run();
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) Deno.env.delete(key);
      else Deno.env.set(key, value);
    }
  }
}

Deno.test("checkout handler stays disabled even when its configuration flag is true", async () => {
  await withEnv({ STORE_CHECKOUT_ENABLED: "true" }, async () => {
    const response = await checkout(new Request("http://127.0.0.1/checkout", {
      method: "POST",
      headers: { authorization: "Bearer unused-test-token", "content-type": "application/json" },
      body: JSON.stringify({
        products: ["mihwer"],
        idempotencyKey: "00000000-0000-4000-8000-000000000001",
      }),
    }));
    if (response.status !== 503) throw new Error(`Unexpected checkout status: ${response.status}`);
    const body = await response.json();
    if (typeof body.error !== "string" || !body.error.includes("غير متاح")) {
      throw new Error("Checkout did not explain that payment is unavailable.");
    }
  });
});

Deno.test("webhook handler rejects a valid synthetic signature while the contract is unapproved", async () => {
  const secret = "isolated-test-only-webhook-secret";
  await withEnv({
    WAYL_WEBHOOK_SECRET: secret,
    WAYL_API_TOKEN: "isolated-test-only-token",
    SUPABASE_URL: "http://127.0.0.1:9",
    SUPABASE_SERVICE_ROLE_KEY: "isolated-test-only-key",
  }, async () => {
    const payload = "\uFEFF" + JSON.stringify({
      data: { referenceId: "isolated-test-reference", label: "اختبار" },
    });
    const encoder = new TextEncoder();
    const key = await crypto.subtle.importKey(
      "raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
    );
    const bytes = new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(payload)));
    const signature = [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
    const response = await webhook(new Request("http://127.0.0.1/webhook", {
      method: "POST",
      headers: { "x-wayl-signature-256": signature, "content-type": "application/json" },
      body: payload,
    }));
    if (response.status !== 503 || await response.text() !== "Webhook verification is not approved") {
      throw new Error(`Unapproved webhook did not fail closed: ${response.status}`);
    }
    const forged = await webhook(new Request("http://127.0.0.1/webhook", {
      method: "POST",
      headers: { "x-wayl-signature-256": "0".repeat(64), "content-type": "application/json" },
      body: payload,
    }));
    if (forged.status !== 401) throw new Error(`Forged webhook was not rejected: ${forged.status}`);
  });
});
