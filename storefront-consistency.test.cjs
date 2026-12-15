"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = __dirname;
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const prices = { khizana: 45000, dhura: 35000, darb: 40000, mihwer: 17500, myschool: 25000 };

test("store prices match the catalog and product pages", () => {
  const cart = read("store-cart.js");
  const index = read("index.html");
  for (const [slug, price] of Object.entries(prices)) {
    assert.match(cart, new RegExp(`${slug}: ${price}`), `cart price for ${slug}`);
    assert.ok(index.includes(`${price.toLocaleString("en-US")} د.ع`), `catalog price for ${slug}`);
    assert.ok(read(`products/${slug}.html`).includes(`data-fmt="${price}"`), `product price for ${slug}`);
  }
});

test("product pages link to help and do not promise the bundle", () => {
  for (const slug of Object.keys(prices)) {
    const page = read(`products/${slug}.html`);
    assert.ok(page.includes('href="../help.html"'), `${slug} links to help`);
    assert.ok(page.includes("عرض المنتج في المتجر"), `${slug} has a product-level store CTA`);
    assert.ok(!page.includes("اختر الباقة من صفحة المتجر"), `${slug} must not send buyers to the bundle`);
  }
});

test("admin sign-in link targets the account page", () => {
  const admin = read("admin.html");
  assert.ok(admin.includes('href="account.html" hidden'), "admin login link");
  assert.ok(!admin.includes("index.html#account"), "admin must not link to a missing anchor");
});

test("help page covers every licensing section and links the license center", () => {
  const help = read("help.html");
  for (const id of ["status", "trial", "codes", "licenses", "account", "refunds", "email", "support"]) {
    assert.ok(help.includes(`id="${id}"`), `help section ${id}`);
  }
  assert.ok(help.includes("account.html#licenses"), "help links the license center");
  assert.ok(!help.includes("mailto:"), "help must not invent a support email");
  assert.ok(read("index.html").includes('href="help.html"'), "catalog footer links help");
  assert.ok(read("account.html").includes('id="licenses"'), "account license section anchor");
});
