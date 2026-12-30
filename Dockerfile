# syntax=docker/dockerfile:1
FROM node:24-bookworm-slim AS base
WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates openssl \
    && rm -rf /var/lib/apt/lists/*

ENV NEXT_TELEMETRY_DISABLED=1

FROM base AS packages
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm \
    PRISMA_SKIP_POSTINSTALL_GENERATE=true npm ci --prefer-offline --no-audit --no-fund

FROM packages AS dependencies
COPY prisma/schema.prisma ./prisma/schema.prisma
RUN npm run db:generate

# Keep migrations available without shipping test, lint and build tools.
FROM packages AS runtime-deps
RUN --mount=type=cache,target=/root/.npm \
    npm prune --omit=dev --ignore-scripts --no-audit --no-fund \
    && test -x node_modules/.bin/prisma

FROM dependencies AS builder
COPY next.config.mjs postcss.config.mjs tsconfig.json devices.json ./
COPY src ./src
COPY public ./public
RUN --mount=type=cache,target=/app/.next/cache npm run build

# Disposable Linux audit image; never used for the production web container.
FROM dependencies AS verification
COPY next.config.mjs postcss.config.mjs tsconfig.json vitest.config.ts eslint.config.mjs devices.json ./
COPY src ./src
COPY public ./public
RUN npx next typegen && npm run typecheck && npx eslint src

FROM packages AS compiler-bundle
COPY devices.json ./
COPY src ./src
COPY scripts/build-compiler-job.mjs ./scripts/build-compiler-job.mjs
RUN node scripts/build-compiler-job.mjs

FROM node:24-bookworm-slim AS compiler-job
WORKDIR /app

ARG ARDUINO_CLI_VERSION=1.6.0
ARG TARGETARCH
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    ARDUINO_CLI_PATH=/usr/local/bin/arduino-cli \
    ARDUINO_DIRECTORIES_DATA=/opt/arduino/data \
    ARDUINO_DIRECTORIES_USER=/opt/arduino/user \
    ARDUINO_UPDATER_ENABLE_NOTIFICATION=false \
    ARDUINO_METRICS_ENABLED=false \
    MCU_COMPILER_OFFLINE=true

RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl openssl python3 \
    && rm -rf /var/lib/apt/lists/* \
    && case "${TARGETARCH}" in \
        amd64) cli_arch=64bit ;; \
        arm64) cli_arch=ARM64 ;; \
        *) echo "Unsupported Arduino CLI architecture: ${TARGETARCH}" >&2; exit 1 ;; \
    esac \
    && archive="arduino-cli_${ARDUINO_CLI_VERSION}_Linux_${cli_arch}.tar.gz" \
    && url="https://github.com/arduino/arduino-cli/releases/download/v${ARDUINO_CLI_VERSION}" \
    && curl -fsSL "${url}/${archive}" -o "/tmp/${archive}" \
    && curl -fsSL "${url}/${ARDUINO_CLI_VERSION}-checksums.txt" -o /tmp/arduino-checksums.txt \
    && (cd /tmp && grep -F "${archive}" arduino-checksums.txt | sha256sum -c -) \
    && tar -xzf "/tmp/${archive}" -C /usr/local/bin arduino-cli \
    && rm "/tmp/${archive}" /tmp/arduino-checksums.txt \
    && install -d -o node -g node /opt/arduino/data /opt/arduino/user /opt/arduino/esptool-tmp /opt/arduino/precompiled

USER node

# Both supported board cores are installed in one offline job image.
RUN --mount=type=cache,target=/opt/arduino/data/staging,uid=1000,gid=1000 \
    arduino-cli core update-index \
    && arduino-cli core install arduino:avr@1.8.6 \
    && arduino-cli core list

RUN --mount=type=cache,target=/opt/arduino/data/staging,uid=1000,gid=1000 \
    arduino-cli core update-index --additional-urls https://espressif.github.io/arduino-esp32/package_esp32_index.json \
    && arduino-cli core install esp32:esp32@3.3.12 --additional-urls https://espressif.github.io/arduino-esp32/package_esp32_index.json \
    && arduino-cli core list
RUN --mount=type=cache,target=/opt/arduino/data/staging,uid=1000,gid=1000 \
    arduino-cli lib install --no-deps \
    "Adafruit BusIO@1.17.4" "Adafruit Unified Sensor@1.2.0" \
    "Adafruit GFX Library@2.0.1" "Adafruit SSD1306@2.5.18" "Adafruit MCP23017 Arduino Library@2.3.2" \
    "Adafruit LiquidCrystal@2.0.4" "IRremote@4.7.1" \
    "LiquidCrystal I2C@1.1.2" "LiquidCrystal@1.0.7" \
    "Keypad@3.1.1" "Adafruit NeoPixel@1.16.0" "OneWire@2.3.8" \
    "DHT sensor library@1.4.7" "Stepper@1.1.3" "ghostl@1.0.1" "EspSoftwareSerial@8.1.0" "ESP32Servo@6.0.0"

# Build only trusted board cores here. Sketches and mutable cache files stay job-local.
RUN set -eu; \
    mkdir /tmp/seed; \
    printf 'void setup() {}\nvoid loop() {}\n' > /tmp/seed/seed.ino; \
    export ARDUINO_BUILD_CACHE_PATH=/opt/arduino/precompiled; \
    for board in arduino:avr:uno esp32:esp32:esp32; do \
      arduino-cli compile --jobs 2 --fqbn "$board" /tmp/seed; \
    done; \
    test -d "$ARDUINO_BUILD_CACHE_PATH/cores"; \
    rm -rf "$ARDUINO_BUILD_CACHE_PATH/sketches" /tmp/seed

# Copy application compiler code after the expensive toolchain layers for build-cache reuse.
COPY --from=compiler-bundle --chown=node:node /app/dist/compiler-job.mjs /app/compiler-job.mjs
ENTRYPOINT ["node", "/app/compiler-job.mjs"]

# Development-only runner; never used by the production web image.
FROM docker:cli AS compiler-dev-runner
RUN apk add --no-cache nodejs
WORKDIR /app
COPY scripts/compiler-runner.mjs scripts/dev-docker-compiler-runner.mjs ./scripts/
ENTRYPOINT []
CMD ["node", "scripts/dev-docker-compiler-runner.mjs", "--dev-container"]

# Linux AVR integration tests use the same pinned toolchain.
FROM verification AS firmware-verification
COPY --from=compiler-job /usr/local/bin/arduino-cli /usr/local/bin/arduino-cli
COPY --from=compiler-job /opt/arduino /opt/arduino
ENV ARDUINO_CLI_PATH=/usr/local/bin/arduino-cli \
    ARDUINO_DIRECTORIES_DATA=/opt/arduino/data \
    ARDUINO_DIRECTORIES_USER=/opt/arduino/user \
    ARDUINO_UPDATER_ENABLE_NOTIFICATION=false \
    ARDUINO_METRICS_ENABLED=false

# Production application contains no native compiler or MCU toolchains.
FROM base AS runner
ENV NODE_ENV=production
COPY --from=runtime-deps /app/node_modules ./node_modules
COPY --from=dependencies /app/node_modules/.prisma ./node_modules/.prisma
COPY package.json next.config.mjs devices.json ./
COPY prisma ./prisma
COPY public ./public
COPY --from=builder --chown=node:node /app/.next ./.next
COPY --chown=node:node scripts/moderate-community.mjs ./scripts/moderate-community.mjs
USER node
RUN node -e "require('@prisma/client'); require('next')" && ./node_modules/.bin/prisma --version
EXPOSE 3000
CMD ["node", "node_modules/next/dist/bin/next", "start", "--hostname", "0.0.0.0", "--port", "3000"]
