FROM ghcr.io/pkr-lab/playwright-chromium:1.66.1-sha-05121a4@sha256:368c0777e9f124a8db956e17e62f10667fdf580c4a5d6facf58ae44c567787da AS build

WORKDIR /build/isc-nachweis-bot

COPY isc-nachweis-bot/package.json isc-nachweis-bot/package-lock.json ./
RUN npm ci --no-audit --no-fund

COPY isc-nachweis-bot/tsconfig.json ./
COPY isc-nachweis-bot/src ./src
COPY isc-nachweis-bot/test ./test
COPY isc-auskunft-bot/package.json /build/isc-auskunft-bot/package.json
COPY isc-auskunft-bot/src /build/isc-auskunft-bot/src
COPY isc-news-bot/package.json /build/isc-news-bot/package.json
COPY isc-news-bot/src /build/isc-news-bot/src
COPY isc-news-bot/test /build/isc-news-bot/test
RUN npm run build && npm prune --omit=dev

FROM ghcr.io/pkr-lab/playwright-chromium:1.66.1-sha-05121a4@sha256:368c0777e9f124a8db956e17e62f10667fdf580c4a5d6facf58ae44c567787da

ENV NODE_ENV=production \
    TZ=Europe/Berlin \
    HOME=/tmp \
    TMPDIR=/tmp \
    PORT=8080

WORKDIR /app

COPY --from=build /build/isc-nachweis-bot/package.json ./package.json
COPY --from=build /build/isc-nachweis-bot/node_modules ./node_modules
COPY --from=build /build/isc-nachweis-bot/dist/isc-nachweis-bot/src ./dist/isc-nachweis-bot/src
COPY --from=build /build/isc-nachweis-bot/dist/isc-auskunft-bot/src ./dist/isc-auskunft-bot/src
COPY --from=build /build/isc-nachweis-bot/dist/isc-news-bot/src ./dist/isc-news-bot/src

RUN node -e "process.exit(require('fs').existsSync(require('playwright').chromium.executablePath()) ? 0 : 1)"

USER 1000:1000

EXPOSE 8080

ENTRYPOINT ["node", "dist/isc-nachweis-bot/src/main.js"]
