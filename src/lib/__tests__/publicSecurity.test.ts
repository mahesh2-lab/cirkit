import { afterEach, describe, expect, it, vi } from "vitest";
import { getPublicProjectFromDb, listPublicProjectsFromDb, prisma, setProjectVisibilityInDb } from "../db";
import { acquireCompilerSlot, rateLimit, trustedRequestOrigin } from "../apiSecurity";
import { compilerRunnerConfig, compileRemotely } from "../../simulation/microcontrollers/core/remoteCompiler";

const secretRow = {
  id: "project-public", userId: "private-account-id", name: "LED circuit", visibility: "PUBLIC",
  publishedAt: new Date(), updatedAt: new Date(), license: "ALL_RIGHTS_RESERVED", moderatedAt: null,
  forkedFromId: null, forkedFromOwnerName: null, user: { name: "Author" },
  parts: [{
    id: "led1", deviceId: "led", name: "private-label", x: 0, y: 0, rotation: 0,
    properties: { color: "red", forwardVoltage: 2, wifiSsid: "private-ssid", wifiPassword: "secret-password",
      wifiRelayUrl: "secret-url", sketchFiles: "private-code", sketchLibraries: "secret-libs",
      compiledHex: "secret-hex", arbitraryKey: "secret-value", maxCurrent: "secret-string" },
  }],
  wires: [], notes: [{ id: "note", x: 0, y: 0, width: 100, height: 80, color: "#fff", text: "private-note" }],
  viewport: { panX: 0, panY: 0, zoom: 1 },
};

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("public project data isolation", () => {
  it("removes secrets and account IDs from public detail and listing but preserves safe settings", async () => {
    vi.spyOn(prisma.project, "findFirst").mockResolvedValue(secretRow);
    vi.spyOn(prisma.project, "findMany").mockResolvedValue([secretRow]);
    const detail = await getPublicProjectFromDb(secretRow.id);
    const list = await listPublicProjectsFromDb({ take: 24 });
    for (const project of [detail, list.projects[0]]) {
      expect(project?.parts[0].properties).toEqual({ color: "red", forwardVoltage: 2 });
      expect(project?.notes).toEqual([]);
      expect(project?.parts[0]).not.toHaveProperty("name");
      expect(project).not.toHaveProperty("userId");
      expect(project?.ownerName).toBe("Author");
      expect(JSON.stringify(project)).not.toMatch(/secret-|private-ssid|private-code|private-note|private-account-id/);
    }
    expect(secretRow.parts[0].properties.wifiPassword).toBe("secret-password");
  });
  it("does not resolve cursors belonging to private projects", async () => {
    const first = vi.spyOn(prisma.project, "findFirst").mockResolvedValue(null);
    expect(await listPublicProjectsFromDb({ take: 24, cursor: "private-id" })).toEqual({ projects: [], nextCursor: null });
    expect(first).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ id: "private-id", visibility: "PUBLIC" }) }));
  });
  it("blocks legacy workspace IDs containing account identifiers", async () => {
    const first = vi.spyOn(prisma.project, "findFirst");
    expect(await getPublicProjectFromDb("workspace-user")).toBeNull();
    expect(first).not.toHaveBeenCalled();
    await expect(setProjectVisibilityInDb({ userId: "user", projectId: "workspace-user", visibility: "PUBLIC" })).rejects.toThrow("Duplicate");
  });
  it("prevents owners from republishing moderated projects or replacing an open license", async () => {
    const first = vi.spyOn(prisma.project, "findFirst").mockResolvedValueOnce({ ...secretRow, moderatedAt: new Date() }).mockResolvedValueOnce({ ...secretRow, license: "CC_BY_SA_4_0" });
    const update = vi.spyOn(prisma.project, "updateMany");
    await expect(setProjectVisibilityInDb({ userId: "owner", projectId: "project-public", visibility: "PUBLIC", license: "CC0" })).rejects.toThrow("restricted");
    await expect(setProjectVisibilityInDb({ userId: "owner", projectId: "project-public", visibility: "PUBLIC", license: "ALL_RIGHTS_RESERVED" })).rejects.toThrow("existing open license");
    expect(first).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "project-public", userId: "owner" } }));
    expect(update).not.toHaveBeenCalled();
  });
});

describe("API security", () => {
  it("accepts only the configured origin for production writes", () => {
    expect(trustedRequestOrigin("https://cirkit.test", "http://internal:3000", "https://cirkit.test", true)).toBe(true);
    expect(trustedRequestOrigin("https://cirkit.test.evil.test", "http://internal:3000", "https://cirkit.test", true)).toBe(false);
    expect(trustedRequestOrigin(null, "https://cirkit.test", "https://cirkit.test", true)).toBe(false);
    expect(trustedRequestOrigin("https://cirkit.test", "https://cirkit.test", undefined, true)).toBe(false);
    expect(trustedRequestOrigin("http://localhost:3000", "http://localhost:3000", undefined, false)).toBe(true);
  });
  it("limits per-user requests, resets windows, and separates users", () => {
    expect(rateLimit("test", "a", 2, 1000, 5000)).toBe(0);
    expect(rateLimit("test", "a", 2, 1000, 5001)).toBe(0);
    expect(rateLimit("test", "a", 2, 1000, 5002)).toBe(1);
    expect(rateLimit("test", "b", 2, 1000, 5002)).toBe(0);
    expect(rateLimit("test", "a", 2, 1000, 6000)).toBe(0);
  });
  it("enforces one compilation per user and two global slots", () => {
    const releaseA = acquireCompilerSlot("slot-a")!;
    const releaseB = acquireCompilerSlot("slot-b")!;
    try {
      expect(acquireCompilerSlot("slot-a")).toBeNull();
      expect(acquireCompilerSlot("slot-c")).toBeNull();
      releaseA();
      const releaseC = acquireCompilerSlot("slot-c");
      expect(releaseC).not.toBeNull();
      releaseC?.();
    } finally { releaseA(); releaseB(); }
  });
});

