FROM mcr.microsoft.com/playwright:v1.65.2-noble@sha256:d25b33f3d4d72b7cdc149823ebe8ced8df5d9cd2ceb543cfc92e1bfac071d2e5 AS build

WORKDIR /build/isc-rechnungs-bot

COPY isc-rechnungs-bot/package.json isc-rechnungs-bot/package-lock.json ./
RUN npm ci --no-audit --no-fund

COPY isc-rechnungs-bot/tsconfig.json ./
COPY isc-rechnungs-bot/src ./src
COPY isc-rechnungs-bot/test ./test
COPY isc-rechnungs-bot/scripts ./scripts
COPY isc-news-bot/package.json /build/isc-news-bot/package.json
COPY isc-news-bot/src /build/isc-news-bot/src
COPY isc-news-bot/test /build/isc-news-bot/test
RUN npm run build && npm prune --omit=dev

FROM mcr.microsoft.com/playwright:v1.65.2-noble@sha256:d25b33f3d4d72b7cdc149823ebe8ced8df5d9cd2ceb543cfc92e1bfac071d2e5

ENV NODE_ENV=production \
    TZ=Europe/Berlin \
    HOME=/tmp \
    TMPDIR=/tmp \
    PORT=8080

WORKDIR /app

COPY --from=build /build/isc-rechnungs-bot/package.json ./package.json
COPY --from=build /build/isc-rechnungs-bot/node_modules ./node_modules
COPY --from=build /build/isc-rechnungs-bot/dist/isc-rechnungs-bot/src ./dist/isc-rechnungs-bot/src
COPY --from=build /build/isc-rechnungs-bot/dist/isc-news-bot/src ./dist/isc-news-bot/src

USER 1000:1000

EXPOSE 8080

ENTRYPOINT ["node", "dist/isc-rechnungs-bot/src/main.js"]
