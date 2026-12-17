"use strict";

const fs = require("node:fs");
const path = require("node:path");
const guard = require("./staging-guard.js");

function getArg(name) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

const configPath = getArg("--config") || path.join(process.cwd(), "supabase-config.js");
const urlArg = getArg("--url");
const refArg = getArg("--project-ref");
const stagingValidation = process.env.STAGING_VALIDATION;

let url = urlArg || process.env.SUPABASE_URL || null;
if (!url && fs.existsSync(configPath)) {
  url = guard.readConfiguredSupabaseUrl(fs.readFileSync(configPath, "utf8"));
}

const result = guard.requireStagingValidation({
  url,
  projectRef: refArg,
  stagingValidation,
});

console.log(`Staging guard passed: project ref ${result.projectRef || "unknown"}`);
