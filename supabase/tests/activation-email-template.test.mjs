import test from "node:test";
import assert from "node:assert/strict";
import { buildActivationEmail } from "../functions/_shared/activation-email-template.ts";

const sample = {
  product: "خِزانة",
  orderId: "order-123",
  code: "SARH-ABCD-1234",
  guideUrl: "https://sarh.example/products/khizana.html",
  accountUrl: "https://sarh.example/account.html",
};

test("activation email keeps the plain-text fallback complete", () => {
  const message = buildActivationEmail(sample);
  assert.match(message.text, /المنتج: خِزانة/);
  assert.match(message.text, /SARH-ABCD-1234/);
  assert.match(message.text, /https:\/\/sarh\.example\/products\/khizana\.html/);
});

test("activation email renders an RTL html message with the code and links", () => {
  const message = buildActivationEmail(sample);
  assert.match(message.html, /dir="rtl"/);
  assert.match(message.html, /SARH-ABCD-1234/);
  assert.match(message.html, /https:\/\/sarh\.example\/account\.html/);
  assert.match(message.subject, /خِزانة/);
});

test("activation email escapes untrusted values", () => {
  const message = buildActivationEmail({
    ...sample,
    product: "<script>alert(1)</script>",
    code: "\"><img src=x onerror=alert(1)>",
  });
  assert.doesNotMatch(message.html, /<script>alert\(1\)<\/script>/);
  assert.match(message.html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.doesNotMatch(message.html, /<img src=x/);
});
