// Local Docker development uses the same isolated job runner; always binds loopback.
process.argv.push("--dev-docker");
await import("./compiler-runner.mjs");
