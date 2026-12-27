FROM ghcr.io/pkr-lab/playwright-chromium:1.66.1-sha-05121a4@sha256:368c0777e9f124a8db956e17e62f10667fdf580c4a5d6facf58ae44c567787da AS build

WORKDIR /build/argocd/apps/tech/isc-anwesenheit-bot

COPY argocd/apps/tech/isc-anwesenheit-bot/package.json argocd/apps/tech/isc-anwesenheit-bot/package-lock.json ./
RUN npm ci --no-audit --no-fund

COPY argocd/apps/tech/isc-anwesenheit-bot/tsconfig.json ./
COPY argocd/apps/tech/isc-anwesenheit-bot/src ./src
COPY argocd/apps/tech/isc-anwesenheit-bot/test ./test
COPY libs/isc-common /build/libs/isc-common
RUN npm run build && npm prune --omit=dev

FROM ghcr.io/pkr-lab/playwright-chromium:1.66.1-sha-05121a4@sha256:368c0777e9f124a8db956e17e62f10667fdf580c4a5d6facf58ae44c567787da

ENV NODE_ENV=production \
    TZ=Europe/Berlin \
    HOME=/tmp \
    TMPDIR=/tmp \
    PORT=8080

WORKDIR /app

COPY --from=build /build/argocd/apps/tech/isc-anwesenheit-bot/package.json ./package.json
COPY --from=build /build/argocd/apps/tech/isc-anwesenheit-bot/node_modules ./node_modules
COPY --from=build /build/argocd/apps/tech/isc-anwesenheit-bot/dist/argocd/apps/tech/isc-anwesenheit-bot/src ./dist/argocd/apps/tech/isc-anwesenheit-bot/src
COPY --from=build /build/argocd/apps/tech/isc-anwesenheit-bot/dist/libs/isc-common/src ./dist/libs/isc-common/src

RUN node -e "process.exit(require('fs').existsSync(require('playwright').chromium.executablePath()) ? 0 : 1)"

USER 1000:1000

EXPOSE 8080

ENTRYPOINT ["node", "dist/argocd/apps/tech/isc-anwesenheit-bot/src/main.js"]
