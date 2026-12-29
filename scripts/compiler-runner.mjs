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
const host = process.env.MCU_COMPILER_BIND || "127.0.0.1";
const port = Number(process.env.MCU_COMPILER_PORT || 3400);
const allowLibraryInstall = devDocker || process.env.ALLOW_LIBRARY_INSTALL === "true";
const libsVolume = process.env.MCU_COMPILER_LIBS_VOLUME || "cirkit_arduino_libraries";
const indexVolume = process.env.MCU_COMPILER_INDEX_VOLUME || "cirkit_arduino_index";
const EXTRA_LIBS_DIR = "/opt/arduino/extra-libraries";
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

let libsVolumeReady = null;
function ensureVolumeReady() {
  if (!allowLibraryInstall) return Promise.resolve();
  if (libsVolumeReady) return libsVolumeReady;
  libsVolumeReady = new Promise((resolve) => {
    const init = spawn(engine, [
      "run", "--rm", "--pull=never", "--network=none", "--user=0:0",
      "-v", `${libsVolume}:/mnt/libs`,
      "-v", `${indexVolume}:/mnt/index`,
      "--entrypoint", "sh",
      image,
      "-c", "mkdir -p /mnt/libs /mnt/index && chown 1000:1000 /mnt/libs /mnt/index",
    ], { shell: false, stdio: "ignore" });
    init.on("close", () => resolve());
    init.on("error", () => resolve());
  });
  return libsVolumeReady;
}

