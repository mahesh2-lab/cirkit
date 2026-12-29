/** One job per container. Read JSON from stdin, write the compiler result to stdout.
 * This entry point has no database/auth imports and never runs a network service. */
import fs from "node:fs/promises";
import "../boards";
import "../toolchains";
import {
  firmwareToolchainRegistry,
  validateFirmwareCompilationRequest,
} from "./FirmwareToolchainRegistry";
import { BUNDLED_ARDUINO_LIBRARY_NAMES, ESP32_ARDUINO_LIBRARY_NAMES } from "../arduino/libraries";

async function loadExtraLibraryNames(): Promise<Set<string>> {
  const dir = process.env.ARDUINO_EXTRA_LIBRARIES_DIR;
  if (!dir) return new Set();
  try {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    const names = new Set<string>();
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      names.add(entry.name.toLowerCase());
      names.add(entry.name.replace(/[_-]+/g, " ").toLowerCase());
    }
    return names;
  } catch {
    return new Set();
  }
}

async function run() {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of process.stdin) {
    size += chunk.length;
    if (size > 512 * 1024) throw new Error("Job request is too large.");
    chunks.push(Buffer.from(chunk));
  }
  const raw = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  const { board, target, files, libraries } =
    validateFirmwareCompilationRequest(raw);
  const allowed = ["arduino-cli-avr", "arduino-cli-rp2040", "arduino-cli-esp32"].includes(target.id);
  if (!allowed)
    throw new Error(
      "Requested toolchain is not enabled in this compiler image.",
    );
  const allowedLibraries = target.id === "arduino-cli-esp32"
    ? ESP32_ARDUINO_LIBRARY_NAMES
    : BUNDLED_ARDUINO_LIBRARY_NAMES;
  const extraLibraries = await loadExtraLibraryNames();
  // No runtime library downloads: only the core, preinstalled, and runner-mounted extra libraries may be used.
  if (
    libraries.some((library) => {
      const key = library.toLowerCase();
      return !allowedLibraries.has(key) && !extraLibraries.has(key);
    })
  ) {
    process.stdout.write(
      JSON.stringify({
        ok: false,
        boardId: board.id,
        toolchainId: target.id,
        fqbn: target.targetId,
        artifact: null,
        hex: null,
        stdout: "",
        stderr:
          "Requested library is not installed in the isolated compiler image.",
        durationMs: 0,
        diagnostics: [
          {
            file: files[0].name,
            line: 1,
            column: 1,
            severity: "error",
            message: "This deployment supports only preinstalled libraries.",
          },
        ],
      }),
    );
    return;
  }
  const { toolchain } = firmwareToolchainRegistry.resolveForBoard(
    board.id,
    target.id,
  );
  const result = await toolchain.compile({
    boardId: board.id,
    toolchainId: target.id,
    targetId: target.targetId,
    files,
    libraries,
  });
  process.stdout.write(JSON.stringify(result));
}

run().catch(() => {
  process.stderr.write("Compiler job failed.\n");
  process.exitCode = 1;
});
