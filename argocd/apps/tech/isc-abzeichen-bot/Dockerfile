FROM mcr.microsoft.com/playwright:v1.66.1-noble@sha256:6e51ecafc37cbc4a35e851b5610767561f89e7f0de7d2e91032b74a24f854199 AS build

WORKDIR /build/isc-abzeichen-bot

COPY isc-abzeichen-bot/package.json isc-abzeichen-bot/package-lock.json ./
RUN npm ci --no-audit --no-fund

COPY isc-abzeichen-bot/tsconfig.json ./
COPY isc-abzeichen-bot/src ./src
COPY isc-abzeichen-bot/test ./test
COPY isc-news-bot/package.json /build/isc-news-bot/package.json
COPY isc-news-bot/src /build/isc-news-bot/src
COPY isc-news-bot/test /build/isc-news-bot/test
RUN npm run build && npm prune --omit=dev

FROM mcr.microsoft.com/playwright:v1.66.1-noble@sha256:6e51ecafc37cbc4a35e851b5610767561f89e7f0de7d2e91032b74a24f854199

ENV NODE_ENV=production \
    TZ=Europe/Berlin \
    HOME=/tmp \
    TMPDIR=/tmp \
    PORT=8080

WORKDIR /app

COPY --from=build /build/isc-abzeichen-bot/package.json ./package.json
COPY --from=build /build/isc-abzeichen-bot/node_modules ./node_modules
COPY --from=build /build/isc-abzeichen-bot/dist/isc-abzeichen-bot/src ./dist/isc-abzeichen-bot/src
COPY --from=build /build/isc-abzeichen-bot/dist/isc-news-bot/src ./dist/isc-news-bot/src

USER 1000:1000

EXPOSE 8080

ENTRYPOINT ["node", "dist/isc-abzeichen-bot/src/main.js"]
