# Production compiler isolation

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:a8fe4acb9c3d584b3c466e248ed8489bc057441f4721f107ba3ef50e6958faec -->

Both web compile routes require an authenticated isolated runner in every environment, including local development. If the runner is missing, misconfigured, or unreachable, compilation returns HTTP 503. For local development, start the isolated runner as described below and set `MCU_COMPILER_RUNNER_URL` and `MCU_COMPILER_AUTH_TOKEN` in the app environment.

<!-- /coderabbit-ai-generated:v1 -->

## Architecture

```text
Browser -> authenticated Next.js API -> private authenticated runner
                                            |
                                            v
                               one rootless Podman container/job
                               (no network, no host mounts, disposable)
```

The application container is built from the Dockerfile's `runner` target and does not contain Arduino CLI. The single `compiler-job` image contains the pinned AVR and ESP32 cores, preinstalled libraries and a bundled stdin/stdout job entry point, not the web server or database configuration. Raspberry Pi Pico firmware compilation is disabled; no RP2040 core is downloaded.

The host runner must execute as a dedicated unprivileged Linux user with rootless Podman and cgroup v2 resource limits functioning. Never mount a Docker or Podman socket into the application, and never run the runner as root.

## Configure on the VPS

1. Install Node.js 24 and rootless Podman on the Linux compiler host. Verify `podman info` shows rootless operation and cgroup v2 with CPU, memory and process constraints available.
2. Under that dedicated user, build the job image:

   ```sh
   podman build --target compiler-job --build-arg TARGETARCH=amd64 -t localhost/cirkit-compiler-job:1 .
   ```

   Use `TARGETARCH=arm64` on ARM64. The build downloads the pinned Arduino CLI, AVR and ESP32 cores, checks the CLI archive checksum, installs the pinned libraries, and bundles the existing compiler implementation.

3. Generate a strong unique runner token (for example, `openssl rand -hex 32`). Store it in the runner service's protected environment and in the application runtime environment. Do not commit it or put it in the compiler image.
4. Configure the runner service with `MCU_COMPILER_AUTH_TOKEN`, `MCU_COMPILER_IMAGE=localhost/cirkit-compiler-job:1`, `MCU_COMPILER_PORT=3400` and a bind address reachable only from the application. For same-host Docker, the host-gateway address can be determined with:

   ```sh
   docker network inspect bridge --format '{{(index .IPAM.Config 0).Gateway}}'
   ```

   Set `MCU_COMPILER_BIND` to the actual appropriate private host address. The default is loopback. Restrict port 3400 with firewall rules to the application network; do not publish it on a public interface. For a separate compiler host, use authenticated HTTPS or an encrypted private network. Run the service under the dedicated user:

   ```sh
   node scripts/compiler-runner.mjs
   ```

   Use a user-level service manager for production persistence. The runner needs only its own token and image configuration, never the app's .env, database URL, or Better Auth secret.

5. In the application runtime `.env`, configure:

   ```dotenv
   MCU_COMPILER_RUNNER_URL=http://host.docker.internal:3400
   MCU_COMPILER_ALLOW_PRIVATE_HTTP=true
   MCU_COMPILER_AUTH_TOKEN=<same strong token>
   BETTER_AUTH_URL=https://<your-production-domain>
   ```

   See [compiler environment example](compiler.env.example). `MCU_COMPILER_ALLOW_PRIVATE_HTTP` defaults to `false`. In production, setting it to `true` permits HTTP only for the exact Docker host-gateway hostname `host.docker.internal` on port `3400`, in addition to the existing loopback allowance. External compiler URLs still require HTTPS. The token authenticates the private HTTP hop but does not encrypt it; do not send it across an untrusted network. The Docker Compose file maps the host-gateway hostname on Linux. Keep the runner bound to the private gateway with firewall access limited to the application network.

6. Deploy the application:

   ```sh
   docker compose -f docker-compose.prod.yml pull cirkit
   docker compose -f docker-compose.prod.yml up -d cirkit
   ```

   Use the GHCR `IMAGE_TAG` matching the release (the GitHub Actions deployment sets it to the commit SHA). The automated application deployment authenticates to GHCR via the read-only, job-scoped GitHub Actions token using SSH stdin and a temporary Docker configuration, removed at the end of deployment. It does not require a permanent Docker registry login on the VPS. For a manual pull of a private image, authenticate separately with package-read permissions. The Compose file and application image must both include the validator change. Changing this application-side URL policy alone does not require rebuilding or restarting the Podman compiler.

