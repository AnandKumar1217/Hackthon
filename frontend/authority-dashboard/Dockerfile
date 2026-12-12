FROM node:22-alpine AS builder

WORKDIR /workspace
COPY package*.json ./
COPY packages/ ./packages/
COPY apps/authority-dashboard/ ./apps/authority-dashboard/

ARG VITE_API_URL=https://api.floodguard.example.org
ENV VITE_API_URL=$VITE_API_URL
ENV VITE_USE_MOCK=false

RUN npm ci --workspace=@floodguard/design-system --workspace=@floodguard/shared --workspace=@floodguard/authority-dashboard --include-workspace-root
RUN npm run --workspace=@floodguard/authority-dashboard build

FROM nginx:1.27-alpine AS runtime
COPY apps/authority-dashboard/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=builder /workspace/apps/authority-dashboard/dist /usr/share/nginx/html
EXPOSE 80
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1/ || exit 1
