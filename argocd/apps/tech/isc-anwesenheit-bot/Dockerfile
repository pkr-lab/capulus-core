FROM mcr.microsoft.com/playwright:v1.66.0-noble@sha256:34fd38488e4367bb217f88795119f8f07eb2822ee8684d7f24d3430945319bbe AS build

WORKDIR /build/isc-anwesenheit-bot

COPY isc-anwesenheit-bot/package.json isc-anwesenheit-bot/package-lock.json ./
RUN npm ci --no-audit --no-fund

COPY isc-anwesenheit-bot/tsconfig.json ./
COPY isc-anwesenheit-bot/src ./src
COPY isc-anwesenheit-bot/test ./test
COPY isc-news-bot/package.json /build/isc-news-bot/package.json
COPY isc-news-bot/src /build/isc-news-bot/src
COPY isc-news-bot/test /build/isc-news-bot/test
RUN npm run build && npm prune --omit=dev

FROM mcr.microsoft.com/playwright:v1.66.0-noble@sha256:34fd38488e4367bb217f88795119f8f07eb2822ee8684d7f24d3430945319bbe

ENV NODE_ENV=production \
    TZ=Europe/Berlin \
    HOME=/tmp \
    TMPDIR=/tmp \
    PORT=8080

WORKDIR /app

COPY --from=build /build/isc-anwesenheit-bot/package.json ./package.json
COPY --from=build /build/isc-anwesenheit-bot/node_modules ./node_modules
COPY --from=build /build/isc-anwesenheit-bot/dist/isc-anwesenheit-bot/src ./dist/isc-anwesenheit-bot/src
COPY --from=build /build/isc-anwesenheit-bot/dist/isc-news-bot/src ./dist/isc-news-bot/src

USER 1000:1000

EXPOSE 8080

ENTRYPOINT ["node", "dist/isc-anwesenheit-bot/src/main.js"]
