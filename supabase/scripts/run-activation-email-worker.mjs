import { readFileSync } from "node:fs";
import { join } from "node:path";

function required(name) {
  const value = process.env[name];
  if (!value) throw new Error(`Missing scheduler configuration: ${name}`);
  return value;
}

async function main() {
  const url = new URL(required("SARH_WORKER_URL"));
  const local = process.env.SARH_WORKER_ALLOW_LOCAL === "true" &&
    url.protocol === "http:" && url.hostname === "127.0.0.1";
  if ((!local && (url.protocol !== "https:" || !/^[a-z0-9-]+\.supabase\.co$/i.test(url.hostname))) ||
      url.pathname !== "/functions/v1/store-activation-email" || url.username || url.password ||
      url.search || url.hash) {
    throw new Error("Invalid scheduler endpoint");
  }
  const key = required("SARH_WORKER_PUBLISHABLE_KEY");
  const credentialsDirectory = process.env.CREDENTIALS_DIRECTORY;
  if (!credentialsDirectory) throw new Error("Missing scheduler credentials directory");
  const secret = readFileSync(join(credentialsDirectory, "worker-secret"), "utf8").replace(/\r?\n$/, "");
  if (secret.length < 32 || secret.length > 256 || /[\r\n]/.test(secret) || /[\r\n]/.test(key)) {
    throw new Error("Invalid scheduler credentials");
  }

  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${key}`,
      "apikey": key,
      "x-sarh-worker-secret": secret,
    },
    body: JSON.stringify({ action: "process" }),
    redirect: "error",
    signal: AbortSignal.timeout(110_000),
  });
  if (!response.ok) throw new Error(`Worker returned HTTP ${response.status}`);
  const result = await response.json();
  if (!Number.isInteger(result?.processed) || result.processed < 0 || result.processed > 20) {
    throw new Error("Invalid worker response");
  }
  console.log(`Activation email worker processed ${result.processed} job(s).`);
}

main().catch((error) => {
  const message = error instanceof Error && /^(Missing scheduler configuration: [A-Z_]+|Missing scheduler credentials directory|Invalid scheduler endpoint|Invalid scheduler credentials|Worker returned HTTP \d{3}|Invalid worker response)$/.test(error.message)
    ? error.message
    : "Activation email worker request failed.";
  console.error(message);
  process.exitCode = 1;
});
