// Direct local development binds loopback; Compose supplies --dev-container and publishes loopback only.
process.argv.push("--dev-docker");
await import("./compiler-runner.mjs");
