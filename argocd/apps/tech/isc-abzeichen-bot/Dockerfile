FROM mcr.microsoft.com/playwright:v1.66.0-noble@sha256:34fd38488e4367bb217f88795119f8f07eb2822ee8684d7f24d3430945319bbe AS build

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

FROM mcr.microsoft.com/playwright:v1.66.0-noble@sha256:34fd38488e4367bb217f88795119f8f07eb2822ee8684d7f24d3430945319bbe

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
