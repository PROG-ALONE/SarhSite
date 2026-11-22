import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { mkdtemp, rmdir, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("../scripts/run-activation-email-worker.mjs", import.meta.url));
const secret = "local-worker-secret-for-testing-only-123";
const key = "local-public-key";

async function run(env) {
  const child = spawn(process.execPath, [script], { env: { ...process.env, ...env } });
  let output = "";
  child.stdout.on("data", (chunk) => output += chunk);
  child.stderr.on("data", (chunk) => output += chunk);
  const code = await new Promise((resolve, reject) => {
    child.on("error", reject);
    child.on("close", resolve);
  });
  assert.ok(!output.includes(secret) && !output.includes(key));
  return { code, output };
}

test("scheduler authenticates, limits output, and refuses redirects and bad responses", async () => {
  let calls = 0;
  const server = createServer((request, response) => {
    calls++;
    assert.equal(request.headers["x-sarh-worker-secret"], secret);
    assert.equal(request.headers.authorization, `Bearer ${key}`);
    let data = "";
    request.on("data", (chunk) => data += chunk);
    request.on("end", () => {
      assert.deepEqual(JSON.parse(data), { action: "process" });
      if (calls === 1) response.writeHead(200).end('{"processed":2}');
      else if (calls === 2) response.writeHead(302, { location: "http://127.0.0.1:1/" }).end();
      else if (calls === 3) response.writeHead(403).end(secret);
      else if (calls === 4) response.writeHead(200).end('{"processed":21}');
      else response.writeHead(200).end('{"processed":0}');
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const existingDirectory = process.env.SARH_TEST_CREDENTIALS_DIRECTORY;
  const credentialsDirectory = existingDirectory || await mkdtemp(join(tmpdir(), "sarh-credentials-test-"));
  try {
    if (!existingDirectory) await writeFile(join(credentialsDirectory, "worker-secret"), `${secret}\n`, { mode: 0o600 });
    const env = {
      SARH_WORKER_URL: `http://127.0.0.1:${server.address().port}/functions/v1/store-activation-email`,
      SARH_WORKER_ALLOW_LOCAL: "true",
      SARH_WORKER_PUBLISHABLE_KEY: key,
      CREDENTIALS_DIRECTORY: credentialsDirectory,
    };
    const success = await run(env);
    assert.equal(success.code, 0);
    assert.match(success.output, /processed 2 job/);
    for (let i = 0; i < 3; i++) assert.equal((await run(env)).code, 1);
    assert.equal((await run({ ...env, SARH_WORKER_ALLOW_LOCAL: "false" })).code, 1);
    assert.equal((await run({ ...env, SARH_WORKER_URL: "https://example.com/functions/v1/store-activation-email" })).code, 1);
    const localWithoutCredential = await run({ ...env, CREDENTIALS_DIRECTORY: "" });
    assert.equal(localWithoutCredential.code, 1);
    assert.match(localWithoutCredential.output, /Missing scheduler credentials directory/);
    const remoteWithoutCredential = await run({
      ...env,
      CREDENTIALS_DIRECTORY: "",
      SARH_WORKER_URL: "https://test-project.supabase.co/functions/v1/store-activation-email",
    });
    assert.equal(remoteWithoutCredential.code, 1);
    assert.match(remoteWithoutCredential.output, /Missing scheduler credentials directory/);
    assert.equal(calls, 4);
    const withCredential = await run({
      ...env,
      CREDENTIALS_DIRECTORY: credentialsDirectory,
    });
    assert.equal(withCredential.code, 0);
    assert.match(withCredential.output, /processed 0 job/);
    assert.equal(calls, 5);
    const missing = await run({ ...env, CREDENTIALS_DIRECTORY: join(credentialsDirectory, "missing") });
    assert.equal(missing.code, 1);
    assert.equal(calls, 5);
  } finally {
    if (!existingDirectory) {
      try {
        await unlink(join(credentialsDirectory, "worker-secret"));
      } catch (error) {
        if (error.code !== "ENOENT") throw error;
      }
      await rmdir(credentialsDirectory);
    }
    await new Promise((resolve) => server.close(resolve));
  }
});
