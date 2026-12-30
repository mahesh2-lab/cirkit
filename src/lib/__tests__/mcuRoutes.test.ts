import { afterEach, expect, it, vi } from "vitest";
import { POST as compile } from "../../app/api/mcu/compile/route";
import { POST as session } from "../../app/api/mcu/session/route";
import { POST as legacyCompile } from "../../app/api/arduino/compile/route";
import { POST as installLibrary } from "../../app/api/mcu/libraries/install/route";
import { GET as searchLibraries } from "../../app/api/mcu/libraries/search/route";
import { firmwareToolchainRegistry } from "../../simulation/microcontrollers/core/FirmwareToolchainRegistry";
import { isValidLibraryName, validateLibraryInstallUrl } from "../../simulation/microcontrollers/arduino/missingLibraries";

const auth = vi.hoisted(() => vi.fn());
vi.mock("../../utils/auth", () => ({ getCurrentSession: auth }));
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });

it("never forwards runtime library operations in production", async () => {
  auth.mockResolvedValue({ user: { id: "production-library-test" } });
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("ALLOW_LIBRARY_INSTALL", "true");
  vi.stubEnv("MCU_COMPILER_ALLOW_PRIVATE_HTTP", "true");
  const fetchRunner = vi.spyOn(globalThis, "fetch");
  for (const body of [{ name: "Custom library" }, { url: "https://example.invalid/library.zip" }]) {
    expect((await installLibrary(new Request("http://localhost/api/mcu/libraries/install", {
      method: "POST", body: JSON.stringify(body),
    }))).status).toBe(403);
  }
  const result = await searchLibraries(new Request("http://localhost/api/mcu/libraries/search?q=Wire"));
  expect(result.status).toBe(200);
  expect((await result.json()).results.every((item: { preinstalled: boolean }) => item.preinstalled)).toBe(true);
  expect(fetchRunner).not.toHaveBeenCalled();
});

it("forwards ESP32 but rejects Pico compilation before contacting the isolated runner", async () => {
  auth.mockResolvedValue({ user: { id: "mcu-compile" } });
  vi.stubEnv("ENABLE_ESP32", "false");
  vi.stubEnv("ENABLE_RP2040", "false");
  vi.stubEnv("MCU_COMPILER_RUNNER_URL", "http://localhost:3400");
  vi.stubEnv("MCU_COMPILER_AUTH_TOKEN", "x".repeat(32));
  const fetchRunner = vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
    new Response(JSON.stringify({ error: "Compiler image unavailable" }), { status: 503 })
  );
  for (const handler of [compile, legacyCompile]) {
    for (const selection of [{ boardId: "esp32-devkit-v1" }, { fqbn: "rp2040:rp2040:rpipico" }]) {
      const response = await handler(new Request("http://localhost/api/mcu/compile", {
        method: "POST",
        body: JSON.stringify({ ...selection, files: [{ name: "sketch.ino", content: "void setup() {} void loop() {}" }] }),
      }));
      if ("boardId" in selection) {
        expect(response.status).toBe(503);
        expect(await response.json()).toEqual({ error: "Isolated compiler could not complete the request." });
        const payload = JSON.parse(String(fetchRunner.mock.lastCall?.[1]?.body));
        expect(payload.boardId).toBe(selection.boardId);
      } else {
        expect(response.status).toBe(400);
        expect(await response.json()).toEqual({ error: "Raspberry Pi Pico firmware compilation is not available in this deployment." });
      }
    }
  }
  expect(fetchRunner).toHaveBeenCalledTimes(2);
});

it.each(["false", "true"])("applies the private HTTP opt-in (%s) to both production compile routes", async (optIn) => {
  auth.mockResolvedValue({ user: { id: `production-compiler-${optIn}` } });
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("MCU_COMPILER_RUNNER_URL", "http://host.docker.internal:3400");
  vi.stubEnv("MCU_COMPILER_ALLOW_PRIVATE_HTTP", optIn);
  vi.stubEnv("MCU_COMPILER_AUTH_TOKEN", "x".repeat(32));
  const fetchRunner = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: 503 }));
  for (const handler of [compile, legacyCompile]) {
    const response = await handler(new Request("https://cirkit.test/api/mcu/compile", {
      method: "POST",
      body: JSON.stringify({ boardId: "arduino-uno", files: [{ name: "sketch.ino", content: "void setup() {} void loop() {}" }] }),
    }));
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: optIn === "true" ? "Isolated compiler could not complete the request." : "Compiler runner URL is invalid." });
  }
  expect(fetchRunner).toHaveBeenCalledTimes(optIn === "true" ? 2 : 0);
  if (optIn === "true") {
    expect(fetchRunner).toHaveBeenCalledWith("http://host.docker.internal:3400/v1/compile", expect.objectContaining({
      redirect: "error", headers: {
        "Content-Type": "application/json", Authorization: `Bearer ${"x".repeat(32)}`,
        "X-Compiler-Scope": expect.stringMatching(/^[a-f0-9]{64}$/),
      },
    }));
  }
});

