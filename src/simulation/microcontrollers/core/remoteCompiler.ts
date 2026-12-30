import "server-only";
import { createHash } from "node:crypto";
import { readJsonRequestBody } from "../../../utils/requestBody";
import { ToolchainValidationError, type FirmwareCompilationRequest, type FirmwareCompilationResult } from "./FirmwareToolchainRegistry";
import type { FirmwareFormat } from "./types";

export function compilerRunnerConfig(env: Record<string, string | undefined> = process.env) {
  const url = env.MCU_COMPILER_RUNNER_URL?.trim();
  const token = env.MCU_COMPILER_AUTH_TOKEN?.trim();
  if (!url && !token) {
    throw new ToolchainValidationError("An isolated compiler runner is required.", 503);
  }
  if (!url || !token || token.length < 32) {
    throw new ToolchainValidationError("Compiler runner is not securely configured.", 503);
  }
  try {
    const base = new URL(url);
    const isLoopback = base.hostname === "localhost" || base.hostname === "127.0.0.1" || base.hostname === "[::1]";
    const isAllowedHostGateway = env.MCU_COMPILER_ALLOW_PRIVATE_HTTP === "true" &&
      base.hostname === "host.docker.internal" && base.port === "3400";
    if (
      !["http:", "https:"].includes(base.protocol) ||
      (base.protocol === "http:" && env.NODE_ENV === "production" && !isLoopback && !isAllowedHostGateway) ||
      base.username || base.password || base.search || base.hash
    ) throw new Error();
    return {
      url: new URL("/v1/compile", base).href,
      baseUrl: base.origin,
      token,
    };
  } catch {
    throw new ToolchainValidationError("Compiler runner URL is invalid.", 503);
  }
}

export interface RunnerLibrarySearchResult {
  name: string;
  include: string;
  includes?: string[];
  description: string;
  author?: string;
  version?: string;
  website?: string;
}

export async function searchLibrariesRemotely(
  config: { baseUrl: string; token: string },
  query: string
): Promise<RunnerLibrarySearchResult[]> {
  try {
    const response = await fetch(new URL("/v1/libraries/search", config.baseUrl).href, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${config.token}` },
      body: JSON.stringify({ query }),
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(50_000),
    });
    if (!response.ok) return [];
    const parsed = await readJsonRequestBody(response, 512 * 1024);
    if (!parsed.ok || !parsed.value || typeof parsed.value !== "object") return [];
    const results = (parsed.value as { results?: unknown }).results;
    return Array.isArray(results) ? (results as RunnerLibrarySearchResult[]) : [];
  } catch {
    return [];
  }
}

export async function installLibraryRemotely(
  config: { baseUrl: string; token: string },
  payload: { name?: string; url?: string }
): Promise<{ ok: boolean; libraryName?: string; message?: string; error?: string; status: number }> {
  try {
    const response = await fetch(new URL("/v1/libraries/install", config.baseUrl).href, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${config.token}` },
      body: JSON.stringify(payload),
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(125_000),
    });
    const parsed = await readJsonRequestBody(response, 256 * 1024);
    const data = parsed.ok && parsed.value && typeof parsed.value === "object"
      ? (parsed.value as { ok?: boolean; libraryName?: string; message?: string; error?: string })
      : {};
    if (!response.ok || !data.ok) {
      return {
        ok: false,
        error: data.error || "Library installation failed.",
        status: response.status >= 400 ? response.status : 400,
      };
    }
    return {
      ok: true,
      libraryName: data.libraryName,
      message: data.message,
      status: 200,
    };
  } catch {
    return {
      ok: false,
      error: "Compiler runner is unavailable for library installation.",
      status: 503,
    };
  }
}

export async function compileRemotely(
  config: { url: string; token: string },
  request: FirmwareCompilationRequest,
  format: FirmwareFormat,
  userId?: string,
): Promise<FirmwareCompilationResult> {
  let response: Response;
  try {
    response = await fetch(config.url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json", Authorization: `Bearer ${config.token}`,
        ...(userId ? { "X-Compiler-Scope": createHash("sha256").update(userId).digest("hex") } : {}),
      },
      body: JSON.stringify(request),
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(request.toolchainId === 'arduino-cli-esp32' ? 330_000 : 125_000),
    });
  } catch {
    throw new ToolchainValidationError("Isolated compiler is unavailable. Please try again.", 503);
  }
  if (!response.ok) {
    const failure = await readJsonRequestBody(response, 4096);
    const reason = failure.ok && failure.value && typeof failure.value === "object"
      ? (failure.value as { error?: unknown }).error : undefined;
    // Do not expose arbitrary upstream bodies, credentials, or engine diagnostics.
    console.warn("Isolated compiler request failed", { status: response.status, toolchain: request.toolchainId });
    if (response.status === 401 || response.status === 403) {
      throw new ToolchainValidationError("Isolated compiler authentication failed. Contact support.", 503);
    }
    if (response.status === 429) {
      throw new ToolchainValidationError("Isolated compiler is busy. Please try again shortly.", 429);
    }
    if (response.status === 504) {
      throw new ToolchainValidationError("Isolated compiler timed out. Please try again.", 503);
    }
    if (response.status === 503 && reason === "ESP32 compiler image is not configured.") {
      throw new ToolchainValidationError("ESP32 compilation is not configured on this server. Contact support.", 503);
    }
    throw new ToolchainValidationError("Isolated compiler could not complete the request.", 503);
  }
  const result = await readJsonRequestBody(response, 10 * 1024 * 1024);
  if (!result.ok || !result.value || typeof result.value !== "object") {
    throw new ToolchainValidationError("Invalid isolated compiler response.", 502);
  }
  const data = result.value as FirmwareCompilationResult;
  const artifact = data.artifact;
  if (
    typeof data.ok !== "boolean" ||
    data.boardId !== request.boardId || data.toolchainId !== request.toolchainId || data.fqbn !== request.targetId ||
    typeof data.stdout !== "string" || typeof data.stderr !== "string" || !Array.isArray(data.diagnostics) ||
    data.diagnostics.some((diagnostic) => !diagnostic || typeof diagnostic.file !== "string" ||
      !Number.isFinite(diagnostic.line) || !Number.isFinite(diagnostic.column) ||
      typeof diagnostic.message !== "string" || !["error", "warning", "note"].includes(diagnostic.severity)) ||
    typeof data.durationMs !== "number" || !Number.isFinite(data.durationMs) ||
    (data.ok && (!artifact || artifact.boardId !== request.boardId || artifact.toolchainId !== request.toolchainId ||
      artifact.target !== request.targetId || artifact.format !== format || typeof artifact.payload !== "string" ||
      artifact.payload.length > 6 * 1024 * 1024 || artifact.encoding !== (format === "intel-hex" ? "utf-8" : "base64"))) ||
    (artifact?.metadata?.esp32Elf !== undefined && (request.boardId !== 'esp32-devkit-v1' ||
      typeof artifact.metadata.esp32Elf !== 'string' || artifact.metadata.esp32Elf.length > 4 * 1024 * 1024)) ||
    (!data.ok && artifact !== null)
  ) throw new ToolchainValidationError("Invalid isolated compiler response.", 502);
  return { ...data, hex: data.ok && format === "intel-hex" ? artifact?.payload ?? null : null };
}
