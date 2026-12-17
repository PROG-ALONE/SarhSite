"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const guard = require("./scripts/staging-guard.js");

test("staging guard rejects a missing STAGING_VALIDATION flag", () => {
  assert.throws(
    () => guard.requireStagingValidation({
      url: "https://abc123.supabase.co",
      stagingValidation: undefined,
    }),
    /STAGING_VALIDATION must be explicitly set to true/,
  );
});

test("staging guard rejects the production project ref", () => {
  assert.throws(
    () => guard.requireStagingValidation({
      projectRef: "skdnerwznbdvmzxofngv",
      stagingValidation: true,
    }),
    /Refusing to run auth tests against production/,
  );
});

test("staging guard accepts a synthetic staging URL", () => {
  const result = guard.requireStagingValidation({
    url: "https://abc123.supabase.co",
    stagingValidation: true,
  });
  assert.equal(result.ok, true);
  assert.equal(result.projectRef, "abc123");
});