describe("remote compiler", () => {
  const request = { boardId: "arduino-uno", toolchainId: "arduino-cli-avr" as const, targetId: "arduino:avr:uno", files: [] };
  const token = "test-only-token-32-characters-long";
  const config = { url: "https://runner.test/v1/compile", baseUrl: "https://runner.test", token };
  const productionEnv = { NODE_ENV: "production", MCU_COMPILER_AUTH_TOKEN: token };
  it("fails closed with absent or incomplete runner configuration", () => {
    expect(() => compilerRunnerConfig({})).toThrow("An isolated compiler runner is required.");
    expect(() => compilerRunnerConfig({ ...productionEnv, MCU_COMPILER_RUNNER_URL: "https://runner.test", MCU_COMPILER_AUTH_TOKEN: "weak" })).toThrow("Compiler runner is not securely configured.");
    expect(() => compilerRunnerConfig({ ...productionEnv, MCU_COMPILER_RUNNER_URL: "http://host.docker.internal:3400", MCU_COMPILER_ALLOW_PRIVATE_HTTP: "true", MCU_COMPILER_AUTH_TOKEN: undefined })).toThrow("Compiler runner is not securely configured.");
    expect(() => compilerRunnerConfig({ ...productionEnv, MCU_COMPILER_RUNNER_URL: "http://host.docker.internal:3400", MCU_COMPILER_ALLOW_PRIVATE_HTTP: "true", MCU_COMPILER_AUTH_TOKEN: "x".repeat(31) })).toThrow("Compiler runner is not securely configured.");
    expect(compilerRunnerConfig({ ...productionEnv, MCU_COMPILER_RUNNER_URL: "https://runner.test" })).toEqual(config);
  });
  it.each(["http://localhost:3400", "http://127.0.0.1:3400", "http://[::1]:3400"])("allows production loopback HTTP: %s", (url) => {
    expect(compilerRunnerConfig({ ...productionEnv, MCU_COMPILER_RUNNER_URL: url })).toEqual({ url: `${url}/v1/compile`, baseUrl: url, token });
  });
  it("allows only explicitly opted-in Docker host-gateway HTTP in production", () => {
    const url = "http://host.docker.internal:3400";
    expect(compilerRunnerConfig({ ...productionEnv, MCU_COMPILER_RUNNER_URL: url, MCU_COMPILER_ALLOW_PRIVATE_HTTP: "true" })).toEqual({ url: `${url}/v1/compile`, baseUrl: url, token });
  });
  it.each([undefined, "", "false", "1", "TRUE"])("rejects Docker host-gateway HTTP with opt-in %s", (optIn) => {
    expect(() => compilerRunnerConfig({ ...productionEnv, MCU_COMPILER_RUNNER_URL: "http://host.docker.internal:3400", MCU_COMPILER_ALLOW_PRIVATE_HTTP: optIn })).toThrow("Compiler runner URL is invalid.");
  });
  it.each([
    "http://host.docker.internal", "http://host.docker.internal:3401", "http://runner.test:3400",
    "http://172.17.0.1:3400", "http://host.docker.internal.evil.test:3400", "http://evil-host.docker.internal:3400",
    "http://host.docker.internal.:3400", "http://host.docker.internal:99999", "not a URL",
    "http://user:pass@host.docker.internal:3400", "http://host.docker.internal:3400@evil.test:3400",
    "http://host.docker.internal:3400?query=value", "http://host.docker.internal:3400#fragment",
    "https://user:pass@runner.test", "https://runner.test?query=value", "https://runner.test#fragment",
    "ftp://host.docker.internal:3400",
  ])("rejects invalid or unsafe compiler URL even with opt-in: %s", (url) => {
    expect(() => compilerRunnerConfig({ ...productionEnv, MCU_COMPILER_RUNNER_URL: url, MCU_COMPILER_ALLOW_PRIVATE_HTTP: "true" })).toThrow("Compiler runner URL is invalid.");
  });
  it("authenticates the isolated runner and never follows redirects", async () => {
    const result = { ok: false, boardId: request.boardId, toolchainId: request.toolchainId, fqbn: request.targetId, artifact: null, hex: null, diagnostics: [], stdout: "", stderr: "Error", durationMs: 5 };
    const fetch = vi.fn().mockResolvedValue(Response.json(result));
    vi.stubGlobal("fetch", fetch);
    expect(await compileRemotely(config, request, "intel-hex")).toEqual(result);
    expect(fetch).toHaveBeenCalledWith(config.url, expect.objectContaining({
      redirect: "error", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    }));
  });
  it("rejects mismatched compiler responses", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ ok: false, boardId: "different" })));
    await expect(compileRemotely(config, request, "intel-hex")).rejects.toThrow("Invalid isolated compiler response");
  });
});