it.each([
  [401, "Unauthorized.", 503, "Isolated compiler authentication failed. Contact support."],
  [429, "Compiler busy.", 429, "Isolated compiler is busy. Please try again shortly."],
  [504, "Compiler job timed out.", 503, "Isolated compiler timed out. Please try again."],
  [503, "ESP32 compiler image is not configured.", 503, "ESP32 compilation is not configured on this server. Contact support."],
  [502, "private engine details", 503, "Isolated compiler could not complete the request."],
] as const)("safely handles compiler runner HTTP %s", async (runnerStatus, error, status, message) => {
  auth.mockResolvedValue({ user: { id: `compiler-failure-${runnerStatus}` } });
  vi.stubEnv("MCU_COMPILER_RUNNER_URL", "http://localhost:3400");
  vi.stubEnv("MCU_COMPILER_AUTH_TOKEN", "x".repeat(32));
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({ error }), { status: runnerStatus }));
  const response = await compile(new Request("http://localhost/api/mcu/compile", {
    method: "POST",
    body: JSON.stringify({ boardId: "esp32-devkit-v1", files: [{ name: "sketch.ino", content: "void setup() {} void loop() {}" }] }),
  }));
  expect(response.status).toBe(status);
  expect(await response.json()).toEqual({ error: message });
});

it("requires a securely configured sandbox runner for ESP32 and Pico", async () => {
  auth.mockResolvedValue({ user: { id: "mcu-session" } });
  vi.stubEnv("ENABLE_ESP32", "false");
  vi.stubEnv("ENABLE_RP2040", "false");
  vi.stubEnv("MCU_SANDBOX_RUNNER_URL", "");
  vi.stubEnv("MCU_SANDBOX_AUTH_TOKEN", "");
  for (const boardId of ["esp32-devkit-v1", "rpi-pico"]) {
    const response = await session(new Request("http://localhost/api/mcu/session", {
      method: "POST", body: JSON.stringify({ action: "create", boardId }),
    }));
    expect(response.status).toBe(501);
    expect(await response.json()).toHaveProperty("error", expect.stringContaining("securely configured"));
  }
});

it.each(["development", "test", "production"] as const)("requires an isolated runner in %s", async (env) => {
  auth.mockResolvedValue({ user: { id: `missing-runner-${env}` } });
  vi.stubEnv("NODE_ENV", env);
  vi.stubEnv("MCU_COMPILER_RUNNER_URL", "");
  vi.stubEnv("MCU_COMPILER_AUTH_TOKEN", "");
  const resolve = vi.spyOn(firmwareToolchainRegistry, "resolveForBoard");
  for (const [handler, url] of [
    [compile, "http://localhost/api/mcu/compile"],
    [legacyCompile, "http://localhost/api/arduino/compile"],
  ] as const) {
    const response = await handler(new Request(url, {
      method: "POST",
      body: JSON.stringify({ boardId: "arduino-uno", files: [{ name: "sketch.ino", content: "void setup() {} void loop() {}" }] }),
    }));
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "An isolated compiler runner is required." });
  }
  expect(resolve).not.toHaveBeenCalled();
});

for (const handler of [compile, session]) {
  it(handler.name + " rejects invalid or oversized requests before starting a job", async () => {
    auth.mockResolvedValue({ user: { id: "test" } });
    const request = (size: number) => new Request("http://localhost/api/mcu", {
      method: "POST", body: "{", headers: { "Content-Length": String(size) },
    });
    expect((await handler(request(1))).status).toBe(400);
    expect((await handler(request(13 * 1024 * 1024))).status).toBe(413);
  });

  it(handler.name + " keeps unexpected failures out of response bodies", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    auth.mockRejectedValueOnce(new Error("internal message"));
    const res = await handler(new Request("http://localhost/api/mcu", { method: "POST" }));
    expect(res.status).toBe(500);
    expect(await res.text()).not.toContain("internal message");
  });
}

it("restricts library install URLs to approved HTTPS hosts and blocks SSRF bypasses", () => {
  expect(validateLibraryInstallUrl("https://github.com/adafruit/DHT-sensor-library").ok).toBe(true);
  expect(validateLibraryInstallUrl("https://downloads.arduino.cc/libraries/github.com/adafruit/DHT.zip").ok).toBe(true);
  expect(validateLibraryInstallUrl("https://example.com/lib.zip").ok).toBe(false);
  expect(validateLibraryInstallUrl("https://2130706433/lib.zip").ok).toBe(false);
  expect(validateLibraryInstallUrl("https://0x7f000001/lib.zip").ok).toBe(false);
  expect(validateLibraryInstallUrl("https://[::ffff:127.0.0.1]/lib.zip").ok).toBe(false);
  expect(validateLibraryInstallUrl("https://100.64.0.1/lib.zip").ok).toBe(false);
  expect(validateLibraryInstallUrl("http://github.com/adafruit/DHT-sensor-library").ok).toBe(false);
  expect(validateLibraryInstallUrl("https://user:pass@github.com/adafruit/DHT-sensor-library").ok).toBe(false);
  expect(isValidLibraryName("../evil")).toBe(false);
  expect(isValidLibraryName("Wire..test")).toBe(false);
  expect(isValidLibraryName("Adafruit SSD1306")).toBe(true);
});
