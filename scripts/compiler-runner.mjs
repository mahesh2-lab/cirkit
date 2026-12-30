// Run on the Linux compiler host under an unprivileged rootless Podman user.
// The application never gets access to a container-engine socket or host filesystem.
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { lookup as dnsLookup } from "node:dns/promises";
import { isIP } from "node:net";
import { availableParallelism } from "node:os";

const devDocker = process.argv.includes("--dev-docker");
if (devDocker && process.env.NODE_ENV === "production") {
  throw new Error("--dev-docker cannot be used when NODE_ENV=production.");
}
const engine = devDocker ? "docker" : "podman";
const token = process.env.MCU_COMPILER_AUTH_TOKEN;
const image = process.env.MCU_COMPILER_IMAGE || "localhost/cirkit-compiler-job:1";
const esp32Cpus = Math.min(2, availableParallelism());
// Compose publishes the development container exclusively on host loopback.
const host = devDocker ? (process.argv.includes("--dev-container") ? "0.0.0.0" : "127.0.0.1") : process.env.MCU_COMPILER_BIND || "127.0.0.1";
const port = Number(process.env.MCU_COMPILER_PORT || 3400);
// Only the loopback-only, single-developer runner may mutate its library cache.
const allowLibraryInstall = devDocker && process.env.ALLOW_LIBRARY_INSTALL !== "false";
const ALLOWED_LIBRARY_HOSTS = new Set([
  "github.com",
  "codeload.github.com",
  "objects.githubusercontent.com",
  "raw.githubusercontent.com",
  "downloads.arduino.cc",
]);
const SEARCH_CACHE_TTL_MS = 5 * 60_000;
const SEARCH_CACHE_MAX = 100;
const searchCache = new Map();

function isPrivateIp(address) {
  const addr = String(address || "").toLowerCase();
  const version = isIP(addr);
  if (version === 4) {
    const [a, b] = addr.split(".").map(Number);
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 198 && (b === 18 || b === 19)) ||
      a >= 224
    );
  }
  if (version === 6) {
    return (
      addr === "::" ||
      addr === "::1" ||
      addr.startsWith("fc") ||
      addr.startsWith("fd") ||
      addr.startsWith("fe8") ||
      addr.startsWith("fe9") ||
      addr.startsWith("fea") ||
      addr.startsWith("feb") ||
      addr.startsWith("ff") ||
      addr.startsWith("::ffff:")
    );
  }
  return true;
}

async function validateLibraryDownloadHost(hostname) {
  const hostLower = hostname.toLowerCase();
  if (!ALLOWED_LIBRARY_HOSTS.has(hostLower)) {
    return { ok: false, error: "Only approved library hosts (GitHub and downloads.arduino.cc) are allowed." };
  }
  let records;
  try {
    records = await dnsLookup(hostLower, { all: true });
  } catch {
    return { ok: false, error: "Could not resolve library host." };
  }
  if (!records.length || records.some((record) => isPrivateIp(record.address))) {
    return { ok: false, error: "Library host resolved to a disallowed IP address." };
  }
  return { ok: true };
}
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
let compiling = 0;
const maxCompiles = Math.min(2, availableParallelism());
const cacheBudget = 32 * 1024 * 1024;
const firmwareCache = new Map();
let cacheBytes = 0;
setInterval(() => {
  const now = Date.now();
  for (const [id, entry] of firmwareCache) {
    if (entry.expires > now) break;
    cacheBytes -= entry.data.length;
    firmwareCache.delete(id);
  }
}, 60_000).unref();

// Only the authenticated app supplies the account scope. Never persist source
// or mount a shared writable directory inside a compilation container.
function rememberFirmware(key, result) {
  const data = Buffer.from(JSON.stringify({ ...result, cached: true, durationMs: 0 }));
  if (data.length > MAX_OUTPUT) return;
  const now = Date.now();
  for (const [id, entry] of firmwareCache) {
    if (entry.expires > now && cacheBytes + data.length <= cacheBudget && firmwareCache.size < 64 && id !== key) continue;
    cacheBytes -= entry.data.length;
    firmwareCache.delete(id);
  }
  firmwareCache.set(key, { data, expires: now + 10 * 60_000 });
  cacheBytes += data.length;
}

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