function runHelperContainer(args, timeoutMs = 120_000) {
  return new Promise((resolve) => {
    const name = `cirkit-lib-${randomUUID()}`;
    const child = spawn(engine, ["run", "--rm", "--pull=never", "--name", name, ...args], {
      shell: false,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    let finished = false;
    const MAX_LOG = 512 * 1024;
    const done = (result) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      if (result.timedOut) {
        child.kill("SIGKILL");
        removeJob(name);
      }
      resolve(result);
    };
    const timer = setTimeout(() => done({ code: null, stdout, stderr, timedOut: true }), timeoutMs);
    child.stdout.on("data", (chunk) => { if (stdout.length < MAX_LOG) stdout += chunk.toString("utf8"); });
    child.stderr.on("data", (chunk) => { if (stderr.length < MAX_LOG) stderr += chunk.toString("utf8"); });
    child.on("error", (err) => done({ code: null, stdout, stderr: err.message, timedOut: false }));
    child.on("close", (code) => done({ code, stdout, stderr, timedOut: false }));
  });
}

async function searchLibraries(body, response) {
  if (!allowLibraryInstall) return reply(response, 403, { error: "Library search via runner is disabled in this deployment." });
  let request;
  try {
    request = JSON.parse(body.toString("utf8"));
  } catch {
    return reply(response, 400, { error: "Invalid JSON payload." });
  }
  const query = typeof request?.query === "string" ? request.query.trim() : "";
  if (!query || query.length > 80 || !/^[A-Za-z0-9 _.-]+$/.test(query)) {
    return reply(response, 400, { error: "Invalid search query." });
  }
  await ensureVolumeReady();
  // Strip header extension for broader matches in Arduino Library Manager.
  const searchTerm = query.replace(/\.(h|hpp)$/i, "").replace(/[_-]+/g, " ").trim() || query;
  const result = await runHelperContainer([
    "--user=1000:1000", "--memory=512m", "--cpus=1",
    "-v", `${indexVolume}:/opt/arduino/index`,
    "--env=HOME=/tmp", "--env=TMPDIR=/tmp",
    "--env=ARDUINO_DIRECTORIES_DATA=/opt/arduino/index",
    "--env=ARDUINO_UPDATER_ENABLE_NOTIFICATION=false",
    "--env=ARDUINO_METRICS_ENABLED=false",
    "--entrypoint", "arduino-cli",
    image,
    "lib", "search", searchTerm, "--format", "json",
  ], 45_000);
  if (result.timedOut || result.code !== 0) {
    return reply(response, 502, { error: "Could not search the Arduino library index.", results: [] });
  }
  try {
    const parsed = JSON.parse(result.stdout || "{}");
    const libs = Array.isArray(parsed.libraries) ? parsed.libraries : [];
    const results = libs.slice(0, 15).map((lib) => {
      const latest = lib.latest || {};
      const includes = Array.isArray(latest.provides_includes) ? latest.provides_includes : [];
      return {
        name: String(lib.name || ""),
        include: String(includes[0] || `${String(lib.name || "").replace(/\s+/g, "_")}.h`),
        includes: includes.map(String),
        description: String(latest.sentence || latest.paragraph || ""),
        author: latest.author ? String(latest.author) : undefined,
        version: latest.version ? String(latest.version) : undefined,
        website: latest.website ? String(latest.website) : undefined,
      };
    }).filter((entry) => entry.name);
    return reply(response, 200, { ok: true, results });
  } catch {
    return reply(response, 502, { error: "Invalid library search response.", results: [] });
  }
}

async function installLibrary(body, response) {
  if (!allowLibraryInstall) return reply(response, 403, { error: "Runtime library installation is disabled in this deployment." });
  let request;
  try {
    request = JSON.parse(body.toString("utf8"));
  } catch {
    return reply(response, 400, { error: "Invalid JSON payload." });
  }
  const name = typeof request?.name === "string" ? request.name.trim() : "";
  const url = typeof request?.url === "string" ? request.url.trim() : "";
  await ensureVolumeReady();

  if (url) {
    let parsedUrl;
    try { parsedUrl = new URL(url); } catch { return reply(response, 400, { error: "Invalid URL." }); }
    if (parsedUrl.protocol !== "https:") return reply(response, 400, { error: "Only HTTPS URLs are allowed." });
    const hostLower = parsedUrl.hostname.toLowerCase();
    if (hostLower === "localhost" || hostLower === "127.0.0.1" || hostLower === "::1" || hostLower.endsWith(".local")) {
      return reply(response, 400, { error: "Private or local URLs are not allowed." });
    }
    const ghMatch = hostLower === "github.com"
      ? parsedUrl.pathname.replace(/\/+$/, "").match(/^\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?$/)
      : null;
    const downloadUrl = ghMatch
      ? `https://github.com/${ghMatch[1]}/${ghMatch[2]}/archive/HEAD.zip`
      : parsedUrl.href;
    const suggestedName = name || (ghMatch ? ghMatch[2] : "Custom Library");
    const result = await runHelperContainer([
      "--user=1000:1000", "--memory=512m", "--cpus=1",
      "-v", `${libsVolume}:/opt/arduino/extra-user/libraries`,
      "-v", `${indexVolume}:/opt/arduino/index`,
      "--env=HOME=/tmp", "--env=TMPDIR=/tmp",
      "--env=ARDUINO_DIRECTORIES_DATA=/opt/arduino/index",
      "--env=ARDUINO_DIRECTORIES_USER=/opt/arduino/extra-user",
      "--env=ARDUINO_LIBRARY_ENABLE_UNSAFE_INSTALL=true",
      "--env=ARDUINO_UPDATER_ENABLE_NOTIFICATION=false",
      "--env=ARDUINO_METRICS_ENABLED=false",
      "--entrypoint", "sh",
      image,
      "-c",
      'curl -fsSL --max-filesize 26214400 --max-time 60 -o /tmp/library.zip "$1" && arduino-cli lib install --zip-path /tmp/library.zip && rm -f /tmp/library.zip',
      "sh",
      downloadUrl,
    ], 120_000);
    if (result.timedOut || result.code !== 0) {
      return reply(response, 400, {
        ok: false,
        error: result.timedOut
          ? "Library installation timed out."
          : (result.stderr || result.stdout || "Failed to install library from URL.").trim().slice(0, 600),
      });
    }
    return reply(response, 200, { ok: true, libraryName: suggestedName, message: `Installed library from ${url}.` });
  }

  if (!name || !/^[A-Za-z0-9][A-Za-z0-9 _.-]{0,79}$/.test(name)) {
    return reply(response, 400, { error: "Invalid library name." });
  }
  const result = await runHelperContainer([
    "--user=1000:1000", "--memory=512m", "--cpus=1",
    "-v", `${libsVolume}:/opt/arduino/extra-user/libraries`,
    "-v", `${indexVolume}:/opt/arduino/index`,
    "--env=HOME=/tmp", "--env=TMPDIR=/tmp",
    "--env=ARDUINO_DIRECTORIES_DATA=/opt/arduino/index",
    "--env=ARDUINO_DIRECTORIES_USER=/opt/arduino/extra-user",
    "--env=ARDUINO_UPDATER_ENABLE_NOTIFICATION=false",
    "--env=ARDUINO_METRICS_ENABLED=false",
    "--entrypoint", "arduino-cli",
    image,
    "lib", "install", name,
  ], 120_000);
  if (result.timedOut || result.code !== 0) {
    return reply(response, 400, {
      ok: false,
      error: result.timedOut
        ? "Library installation timed out."
        : (result.stderr || result.stdout || `Failed to install library "${name}".`).trim().slice(0, 600),
    });
  }
  return reply(response, 200, { ok: true, libraryName: name, message: `Installed "${name}".` });
}

async function compile(body, response) {
  let request;
  try {
    request = JSON.parse(body.toString("utf8"));
  } catch {
    return reply(response, 400, { error: "Invalid JSON payload." });
  }
  const esp32 = request?.toolchainId === "arduino-cli-esp32";
  if (esp32 && !esp32Image) return reply(response, 503, { error: "ESP32 compiler image is not configured." });
  if (allowLibraryInstall) await ensureVolumeReady();
  return new Promise((resolve) => {
    const name = `cirkit-job-${randomUUID()}`;
    const extraLibMounts = allowLibraryInstall
      ? ["-v", `${libsVolume}:${EXTRA_LIBS_DIR}:ro`, `--env=ARDUINO_EXTRA_LIBRARIES_DIR=${EXTRA_LIBS_DIR}`]
      : [];
    const child = spawn(engine, [
      "run", "--rm", "--pull=never", "--name", name,
      "--network=none", "--read-only", "--cap-drop=ALL",
      ...(devDocker ? [] : ["--http-proxy=false", "--read-only-tmpfs=false"]),
      "--security-opt=no-new-privileges", "--user=1000:1000",
      esp32 ? "--memory=1536m" : "--memory=768m", esp32 ? "--cpus=2" : "--cpus=1",
      esp32 ? "--pids-limit=128" : "--pids-limit=96",
      ...(devDocker ? [] : [esp32 ? "--timeout=310" : "--timeout=110"]), "--log-driver=none",
      // ESP32's PyInstaller-bundled esptool extracts libpython.so into /tmp, which requires exec (AVR stays noexec).
      `--tmpfs=/tmp:rw,nosuid,nodev,${esp32 && devDocker ? "exec" : "noexec"},size=${esp32 ? 512 : 256}m,mode=1777`,
      "--env=HOME=/tmp", "--env=TMPDIR=/tmp", "--env=MCU_COMPILER_OFFLINE=true",
      ...extraLibMounts,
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
  const isCompile = request.url === "/v1/compile";
  const isSearch = request.url === "/v1/libraries/search";
  const isInstall = request.url === "/v1/libraries/install";
  if (request.method !== "POST" || (!isCompile && !isSearch && !isInstall)) return reply(response, 404, { error: "Not found." });
  if (!authorized(request)) return reply(response, 401, { error: "Unauthorized." });
  if (isCompile && active >= 2) return reply(response, 429, { error: "Compiler busy." });
  if (Number(request.headers["content-length"]) > MAX_INPUT) return reply(response, 413, { error: "Request too large." });
  if (isCompile) active++;
  try {
    const chunks = [];
    let bytes = 0;
    for await (const chunk of request) {
      bytes += chunk.length;
      if (bytes > MAX_INPUT) return reply(response, 413, { error: "Request too large." });
      chunks.push(chunk);
    }
    const payload = Buffer.concat(chunks);
    if (isSearch) await searchLibraries(payload, response);
    else if (isInstall) await installLibrary(payload, response);
    else await compile(payload, response);
  } catch {
    if (!response.destroyed && !response.writableEnded) reply(response, 400, { error: "Invalid request." });
  } finally {
    if (isCompile) active--;
  }
});
server.requestTimeout = 15_000;
server.headersTimeout = 10_000;
server.listen(port, host, () => console.log(`${engine} compiler runner listening on ${host}:${port}`));