## Combined AVR and ESP32 compiler

The GitHub deployment workflow builds and publishes one AMD64 compiler image,
`ghcr.io/<owner>/cirkit-compiler:<compiler-input-hash>`. Its release tag is a SHA-256
fingerprint of the compiler build inputs, board definitions, dependencies and deployment
scripts, not the application commit SHA. An existing image is reused. The compiler
build runs real AVR/ESP32 compilation through an isolated Docker job before publishing
a new image. The compiler deployment connects as `cirkit-compiler`, pulls the image only when needed, switches
the runner, verifies AVR and ESP32 compilation and rejects Pico requests. A failed
verification restores the previous verified release (or stops the first failed release).
The application deployment waits for compiler deployment/verification to succeed.
Both deployments use the same GitHub Actions runner to avoid changing the network
path to `VPS_HOST` between deployments. Configure `VPS_HOST` with the VPS hostname;
OpenSSH selects the available address family without forcing IPv4 or IPv6. The
workflow retries connections and requires strict host-key verification. If neither
address family is reachable, use an IPv6-capable dedicated deployment runner or
restore IPv4 connectivity; do not disable SSH verification.
No Docker or Podman socket is shared with the production application.

### One-time setup for automatic compiler deployment

1. In an administrator shell on the VPS, enable the dedicated user's systemd manager:

   ```sh
   sudo loginctl enable-linger cirkit-compiler
   ```

2. Authorize a dedicated SSH deployment key for `cirkit-compiler` in that user's
   `~/.ssh/authorized_keys`. Add its private key to the GitHub production environment
   secret `VPS_COMPILER_SSH_KEY`. The workflow reuses `VPS_HOST`, `VPS_PORT` and
   `VPS_KNOWN_HOSTS`. Do not grant the compiler user sudo or Docker-group membership.

3. As `cirkit-compiler`, from the updated source checkout, install the managed unit:

   ```sh
   install -d -m 700 ~/.config/systemd/user ~/.config/cirkit
   install -m 600 docs/cirkit-compiler.service ~/.config/systemd/user/cirkit-compiler.service
   systemctl --user daemon-reload
   systemctl --user enable cirkit-compiler.service
   ```

   Use a system-installed Node.js 24 executable available to the user service. If an old
   runner is running independently, stop it before the first managed deployment so it
   does not occupy port 3400. The first release is not started until the workflow deploys it.
   The unit must match the repository template; the workflow checks this before updating.

4. Create `~/.config/cirkit/compiler.env` with mode `600`; use the existing compiler
   token and the actual private bind address already reachable by the application:

   ```dotenv
   MCU_COMPILER_AUTH_TOKEN=<existing-strong-token>
   MCU_COMPILER_BIND=<private-host-gateway-ip>
   MCU_COMPILER_PORT=3400
   ```

   Do not put application secrets in this file. Remove the obsolete
   `MCU_COMPILER_ESP32_IMAGE` setting. The deployment owns the selected image in the
   release's `image.env` and never changes the token or bind settings.

5. If the GHCR package is private, authenticate as `cirkit-compiler` with a token
   that has package-read permission (use the interactive login prompt):

   ```sh
   install -d -m 700 ~/.config/containers
   podman login --authfile ~/.config/containers/auth.json ghcr.io
   ```

6. Push the changes to `main` or run the workflow manually. Subsequent releases
   with the same verified compiler fingerprint skip the compiler pull and restart.
   Old compiler images are retained for rollback; monitor disk space and remove
   superseded images manually only after confirming they are not needed for recovery.

   If the user's systemd bus is unavailable, SSH directly as `cirkit-compiler` after
   enabling lingering. Check `systemctl --user status cirkit-compiler.service` and
   `journalctl --user -u cirkit-compiler.service` for the managed runner.

### Runtime and development
The compiler image seeds Uno and ESP32 cores from a trusted empty sketch. Each
job uses a private writable build directory and can consult the image's immutable
core cache. No writable cache is shared between containers.

The runner reuses successful firmware for ten minutes for the same authenticated
account, request and image. It keeps up to 64 results or 32 MiB in memory. A
runner restart clears them. Requests without an account scope and development
runners with mutable libraries bypass this cache. On a single CPU, one job runs
at a time and additional uncached requests receive HTTP 429.

Run `node --test scripts/check-compiler-cache.mjs` to exercise the runner with
a mock compiler. Linux release verification records first and repeat request
times for each board with a fresh scope and checks identical cached firmware.

