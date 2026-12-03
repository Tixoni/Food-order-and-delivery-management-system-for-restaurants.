# Создано по образцу сервиса catalog. Многоэтапная сборка: инструменты сборки остаются
# в первом образе и в итоговый не попадают.
# Контекст сборки — корень репозитория: сервис зависит от общих пакетов.

# ─────────── Этап 1: сборка ───────────
FROM node:22-alpine AS builder

WORKDIR /app

COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/shared/package.json ./packages/shared/
COPY packages/service-kit/package.json ./packages/service-kit/
COPY packages/contracts/package.json ./packages/contracts/
COPY apps/payment/package.json ./apps/payment/

RUN --mount=type=cache,target=/root/.npm npm ci --fetch-retries=5 --fetch-retry-mintimeout=2000 --fetch-retry-maxtimeout=20000 --no-audit --no-fund

COPY packages ./packages
COPY apps/payment ./apps/payment

RUN npm run build -w @food-delivery/shared \
    && npm run build -w @food-delivery/service-kit \
    && npm run build -w @food-delivery/contracts \
    && npm run build -w @food-delivery/payment \
    && npm prune --omit=dev

# ─────────── Этап 2: выполнение ───────────
FROM node:22-alpine AS runtime

WORKDIR /app
ENV NODE_ENV=production

COPY --from=builder --chown=node:node /app/node_modules ./node_modules
COPY --from=builder --chown=node:node /app/packages/shared/package.json ./packages/shared/
COPY --from=builder --chown=node:node /app/packages/shared/dist ./packages/shared/dist
COPY --from=builder --chown=node:node /app/packages/service-kit/package.json ./packages/service-kit/
COPY --from=builder --chown=node:node /app/packages/service-kit/dist ./packages/service-kit/dist
# Своя версия jose у каркаса не поднимается в корень — без неё сервис не стартует
COPY --from=builder --chown=node:node /app/packages/service-kit/node_modules ./packages/service-kit/node_modules
COPY --from=builder --chown=node:node /app/packages/contracts/package.json ./packages/contracts/
COPY --from=builder --chown=node:node /app/packages/contracts/dist ./packages/contracts/dist
COPY --from=builder --chown=node:node /app/apps/payment/package.json ./apps/payment/
COPY --from=builder --chown=node:node /app/apps/payment/dist ./apps/payment/dist

USER node

EXPOSE 3003

HEALTHCHECK --interval=10s --timeout=3s --start-period=20s --retries=5 \
    CMD node -e "fetch('http://127.0.0.1:3003/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

# Тот же образ запускает и эмулятор провайдера — другой командой:
#   node apps/payment/dist/provider-emulator/main.js
CMD ["node", "apps/payment/dist/main.js"]
