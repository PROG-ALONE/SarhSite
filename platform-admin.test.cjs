"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = __dirname;
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const sql = read("supabase/migrations/202612150001_platform_admin.sql");

test("platform admin tables exist with RLS", () => {
  for (const t of [
    "platform_roles",
    "platform_user_roles",
    "platform_products",
    "platform_page_sections",
    "platform_settings",
    "platform_audit_log",
  ]) {
    assert.match(sql, new RegExp(`create table if not exists public\\.${t}`), t);
  }
  const rlsCount = (sql.match(/enable row level security/g) || []).length;
  assert.ok(rlsCount >= 6, "RLS enabled on platform tables");
});

test("platform admin functions are server-guarded", () => {
  const fns = [
    "sarh_admin_list_products",
    "sarh_admin_save_product",
    "sarh_admin_delete_product",
    "sarh_admin_list_sections",
    "sarh_admin_save_section",
    "sarh_admin_delete_section",
    "sarh_admin_list_users",
    "sarh_admin_assign_role",
    "sarh_admin_revoke_role",
    "sarh_admin_get_settings",
    "sarh_admin_save_setting",
    "sarh_admin_save_settings",
    "sarh_admin_list_audit",
  ];
  for (const fn of fns) {
    assert.match(sql, new RegExp(`create or replace function public\\.${fn}`), fn);
  }
  const checks = (sql.match(/sarh_is_platform_admin\(\)/g) || []).length;
  assert.ok(checks >= 10, "functions check platform admin membership");
});

test("platform admin functions revoked from anon and granted to authenticated", () => {
  assert.match(sql, /revoke all on function public\.sarh_admin_list_products\(\) from public, anon/);
  assert.match(sql, /grant execute on function public\.sarh_admin_list_products\(\) to authenticated/);
  assert.match(sql, /revoke all on function public\.sarh_admin_list_audit\(integer\) from public, anon/);
  assert.match(sql, /grant execute on function public\.sarh_admin_list_audit\(integer\) to authenticated/);
});

test("platform audit log records actors", () => {
  assert.match(sql, /create table if not exists public\.platform_audit_log/);
  assert.match(sql, /actor uuid references auth\.users/);
  assert.match(sql, /insert into public\.platform_audit_log/);
});

test("client wires platform admin RPCs", () => {
  const backend = read("store-backend.js");
  for (const fn of [
    "sarh_admin_list_products",
    "sarh_admin_save_product",
    "sarh_admin_delete_product",
    "sarh_admin_list_sections",
    "sarh_admin_save_section",
    "sarh_admin_delete_section",
    "sarh_admin_list_users",
    "sarh_admin_assign_role",
    "sarh_admin_revoke_role",
    "sarh_admin_get_settings",
    "sarh_admin_save_setting",
    "sarh_admin_save_settings",
    "sarh_admin_list_audit",
    "get_platform_products",
    "get_platform_page_sections",
  ]) {
    assert.ok(backend.includes(fn), `backend calls ${fn}`);
  }
  for (const exp of [
    "listPlatformProducts",
    "savePlatformProduct",
    "deletePlatformProduct",
    "listPlatformSections",
    "savePlatformSection",
    "deletePlatformSection",
    "listPlatformUsers",
    "assignPlatformRole",
    "revokePlatformRole",
    "getPlatformSettings",
    "savePlatformSetting",
    "savePlatformSettings",
    "listPlatformAudit",
  ]) {
    assert.ok(backend.includes(exp), `backend exports ${exp}`);
  }
});

test("platform admin page exists", () => {
  const html = read("platform-admin.html");
  for (const id of ["productForm", "sectionForm", "userList", "settingForm", "auditList"]) {
    assert.ok(html.includes(`id="${id}"`), `platform admin has #${id}`);
  }
});
