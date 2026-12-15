"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

function fakeElement(id = "") {
  const element = {
    id,
    hidden: false,
    disabled: false,
    checked: false,
    value: "",
    textContent: "",
    className: "",
    dataset: {},
    children: [],
    listeners: {},
    append(...nodes) { this.children.push(...nodes); return this; },
    replaceChildren(...nodes) { this.children = nodes; },
    addEventListener(type, handler) { this.listeners[type] = handler; },
    reset() { this.checked = false; },
    scrollIntoView() {},
    setAttribute() {},
    remove() {},
  };
  return element;
}

function couponFixture(overrides = {}) {
  return {
    code: "EID10",
    discount_type: "percent",
    discount_value: 10,
    active: true,
    valid_from: null,
    valid_until: null,
    min_subtotal_iqd: 0,
    max_redemptions: 50,
    redeemed_count: 3,
    reserved_count: 0,
    created_at: "2026-12-01T10:00:00.000Z",
    updated_at: "2026-12-05T10:00:00.000Z",
    products: ["khizana"],
    ...overrides,
  };
}

function harness({ coupons = [couponFixture()] } = {}) {
  const elements = new Map();
  const productBoxes = ["khizana", "dhura", "darb", "mihwer", "myschool", "bundle"]
    .map((slug) => Object.assign(fakeElement(), { value: slug, checked: false }));
  const document = {
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, fakeElement(id));
      return elements.get(id);
    },
    createElement: () => fakeElement(),
    querySelectorAll(selector) {
      return selector === "[data-coupon-product]" ? productBoxes : [];
    },
  };
  const saved = [];
  const store = {
    isConfigured: () => true,
    currentUser: async () => ({ user: { id: "00000000-0000-4000-8000-000000000001" } }),
    adminAnalytics: async () => ({ products: [], pending_review_items: [] }),
    getRefundRequests: async () => [],
    getActivationEmailStatuses: async () => [],
    getAdminCoupons: async () => coupons,
    getCouponEvents: async () => [
      { code: "EID10", action: "created", created_at: "2026-12-01T10:00:00.000Z" },
    ],
    saveAdminCoupon: async (payload) => {
      saved.push(payload);
      return { code: payload.p_code, action: "updated" };
    },
  };
  const window = {
    document,
    SarhStore: store,
    confirm: () => true,
    prompt: () => "",
  };
  const context = vm.createContext({
    window,
    document,
    console,
    Date,
    Number,
    String,
    Array,
    Set,
    JSON,
    Promise,
    setTimeout,
    clearTimeout,
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, "admin-dashboard.js"), "utf8"), context);
  return { elements, productBoxes, saved };
}

async function flush() {
  await new Promise((resolve) => setTimeout(resolve, 15));
}

test("admin dashboard renders coupons with their state and usage", async () => {
  const { elements } = harness();
  await flush();
  assert.equal(elements.get("dashboard").hidden, false);
  const cards = elements.get("couponList").children;
  assert.equal(cards.length, 1);
  const text = JSON.stringify(cards[0]);
  assert.ok(text.includes("EID10"), "code is shown");
  assert.ok(text.includes("10%"), "discount value is shown");
  assert.ok(text.includes("50"), "global cap is shown");
  assert.match(elements.get("status").textContent, /تم تحميل الإحصاءات/);
});

test("saving a coupon sends an explicit active flag and the selected products", async () => {
  const { elements, productBoxes, saved } = harness();
  await flush();
  elements.get("couponCode").value = "EID-25";
  elements.get("couponType").value = "percent";
  elements.get("couponValue").value = "25";
  elements.get("couponMin").value = "50000";
  elements.get("couponMax").value = "";
  elements.get("couponFrom").value = "";
  elements.get("couponUntil").value = "";
  elements.get("couponActive").checked = true;
  productBoxes[0].checked = true;
  productBoxes[5].checked = true;
  await elements.get("couponForm").listeners.submit({ preventDefault() {} });
  await flush();
  assert.equal(saved.length, 1);
  assert.equal(saved[0].p_code, "EID-25");
  assert.equal(saved[0].p_discount_type, "percent");
  assert.equal(saved[0].p_discount_value, 25);
  assert.equal(saved[0].p_active, true);
  assert.equal(saved[0].p_min_subtotal_iqd, 50000);
  assert.equal(saved[0].p_max_redemptions, null);
  assert.deepEqual([...saved[0].p_products], ["khizana", "bundle"]);
  assert.equal(elements.get("couponCode").value, "", "form resets after save");
  assert.match(elements.get("status").textContent, /كود الخصم لا يمنح ترخيصاً/);
});

test("toggling a coupon keeps its policy and flips only the active state", async () => {
  const { elements, saved } = harness();
  await flush();
  const card = elements.get("couponList").children[0];
  const actions = card.children[card.children.length - 1];
  const toggle = actions.children.find((button) => button.textContent === "تعطيل الكود");
  assert.ok(toggle, "disable button is rendered for an active coupon");
  await toggle.listeners.click();
  await flush();
  assert.equal(saved.length, 1);
  assert.equal(saved[0].p_code, "EID10");
  assert.equal(saved[0].p_active, false);
  assert.equal(saved[0].p_discount_value, 10);
  assert.deepEqual([...saved[0].p_products], ["khizana"]);
  assert.match(elements.get("status").textContent, /تم تعطيل كود EID10/);
});
