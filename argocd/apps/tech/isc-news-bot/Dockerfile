FROM ghcr.io/pkr-lab/playwright-chromium:1.66.1-sha-05121a4@sha256:368c0777e9f124a8db956e17e62f10667fdf580c4a5d6facf58ae44c567787da AS build

WORKDIR /build

COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

COPY tsconfig.json ./
COPY src ./src
COPY test ./test
COPY scripts ./scripts
RUN npm run build && npm prune --omit=dev

FROM ghcr.io/pkr-lab/playwright-chromium:1.66.1-sha-05121a4@sha256:368c0777e9f124a8db956e17e62f10667fdf580c4a5d6facf58ae44c567787da

ENV NODE_ENV=production \
    TZ=Europe/Berlin \
    HOME=/tmp \
    TMPDIR=/tmp \
    PORT=8080

WORKDIR /app

COPY --from=build /build/package.json ./package.json
COPY --from=build /build/node_modules ./node_modules
COPY --from=build /build/dist/src ./dist/src

RUN node -e "process.exit(require('fs').existsSync(require('playwright').chromium.executablePath()) ? 0 : 1)"

USER 1000:1000

EXPOSE 8080

ENTRYPOINT ["node", "dist/src/main.js"]
