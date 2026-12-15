import { checkoutAvailable, waylWebhookContractApproved } from "../functions/_shared/wayl-contract.ts";

Deno.test("checkout remains disabled while payment verification is unapproved", () => {
  if (waylWebhookContractApproved()) throw new Error("Unverified Wayl contract must remain disabled");
  for (const enabled of [undefined, "", "false", "true"]) {
    if (checkoutAvailable(enabled)) throw new Error(`Checkout unexpectedly enabled: ${enabled}`);
  }
});
