"use strict";

const PRODUCTION_PROJECT_REF = "skdnerwznbdvmzxofngv";
const PRODUCTION_SUPABASE_URL = "https://skdnerwznbdvmzxofngv.supabase.co";

function normalizeUrl(value) {
  if (typeof value !== "string" || value.trim() === "") return null;
  try {
    const url = new URL(value.trim());
    return url.origin + url.pathname.replace(/\/+$/, "");
  } catch {
    return null;
  }
}

function projectRefFromUrl(value) {
  const normalized = normalizeUrl(value);
  if (!normalized) return null;
  try {
    const hostname = new URL(normalized).hostname;
    const firstLabel = hostname.split(".")[0];
    return firstLabel || null;
  } catch {
    return null;
  }
}

function isProductionTarget(options = {}) {
  const url = options.url;
  const projectRef = options.projectRef || projectRefFromUrl(url);
  if (projectRef === PRODUCTION_PROJECT_REF) return true;
  const normalized = normalizeUrl(url);
  return normalized === PRODUCTION_SUPABASE_URL;
}

function requireStagingValidation(options = {}) {
  const url = options.url;
  const projectRef = options.projectRef || projectRefFromUrl(url);
  const stagingValidation = options.stagingValidation;

  if (stagingValidation !== true && stagingValidation !== "true") {
    throw new Error("STAGING_VALIDATION must be explicitly set to true before auth tests.");
  }
  if (!url && !projectRef) {
    throw new Error("A staging Supabase URL or project ref is required.");
  }
  if (url && !normalizeUrl(url)) {
    throw new Error("The Supabase URL is malformed.");
  }
  if (isProductionTarget({ url, projectRef })) {
    throw new Error("Refusing to run auth tests against production Supabase project skdnerwznbdvmzxofngv.");
  }

  return { ok: true, projectRef: projectRef || projectRefFromUrl(url) };
}

function readConfiguredSupabaseUrl(configText) {
  if (typeof configText !== "string") return null;
  const match = configText.match(/supabaseUrl\s*:\s*["']([^"']+)["']/);
  return match ? match[1] : null;
}

module.exports = {
  PRODUCTION_PROJECT_REF,
  PRODUCTION_SUPABASE_URL,
  normalizeUrl,
  projectRefFromUrl,
  isProductionTarget,
  requireStagingValidation,
  readConfiguredSupabaseUrl,
};
