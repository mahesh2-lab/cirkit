// Run on the Linux compiler host under an unprivileged rootless Podman user.
// The application never gets access to a container-engine socket or host filesystem.
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { randomUUID, timingSafeEqual } from "node:crypto";

const devDocker = process.argv.includes("--dev-docker");
if (devDocker && process.env.NODE_ENV === "production") {
  throw new Error("--dev-docker cannot be used when NODE_ENV=production.");
}
const engine = devDocker ? "docker" : "podman";
const token = process.env.MCU_COMPILER_AUTH_TOKEN;
const image = process.env.MCU_COMPILER_IMAGE || (devDocker ? "localhost/cirkit-compiler-job-esp32:1" : "localhost/cirkit-compiler-job:1");
const esp32Image = process.env.MCU_COMPILER_ESP32_IMAGE || (devDocker ? image : undefined);
const host = devDocker ? "127.0.0.1" : process.env.MCU_COMPILER_BIND || "127.0.0.1";
const port = Number(process.env.MCU_COMPILER_PORT || 3400);
if ((!devDocker && (process.platform !== "linux" || process.getuid?.() === 0)) || !token || token.length < 32) {
  throw new Error("Run this service on Linux as an unprivileged user with a strong MCU_COMPILER_AUTH_TOKEN.");
}
const authValue = Buffer.from(`Bearer ${token}`);
const MAX_INPUT = 512 * 1024;
const MAX_OUTPUT = 10 * 1024 * 1024;
let active = 0;

function reply(response, status, body) {
  response.writeHead(status, { "content-type": "application/json", "cache-control": "no-store", "x-content-type-options": "nosniff" });
  response.end(JSON.stringify(body));
}

function authorized(request) {
  const supplied = Buffer.from(request.headers.authorization || "");
  return supplied.length === authValue.length && timingSafeEqual(supplied, authValue);
}

function removeJob(name) {
  const cleanup = spawn(engine, ["rm", "--force", ...(devDocker ? [] : ["--ignore"]), name], { stdio: "ignore", shell: false });
  cleanup.on("error", () => {});
}

function compile(body, response) {
  let request;
  try {
    request = JSON.parse(body.toString("utf8"));
  } catch {
    return reply(response, 400, { error: "Invalid JSON payload." });
  }
  const esp32 = request?.toolchainId === "arduino-cli-esp32";
  if (esp32 && !esp32Image) return reply(response, 503, { error: "ESP32 compiler image is not configured." });
  return new Promise((resolve) => {
    const name = `cirkit-job-${randomUUID()}`;
    const child = spawn(engine, [
      "run", "--rm", "--pull=never", "--name", name,
      "--network=none", "--read-only", "--cap-drop=ALL",
      ...(devDocker ? [] : ["--http-proxy=false", "--read-only-tmpfs=false"]),
      "--security-opt=no-new-privileges", "--user=1000:1000",
      esp32 ? "--memory=1536m" : "--memory=768m", esp32 ? "--cpus=2" : "--cpus=1",
      esp32 ? "--pids-limit=128" : "--pids-limit=96",
      ...(devDocker ? [] : [esp32 ? "--timeout=310" : "--timeout=110"]), "--log-driver=none",
      `--tmpfs=/tmp:rw,nosuid,nodev,noexec,size=${esp32 ? 512 : 256}m,mode=1777`,
      "--env=HOME=/tmp", "--env=TMPDIR=/tmp", "--env=MCU_COMPILER_OFFLINE=true",
      "-i", esp32 ? esp32Image : image,
    ], { shell: false, stdio: ["pipe", "pipe", "ignore"] });
    const output = [];
    let size = 0;
    let finished = false;
    function finish(status, result) {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      if (status !== 200) {
        child.kill("SIGKILL");
        removeJob(name);
      }
      if (!response.destroyed && !response.writableEnded) reply(response, status, result);
      resolve();
    }
    const timer = setTimeout(() => finish(504, { error: "Compiler job timed out." }), esp32 ? 315_000 : 115_000);
    response.on("close", () => { if (!response.writableEnded) finish(503, { error: "Client disconnected." }); });
    child.on("error", () => finish(503, { error: "Compiler container could not start." }));
    child.stdin.on("error", () => {});
    child.stdout.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_OUTPUT) finish(502, { error: "Compiler output exceeded its limit." });
      else if (!finished) output.push(chunk);
    });
    child.on("close", (code) => {
      if (code !== 0) return finish(502, { error: "Compiler container failed." });
      try {
        const result = JSON.parse(Buffer.concat(output).toString("utf8"));
        finish(200, result);
      } catch {
        finish(502, { error: "Invalid compiler output." });
      }
    });
    child.stdin.end(body);
  });
}

const server = createServer(async (request, response) => {
  if (request.method !== "POST" || request.url !== "/v1/compile") return reply(response, 404, { error: "Not found." });
  if (!authorized(request)) return reply(response, 401, { error: "Unauthorized." });
  if (active >= 2) return reply(response, 429, { error: "Compiler busy." });
  if (Number(request.headers["content-length"]) > MAX_INPUT) return reply(response, 413, { error: "Request too large." });
  active++;
  try {
    const chunks = [];
    let bytes = 0;
    for await (const chunk of request) {
      bytes += chunk.length;
      if (bytes > MAX_INPUT) return reply(response, 413, { error: "Request too large." });
      chunks.push(chunk);
    }
    await compile(Buffer.concat(chunks), response);
  } catch {
    if (!response.destroyed && !response.writableEnded) reply(response, 400, { error: "Invalid request." });
  } finally {
    active--;
  }
});
server.requestTimeout = 15_000;
server.headersTimeout = 10_000;
server.listen(port, host, () => console.log(`${engine} compiler runner listening on ${host}:${port}`));