function runHelperContainer(args, timeoutMs = 60_000, response = null) {
  return new Promise((resolve) => {
    const name = `cirkit-lib-${randomUUID()}`;
    const child = spawn(engine, ["run", "--rm", "--pull=never", "--name", name,
      "--read-only", "--log-driver=none",
      "--tmpfs=/tmp:rw,nosuid,nodev,noexec,size=128m,mode=1777",
      "--cap-drop=ALL", "--security-opt=no-new-privileges", "--pids-limit=96", ...args], {
      shell: false,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    let finished = false;
    const MAX_LOG = 512 * 1024;
    const onClose = () => {
      if (!response?.writableEnded) done({ code: null, stdout, stderr: "Client disconnected.", timedOut: false, aborted: true });
    };
    const done = (result) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      if (response) response.off("close", onClose);
      if (result.timedOut || result.aborted) {
        child.kill("SIGKILL");
        removeJob(name);
      }
      resolve(result);
    };
    const timer = setTimeout(() => done({ code: null, stdout, stderr, timedOut: true }), timeoutMs);
    if (response) response.on("close", onClose);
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
  // Strip header extension for broader matches in Arduino Library Manager.
  const searchTerm = query.replace(/\.(h|hpp)$/i, "").replace(/[_-]+/g, " ").trim() || query;
  const cacheKey = searchTerm.toLowerCase();
  const cached = searchCache.get(cacheKey);
  if (cached && Date.now() - cached.at < SEARCH_CACHE_TTL_MS) {
    return reply(response, 200, { ok: true, results: cached.results });
  }
  await ensureVolumeReady();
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
  ], 30_000, response);
  if (result.aborted) return;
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
    if (searchCache.size >= SEARCH_CACHE_MAX) {
      const oldest = searchCache.keys().next().value;
      if (oldest !== undefined) searchCache.delete(oldest);
    }
    searchCache.set(cacheKey, { at: Date.now(), results });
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
    if (parsedUrl.username || parsedUrl.password) return reply(response, 400, { error: "URLs must not contain credentials." });
    const hostCheck = await validateLibraryDownloadHost(parsedUrl.hostname);
    if (!hostCheck.ok) return reply(response, 400, { error: hostCheck.error });
    const hostLower = parsedUrl.hostname.toLowerCase();
    const ghMatch = hostLower === "github.com"
      ? parsedUrl.pathname.replace(/\/+$/, "").match(/^\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?$/)
      : null;
    const downloadUrl = ghMatch
      ? `https://codeload.github.com/${ghMatch[1]}/${ghMatch[2]}/zip/HEAD`
      : parsedUrl.href;
    if (ghMatch) {
      const codeloadCheck = await validateLibraryDownloadHost("codeload.github.com");
      if (!codeloadCheck.ok) return reply(response, 400, { error: codeloadCheck.error });
    }
    const suggestedName = name || (ghMatch ? ghMatch[2] : "Custom Library");
    const result = await runHelperContainer([
      "--user=1000:1000", "--memory=512m", "--cpus=1",
      "-v", `${libsVolume}:/opt/arduino/extra-user/libraries`,
      "-v", `${indexVolume}:/opt/arduino/index`,
      "--env=HOME=/tmp", "--env=TMPDIR=/tmp",
      "--env=ARDUINO_DIRECTORIES_DATA=/opt/arduino/index",
      "--env=ARDUINO_DIRECTORIES_USER=/opt/arduino/extra-user",
      "--env=ARDUINO_UPDATER_ENABLE_NOTIFICATION=false",
      "--env=ARDUINO_METRICS_ENABLED=false",
      "--entrypoint", "sh",
      image,
      "-c",
      'curl -fsSL --proto =https --proto-redir =https --max-redirs 3 --max-filesize 26214400 --max-time 45 -o /tmp/library.zip "$1" && arduino-cli lib install --zip-path /tmp/library.zip && rm -f /tmp/library.zip',
      "sh",
      downloadUrl,
    ], 60_000, response);
    if (result.aborted) return;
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

  if (!name || name.includes("..") || !/^[A-Za-z0-9][A-Za-z0-9 _.-]{0,79}$/.test(name)) {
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
  ], 60_000, response);
  if (result.aborted) return;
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

async function compile(body, response, scope) {
  let request;
  try {
    request = JSON.parse(body.toString("utf8"));
  } catch {
    return reply(response, 400, { error: "Invalid JSON payload." });
  }
  if (!["arduino-cli-avr", "arduino-cli-esp32"].includes(request?.toolchainId)) {
    return reply(response, 400, { error: "Requested toolchain is not enabled in this deployment." });
  }
  const esp32 = request.toolchainId === "arduino-cli-esp32";
  const key = !allowLibraryInstall && typeof scope === "string" && /^[a-f0-9]{64}$/.test(scope)
    ? createHash("sha256").update(image).update("\0").update(scope).update(body).digest("hex") : null;
  const hit = key && firmwareCache.get(key);
  if (hit && hit.expires > Date.now()) {
    return reply(response, 200, JSON.parse(hit.data.toString("utf8")));
  }
  if (allowLibraryInstall) await ensureVolumeReady();
  if (compiling >= maxCompiles) return reply(response, 429, { error: "Compiler busy." });
  compiling++;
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
      esp32 ? "--memory=1536m" : "--memory=768m", `--cpus=${esp32 ? esp32Cpus : 1}`,
      esp32 ? "--pids-limit=128" : "--pids-limit=96",
      ...(devDocker ? [] : [esp32 ? "--timeout=310" : "--timeout=110"]), "--log-driver=none",
      // Keep the sketch workspace noexec for both boards. Only ESP32 needs an
      // executable tmpfs for PyInstaller's extracted Python shared libraries.
      `--tmpfs=/tmp:rw,nosuid,nodev,noexec,size=${esp32 ? 512 : 256}m,mode=1777`,
      ...(esp32 ? [
        "--tmpfs=/opt/arduino/esptool-tmp:rw,nosuid,nodev,exec,size=128m,mode=1777",
        "--env=MCU_COMPILER_ESP32_TMPDIR=/opt/arduino/esptool-tmp",
      ] : []),
      "--env=HOME=/tmp", "--env=TMPDIR=/tmp", "--env=MCU_COMPILER_OFFLINE=true",
      `--env=MCU_COMPILER_JOBS=${esp32 ? esp32Cpus : 1}`,
      ...extraLibMounts,
      "-i", image,
    ], { shell: false, stdio: ["pipe", "pipe", "pipe"] });
    const output = [];
    let size = 0;
    let engineError = "";
    let finished = false;
    function finish(status, result) {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      if (status !== 200) {
        console.warn("Compiler job failed", { job: name, toolchain: esp32 ? "esp32" : "base", status, reason: result.error });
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
    child.stderr.on("data", (chunk) => {
      if (engineError.length < 8192) engineError += chunk.toString("utf8").slice(0, 8192 - engineError.length);
    });
    child.stdout.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_OUTPUT) finish(502, { error: "Compiler output exceeded its limit." });
      else if (!finished) output.push(chunk);
    });
    child.on("close", (code, signal) => {
      if (finished) return;
      if (code !== 0) {
        // Log only fixed categories, never user source or arbitrary subprocess output.
        const category = /image.*(not found|unknown|does not exist)|no such image/i.test(engineError) ? "image missing"
          : /cpu|cgroup|memory|resource limit/i.test(engineError) ? "resource or cgroup configuration"
          : /permission denied|operation not permitted/i.test(engineError) ? "permissions"
          : "unclassified";
        console.warn("Compiler container exited", { job: name, code, signal, category });
        return finish(502, { error: "Compiler container failed." });
      }
      try {
        const result = JSON.parse(Buffer.concat(output).toString("utf8"));
        if (key && result?.ok === true && result.artifact?.payload) rememberFirmware(key, result);
        finish(200, result);
      } catch {
        finish(502, { error: "Invalid compiler output." });
      }
    });
    child.stdin.end(body);
  }).finally(() => { compiling--; });
}

const server = createServer(async (request, response) => {
  const isCompile = request.url === "/v1/compile";
  const isSearch = request.url === "/v1/libraries/search";
  const isInstall = request.url === "/v1/libraries/install";
  if (request.method !== "POST" || (!isCompile && !isSearch && !isInstall)) return reply(response, 404, { error: "Not found." });
  if (!authorized(request)) return reply(response, 401, { error: "Unauthorized." });
  if (!isCompile && !allowLibraryInstall) return reply(response, 403, { error: "Runtime library operations are disabled in production." });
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
    const payload = Buffer.concat(chunks);
    if (isSearch) await searchLibraries(payload, response);
    else if (isInstall) await installLibrary(payload, response);
    else await compile(payload, response, request.headers["x-compiler-scope"]);
  } catch {
    if (!response.destroyed && !response.writableEnded) reply(response, 400, { error: "Invalid request." });
  } finally {
    active--;
  }
});
server.requestTimeout = 15_000;
server.headersTimeout = 10_000;
server.listen(port, host, () => console.log(`${engine} compiler runner listening on ${host}:${port}`));
