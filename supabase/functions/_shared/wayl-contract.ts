// Checkout must stay unavailable until payment verification and fulfillment are approved together.
export function waylWebhookContractApproved(): boolean {
  return false;
}

export function checkoutAvailable(enabled: string | undefined): boolean {
  return enabled === "true" && waylWebhookContractApproved();
}
