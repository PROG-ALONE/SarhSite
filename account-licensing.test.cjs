"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

function createLicensingUi(product) {
  const elements = new Map();
  const timers = [];
  function element() {
    return {
      dataset: {}, children: [], value: "",
      append(child) { this.children.push(child); },
      replaceChildren() { this.children = []; },
      addEventListener() {}
    };
  }
  const document = {
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, element());
      return elements.get(id);
    },
    createElement: element
  };
  const window = {
    document,
    performance: { now: () => 1000 },
    SarhStore: {
      licenseRequest: async () => ({
        products: [product], licenses: [], events: [], is_admin: false, owner_requested: false
      }),
      getProductUrl: () => "https://mihwar.test.invalid"
    },
    addEventListener() {}
  };
  const context = vm.createContext({
    window, document, URL,
    setTimeout(callback, delay) { timers.push({ callback, delay }); return timers.length; },
    clearTimeout() {},
    setInterval() {},
    clearInterval() {}
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, "account-licensing.js"), "utf8"), context);
  return { ui: window.SarhLicensingUI, elements, timers };
}

test("SARH schedules trial revalidation from the server timestamps", async () => {
  const { ui, timers } = createLicensingUi({
    status: "trial_active", linked: true,
    server_now: "2020-01-01T00:00:00.000Z",
    trial_expires_at: "2020-01-01T00:00:02.500Z"
  });
  await ui.load("test-account");
  assert.equal(timers.length, 1);
  assert.equal(timers[0].delay, 2600);
});

for (const timing of [
  { trial_expires_at: "2020-01-01T00:00:02.500Z" },
  { server_now: "2020-01-01T00:00:00.000Z", trial_expires_at: "not-a-timestamp" }
]) {
  test("SARH reports invalid active-trial timing instead of silently omitting revalidation", async () => {
    const { ui, elements, timers } = createLicensingUi({ status: "trial_active", linked: true, ...timing });
    await assert.rejects(ui.load("test-account"), /تعذر التحقق من توقيت التجربة/);
    assert.equal(elements.get("centralLicenseStatus").dataset.state, "error");
    assert.match(elements.get("centralLicenseStatus").textContent, /تعذر التحقق من توقيت التجربة/);
    assert.equal(timers.length, 0);
  });
}
