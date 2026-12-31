# Chưa chạy thử lần nào: máy dev không có Docker.

# syntax=docker/dockerfile:1.7
FROM node:22-slim AS builder
WORKDIR /build
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
# Tên miền thật, cần lúc BUILD: thiếu nó thì mọi form POST từ tên miền đó bị 403.
#   docker build --build-arg PUBLIC_SITE_URL=https://your-domain.example .
ARG PUBLIC_SITE_URL=
ENV PUBLIC_SITE_URL=$PUBLIC_SITE_URL
RUN npm run build && npm run build:runner

# `node_modules` không có devDependencies: SSR đọc nó lúc chạy.
FROM node:22-slim AS deps
WORKDIR /deps
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund

# Dịch vụ chạy công thức: bản build gói đủ mọi thứ, không cần `node_modules`.
FROM node:22-slim AS formula-runner
RUN useradd --system --uid 10001 merix
WORKDIR /app
COPY --from=builder /build/package.json ./
COPY --from=builder /build/dist-runner ./dist-runner
USER merix
EXPOSE 8090
CMD ["node", "dist-runner/main.js"]

FROM node:22-slim AS runtime
RUN useradd --system --uid 10001 merix
WORKDIR /app
COPY --from=builder /build/dist ./dist
COPY --from=deps /deps/node_modules ./node_modules
COPY --from=builder /build/package.json ./
# `server.mjs` bỏ X-Forwarded-For do client gửi; bỏ qua nó thì client giả mạo được IP rate limit.
COPY --from=builder /build/server.mjs /build/forwarded.mjs ./
USER merix
ENV HOST=0.0.0.0 PORT=4321 NODE_ENV=production
EXPOSE 4321
CMD ["node", "./server.mjs"]
