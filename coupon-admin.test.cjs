"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = __dirname;
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const couponSql = read("supabase/migrations/202612050001_coupon_admin.sql");

test("coupon administration is restricted to store admins on the server", () => {
  for (const fn of [
    "sarh_admin_list_coupons",
    "sarh_admin_save_coupon",
    "sarh_admin_coupon_events",
  ]) {
    assert.match(couponSql, new RegExp(`create or replace function public\\.${fn}`), fn);
    assert.match(
      couponSql,
      new RegExp(`revoke all on function public\\.${fn}[^;]*from public, anon`),
      `${fn} revoked from anon`,
    );
    assert.match(
      couponSql,
      new RegExp(`grant execute on function public\\.${fn}[^;]*to authenticated`),
      `${fn} granted to authenticated`,
    );
  }
  const adminChecks = couponSql.match(/from public\.store_admins where user_id = v_actor/g) || [];
  assert.ok(adminChecks.length >= 3, "every coupon function checks store_admins membership");
  assert.ok(couponSql.includes("'غير مصرح.'"), "unauthorized calls raise an explicit error");
});

test("discount coupons stay separate from licensing sources", () => {
  assert.ok(!/insert into public\.sarh_licenses/i.test(couponSql), "coupon SQL must not grant licenses");
  assert.ok(!/insert into public\.store_entitlements/i.test(couponSql), "coupon SQL must not issue entitlements");
  assert.ok(!/update public\.store_entitlements/i.test(couponSql), "coupon SQL must not touch entitlements");
  assert.ok(!/gift_codes/i.test(couponSql), "coupon SQL must not touch gift codes");
  assert.ok(couponSql.includes("store_coupon_products"), "coupons apply through the coupon-product table only");
  const admin = read("admin.html");
  assert.ok(admin.includes("أكواد الخصم"), "admin exposes a discount-code section");
  assert.ok(admin.includes("لا تمنح تراخيص"), "admin states coupons do not grant licenses");
  assert.ok(admin.includes("أكواد التفعيل"), "admin distinguishes activation codes");
});

test("coupon validation rejects invalid policies before saving", () => {
  assert.ok(couponSql.includes("p_discount_value not between 1 and 100"), "percent is capped at 100");
  assert.ok(couponSql.includes("p_discount_value < 1 or p_discount_value > 1000000"), "fixed value is bounded");
  assert.ok(couponSql.includes("p_active is null"), "active state must be explicit");
  assert.ok(couponSql.includes("p_max_redemptions < v_existing.redeemed_count"), "global cap cannot drop below usage");
  assert.ok(couponSql.includes("p_valid_until <= p_valid_from"), "validity window is ordered");
  assert.ok(couponSql.includes("public.store_products"), "selected products must be known");
});

test("coupon changes are audited with an actor", () => {
  assert.ok(couponSql.includes("create table if not exists public.store_coupon_events"), "event table");
  assert.ok(couponSql.includes("actor uuid not null references auth.users"), "actor is recorded");
  assert.ok(couponSql.includes("'created'"), "create action recorded");
  assert.ok(couponSql.includes("'disabled'"), "disable action recorded");
  assert.ok(couponSql.includes("insert into public.store_coupon_events"), "save writes an audit row");
  assert.match(couponSql, /enable row level security/, "event table has RLS on");
  assert.match(couponSql, /revoke all on public\.store_coupon_events from public, anon, authenticated/, "events are not client-readable");
});

test("client and dashboard wire the coupon administration RPCs", () => {
  const backend = read("store-backend.js");
  for (const fn of ["sarh_admin_list_coupons", "sarh_admin_save_coupon", "sarh_admin_coupon_events"]) {
    assert.ok(backend.includes(fn), `backend calls ${fn}`);
  }
  assert.ok(backend.includes("getAdminCoupons"), "backend exports getAdminCoupons");
  assert.ok(backend.includes("saveAdminCoupon"), "backend exports saveAdminCoupon");
  assert.ok(backend.includes("getCouponEvents"), "backend exports getCouponEvents");

  const dashboard = read("admin-dashboard.js");
  assert.ok(dashboard.includes("SarhStore.saveAdminCoupon"), "dashboard saves coupons");
  assert.ok(dashboard.includes("SarhStore.getAdminCoupons"), "dashboard lists coupons");
  assert.ok(dashboard.includes("renderCouponEvents"), "dashboard renders the audit trail");
  assert.ok(dashboard.includes("couponActiveInput.checked"), "dashboard sends the explicit active flag");
  assert.ok(dashboard.includes("الحد الأدنى للسلة"), "dashboard explains coupon scope in cart terms");
});

test("admin dashboard links the new script version and section anchors", () => {
  const admin = read("admin.html");
  for (const id of ["couponForm", "couponCode", "couponType", "couponValue", "couponList", "couponEvents"]) {
    assert.ok(admin.includes(`id="${id}"`), `admin has #${id}`);
  }
  assert.ok(admin.includes('value="bundle" data-coupon-product'), "bundle is selectable for coupons");
});
