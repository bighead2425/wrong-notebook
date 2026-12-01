FROM node:22-alpine AS base

# Install dependencies only when needed
FROM base AS deps
# Check https://github.com/nodejs/docker-node/tree/b4117f9333da4138b03a546ec926ef50a31506c3#nodealpine to understand why libc6-compat might be needed.
RUN apk add --no-cache libc6-compat
WORKDIR /app

# Install dependencies based on the preferred package manager
COPY package.json package-lock.json ./
RUN npm ci

# Rebuild the source code only when needed
FROM base AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .

# Install OpenSSL for Prisma
RUN apk add --no-cache openssl

# Generate Prisma Client and Seed Database
# We temporarily set DATABASE_URL to a local file for the build process to generate the file
ENV DATABASE_URL="file:/app/prisma/dev.db"

# Pre-compile runtime scripts FIRST (needed for tag seeding)
RUN npx tsc scripts/rebuild-system-tags.ts --outDir dist-scripts --esModuleInterop --resolveJsonModule --skipLibCheck --module commonjs --target ES2020

# Initialize database: generate client, run migrations, seed admin user, seed system tags
RUN npx prisma generate \
    && npx prisma migrate deploy \
    && npx prisma db seed \
    && node ./dist-scripts/scripts/rebuild-system-tags.js

# Next.js collects completely anonymous telemetry data about general usage.
# Learn more here: https://nextjs.org/telemetry
# Uncomment the following line in case you want to disable telemetry during the build.
ENV NEXT_TELEMETRY_DISABLED=1

RUN npm run build

# Production image, copy all the files and run next
FROM base AS runner
WORKDIR /app

ENV NODE_ENV=production
# Uncomment the following line in case you want to disable telemetry during runtime.
ENV NEXT_TELEMETRY_DISABLED=1

# ============================================
# 【2026-10-21 如如】**PDF 转图片**（举一反三从收件箱拉取 PDF 用）
#
# 小白试卷宝只能导出 PDF，而"举一反三"整条链路吃的是图片。
# `pdftoppm` 来自 poppler-utils：
#   · 比纯 JS 方案（pdfjs-dist + canvas 原生模块）稳，也不用在 Node 里吃内存；
#   · Alpine 上约 15MB，只在 runner 层装，不影响构建缓存。
# ⚠️ 本地 Windows 没有这个命令 ⇒ 转图接口要给出**明确的**报错（"这个功能只能在 NAS 上用"），
#    而不是抛 ENOENT。
# ============================================
RUN apk add --no-cache poppler-utils

# 部署版本号（= 发版时填的镜像 tag，如 custom-v40）。
# 发版 workflow（.github/workflows/build-docker.yml）用 --build-arg 传进来，
# 经 /api/version 暴露给「设置 → 关于」——
# 这样在 NAS 上跑的是哪一版，打开关于就能看到，不用猜、不会乱。
ARG APP_VERSION=dev
ENV APP_VERSION=$APP_VERSION

# 【2026-10-22】代码提交号 —— 审计时"审的是哪一版"要能自证。
# tag（custom-v114）会被人为填写，commit 不会撒谎；两个一起看才够。
ARG APP_COMMIT=dev
ENV APP_COMMIT=$APP_COMMIT

# Install dependencies and create user
RUN apk add --no-cache su-exec openssl \
    && addgroup --system --gid 1001 nodejs \
    && adduser --system --uid 1001 nextjs

# Copy Prisma CLI and engine files from builder
COPY --from=builder --chown=nextjs:nodejs /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=builder --chown=nextjs:nodejs /app/node_modules/prisma ./node_modules/prisma
COPY --from=builder --chown=nextjs:nodejs /app/node_modules/@prisma ./node_modules/@prisma

COPY --from=builder /app/public ./public

# Automatically leverage output traces to reduce image size
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static

# Copy Prisma schema and migrations for runtime usage if needed (e.g. for migrations)
COPY --from=builder --chown=nextjs:nodejs /app/prisma ./prisma

# Copy config directory for runtime
COPY --from=builder --chown=nextjs:nodejs /app/config ./config

# Copy pre-compiled runtime scripts
COPY --from=builder --chown=nextjs:nodejs /app/dist-scripts ./dist-scripts
COPY --from=builder --chown=nextjs:nodejs /app/scripts/seed-admin.js ./dist-scripts/scripts/seed-admin.js
# 知识图谱导入器（纯 JS，直接复制；数据不进镜像，挂载在 /app/data/kg）
COPY --from=builder --chown=nextjs:nodejs /app/scripts/import-kg.mjs ./scripts/import-kg.mjs

# Create data directory for SQLite persistence
RUN mkdir -p /app/data && chown -R nextjs:nodejs /app/data

# Copy entrypoint script
COPY --chown=nextjs:nodejs --chmod=755 docker-entrypoint.sh ./
# 恢复换库逻辑单独一个文件（entrypoint 里 source 它）——
# 它在启动时动库文件，抽出来才能拿临时目录单独验证。
COPY --chown=nextjs:nodejs --chmod=755 docker-restore.sh ./
COPY --chown=nextjs:nodejs https-server.js ./

EXPOSE 3000

ENV PORT=3000
# set hostname to localhost
ENV HOSTNAME="0.0.0.0"

# Environment variables 
# Point to the persistent data location
ENV DATABASE_URL="file:/app/data/dev.db"
ENV AUTH_TRUST_HOST=true

# Use entrypoint script to handle DB initialization
ENTRYPOINT ["./docker-entrypoint.sh"]
CMD ["node", "server.js"]
