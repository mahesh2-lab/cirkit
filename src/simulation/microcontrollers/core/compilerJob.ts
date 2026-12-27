/** One job per container. Read JSON from stdin, write the compiler result to stdout.
 * This entry point has no database/auth imports and never runs a network service. */
import "../boards";
import "../toolchains";
import {
  firmwareToolchainRegistry,
  validateFirmwareCompilationRequest,
} from "./FirmwareToolchainRegistry";
import { BUNDLED_ARDUINO_LIBRARY_NAMES, ESP32_ARDUINO_LIBRARY_NAMES } from "../arduino/libraries";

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
  const allowed =
    target.id === "arduino-cli-avr" ||
    (process.env.ALLOW_ESP32 === "true" && target.id === "arduino-cli-esp32");
  if (!allowed)
    throw new Error(
      "Requested toolchain is not enabled in this compiler image.",
    );
  const allowedLibraries = target.id === "arduino-cli-esp32"
    ? ESP32_ARDUINO_LIBRARY_NAMES
    : BUNDLED_ARDUINO_LIBRARY_NAMES;
  // No runtime library downloads: only the core and preinstalled libraries may be used.
  if (
    libraries.some((library) => {
      const key = library.toLowerCase();
      return !allowedLibraries.has(key);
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