Both boards use the same image but retain board-specific resource limits. ESP32 jobs get up to two available CPUs (one on single-CPU hosts),
1536 MiB memory, 512 MiB temporary space and a 310-second container deadline.
Both boards keep the sketch workspace (`/tmp`) mounted `noexec`. Only ESP32 jobs
receive a separate 128 MiB `exec,nosuid,nodev` tmpfs at `/opt/arduino/esptool-tmp`,
used as the Arduino CLI subprocess's `TMPDIR` so the pinned ESP32 esptool can load
its unpacked Python shared libraries. This temporary mount is destroyed with the
job, does not mount any host filesystem, and does not change network, rootless,
read-only root filesystem, capability, or process restrictions. AVR jobs never receive it.
Windows Docker development can use the same image and the Compose development runner:

```sh
docker build --target compiler-job -t localhost/cirkit-compiler-job:1 .
docker compose -f docker-compose.dev.yml up --build
```

Set `MCU_COMPILER_AUTH_TOKEN` in your local `.env` and set the app's runner URL to `http://127.0.0.1:3400`. Compose publishes the development runner on host loopback only. Alternatively run `node scripts/dev-docker-compiler-runner.mjs` directly on the host with the same token and image settings; the direct runner binds loopback.

Run the real firmware acceptance test in a Linux environment with Arduino ESP32 3.3.12 installed:

```sh
CIRKIT_TEST_ESP32_FIRMWARE=true npm test -- src/simulation/microcontrollers/esp32/__tests__/esp32Wasm.test.ts
```

Run the isolated compiler HTTP smoke test with `CIRKIT_AUDIT_ESP32=true` as well.
Until the firmware, browser and isolated Linux tests pass, ESP32 remains experimental.

## Troubleshoot failed compilation

The application logs the upstream HTTP status and toolchain, and the runner logs job failures, container exit codes and coarse engine error categories without including firmware source or authentication tokens. Inspect the application logs and the dedicated runner service journal after reproducing a failure.

From the application checkout on the VPS, test the authenticated runner directly from the running application container (without printing the shared token):

```sh
docker compose -f docker-compose.prod.yml exec -T cirkit node -e 'fetch(new URL("/v1/compile",process.env.MCU_COMPILER_RUNNER_URL),{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+process.env.MCU_COMPILER_AUTH_TOKEN.trim()},body:JSON.stringify({boardId:"arduino-uno",toolchainId:"arduino-cli-avr",targetId:"arduino:avr:uno",files:[{name:"sketch.ino",content:"void setup(){} void loop(){}"}],libraries:[]}),signal:AbortSignal.timeout(125000),redirect:"error"}).then(async r=>{const d=await r.json();console.log({status:r.status,ok:d.ok,error:d.error,stderr:d.ok===false?d.stderr:undefined})}).catch(e=>{console.error(e.message);process.exitCode=1})'
```

HTTP 401 indicates an authentication mismatch; 429 indicates the runner is busy; 504 indicates a timed-out job. HTTP 502 indicates a container or output failure. Verify that `MCU_COMPILER_IMAGE` points to the combined image under the dedicated rootless Podman user (not root). If the compiler job implementation changed, rebuild its image from the matching source revision; runner-script changes only require updating its source and restarting the runner service.

## Limitations and release verification

- AVR and ESP32 share one compiler image. RP2040/Pico compiler requests are rejected; existing simulation code and saved projects are retained.
- Runtime library downloads are disabled in production even if an old `ALLOW_LIBRARY_INSTALL` environment variable is set. Only the baked board core and correctly preinstalled libraries work. Add reviewed, version-pinned libraries at image-build time. Mutable library installation is reserved for the loopback-only, single-user development runner; never expose that runner or its development web app to untrusted users.
- Limits: 2 active jobs, one active compilation per application account, 8 requests per minute per account, 768 MiB memory, one CPU, 96 processes, 256 MiB temporary workspace, and a 110-second container timeout. Application rate limits are in-memory per process; configure a shared rate limiter before scaling horizontally.
- Test an ordinary AVR compile and compile failure, unauthorized runner requests (401), absent runner (503), job timeout/removal, memory limits, network denial, unsupported libraries, and no access to app environment/files. Verify no leaked containers with `podman ps -a`.
- Verify API-origin checks through the deployed HTTPS domain and the browser editor. The baseline CSP blocks framing, objects, and cross-origin forms; a strict script/worker CSP needs a separate compatibility test for Next.js and Monaco.
- Container execution has not been validated in the Windows development sandbox. Do not open the public compiler until the Linux smoke and isolation tests pass.
