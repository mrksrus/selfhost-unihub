# Build the Android app into the image (1) or leave it out (0); see Stage 3.
ARG UNIHUB_ANDROID=1

# ── Stage 0: Build Chat's MLS module (crypto/chat-mls) ──────────────
# WebAssembly is the same for every platform, so this runs on the build
# machine's own processor.
FROM --platform=$BUILDPLATFORM rust:1.100.0-alpine3.22@sha256:f8ddfd4b265d9a9e7fd7c36821af4a55771aee2ac3894294687a66c709319be9 AS crypto-builder
WORKDIR /build
RUN rustup target add wasm32-unknown-unknown
COPY scripts/install-wasm-bindgen.sh scripts/build-crypto.sh ./scripts/
RUN sh scripts/install-wasm-bindgen.sh /usr/local/bin
COPY crypto ./crypto
RUN sh scripts/build-crypto.sh && sh crypto/collect-notices.sh /build/crypto-dependency-notices.txt \
    && sha256sum src/lib/chat/mls-module/chat_mls_bg.wasm

# ── Stage 1: Build the React frontend ──────────────────────────────
FROM node:26.15.1-alpine@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33 AS frontend-builder

WORKDIR /build

COPY package*.json ./
RUN npm ci

COPY . .
COPY --from=crypto-builder /build/src/lib/chat/mls-module ./src/lib/chat/mls-module
RUN npm run build:frontend
RUN node scripts/collect-frontend-notices.mts /build/frontend-dependency-notices.txt

# ── Stage 2: Compile the API ───────────────────────────────────────
# The compiler is a development dependency; the production image below installs
# only runtime dependencies and copies the compiled CommonJS tree.
FROM node:26.15.1-alpine@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33 AS api-builder
WORKDIR /build/api
COPY api/package*.json ./
RUN npm ci
COPY api/tsconfig.json ./
COPY api/scripts/build.cts ./scripts/build.cts
COPY api/*.ts ./
COPY api/src ./src
RUN npm run build

# ── Stage 3: Build the Android app ────────────────────────────────
# The app is a thin shell around the server's pages (android/), served by this
# image at /downloads/unihub.apk. One APK runs on every phone. Android's build
# tools (aapt2) exist only for x86-64 Linux, so this stage always runs as
# linux/amd64: an ARM build machine needs x86-64 emulation (Docker Desktop has
# it; on Linux: docker run --privileged --rm tonistiigi/binfmt --install amd64).
# --build-arg UNIHUB_ANDROID=0 skips this stage; the web page then offers only
# the web app.
FROM --platform=linux/amd64 eclipse-temurin:21-jdk AS android-1
ENV ANDROID_HOME=/opt/android-sdk
RUN apt-get update && apt-get install -y --no-install-recommends unzip && rm -rf /var/lib/apt/lists/* \
    && curl -fsSL -o /tmp/tools.zip https://dl.google.com/android/repository/commandlinetools-linux-11076708_latest.zip \
    && echo "2d2d50857e4eb553af5a6dc3ad507a17adf43d115264b1afc116f95c92e5e258  /tmp/tools.zip" | sha256sum -c - \
    && mkdir -p "$ANDROID_HOME/cmdline-tools" \
    && unzip -q /tmp/tools.zip -d "$ANDROID_HOME/cmdline-tools" \
    && mv "$ANDROID_HOME/cmdline-tools/cmdline-tools" "$ANDROID_HOME/cmdline-tools/latest" \
    && rm /tmp/tools.zip \
    && yes | "$ANDROID_HOME/cmdline-tools/latest/bin/sdkmanager" --licenses >/dev/null \
    && "$ANDROID_HOME/cmdline-tools/latest/bin/sdkmanager" "platforms;android-36.1" "build-tools;36.0.0" >/dev/null
WORKDIR /build
COPY package.json ./
COPY android ./android
# Signing: see android/scripts/build-apk.sh. Docker's cache ignores secrets, so
# UNIHUB_ANDROID_SIGNER names the key (any text, "none" without one): a new value
# rebuilds the app instead of reusing one signed with another key.
ARG UNIHUB_ANDROID_SIGNER=none
RUN --mount=type=secret,id=android_keystore --mount=type=secret,id=android_keystore_password \
    bash android/scripts/build-apk.sh /out

FROM --platform=$BUILDPLATFORM node:26.15.1-alpine@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33 AS android-0
RUN mkdir /out

FROM android-${UNIHUB_ANDROID} AS android-app

# ── Stage 4: Production image (Nginx + Node.js API) ───────────────
FROM node:26.15.1-alpine@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33

# Install runtime services plus ffmpeg for recording conversion, openssl for S/MIME and temporary build deps for native node modules.
RUN apk add --no-cache nginx wget netcat-openbsd mariadb-client ffmpeg openssl \
    && apk add --no-cache --virtual .build-deps python3 make g++

# ── Set up the API ─────────────────────────────────────────────────
WORKDIR /app

# This label identifies UniHub's project code; bundled components retain their licenses.
LABEL org.opencontainers.image.licenses="PolyForm-Noncommercial-1.0.0"
COPY LICENSE licenses/LICENSING.md licenses/THIRD_PARTY_NOTICES.md /app/licenses/
COPY licenses/third-party /app/licenses/third-party
COPY --from=frontend-builder /build/frontend-dependency-notices.txt /app/licenses/
COPY --from=crypto-builder /build/crypto-dependency-notices.txt /app/licenses/

COPY api/package*.json ./api/
# pdf.js only reads text here (api/src/services/pdf-text-child.ts): no canvas, and just the files that needs.
# Nothing runs a package manager after this step: npm, npx, corepack and yarn leave the image.
RUN cd api && npm ci --omit=dev \
    && rm -rf node_modules/@napi-rs \
    && find node_modules/pdfjs-dist -type f ! -path '*/cmaps/*' ! -path '*/legacy/build/pdf.min.mjs' ! -path '*/legacy/build/pdf.worker.min.mjs' ! -name package.json ! -name LICENSE -delete \
    && apk del .build-deps \
    && rm -rf /usr/local/lib/node_modules /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
       /usr/local/bin/yarn /usr/local/bin/yarnpkg /opt/yarn-* /root/.npm

COPY --from=api-builder /build/api/dist/ ./api/

RUN apk info -v > /app/licenses/alpine-packages.txt \
    && ffmpeg -L > /app/licenses/ffmpeg-license.txt 2>&1

# ── Set up Nginx for the frontend ─────────────────────────────────
COPY docker/nginx/nginx.conf /etc/nginx/nginx.conf
COPY docker/nginx/security-headers.conf /etc/nginx/security-headers.conf
COPY docker/nginx/default.conf /etc/nginx/conf.d/default.conf

# Copy built frontend assets from Stage 1
COPY --from=frontend-builder /build/dist /usr/share/nginx/html

# The Android app and its metadata (empty when built with UNIHUB_ANDROID=0)
COPY --from=android-app /out/ /app/downloads/

# Production mode belongs to the image, not to whoever starts it: the API marks
# its cookies Secure only under NODE_ENV=production (api/src/config.ts), and an
# installer that cannot pass environment variables must not lose that. The
# same goes for the image's own Nginx: every request reaches the API through
# it, so the API reads the visitor's address from the header it sets
# (TRUSTED_PROXY_CIDRS, loopback unless set, names who may set it).
ENV NODE_ENV=production TRUST_PROXY_HEADERS=true

# Started as root, the Node API runs as this unprivileged user (fixed IDs so
# bind mounts can be prepared on the host), the supervisor and Nginx master
# stay root and Nginx drops its workers to the nginx user. Started as another
# user (docker run --user), everything runs as that user (docker/start.sh).
ENV UNIHUB_API_UID=10001 UNIHUB_API_GID=10001
RUN addgroup -S -g 10001 unihub \
    && adduser -S -D -H -h /nonexistent -s /sbin/nologin -u 10001 -G unihub unihub

# A new named volume copies this ownership; start.sh hands over older volumes.
RUN mkdir -p /app/uploads && chown unihub:unihub /app/uploads

# Copy startup script
COPY docker/start.sh /app/start.sh
RUN chmod +x /app/start.sh

# The port when UNIHUB_HTTP_PORT is not set.
EXPOSE 80

# Allow the 300s MariaDB readiness window plus API startup before reporting failures.
HEALTHCHECK --interval=30s --timeout=5s --start-period=360s --retries=3 \
  CMD wget -q -O /dev/null "http://localhost:${UNIHUB_HTTP_PORT:-80}/health" || exit 1

CMD ["/app/start.sh"]
