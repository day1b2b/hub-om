FROM node:24-alpine AS base
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

FROM base AS deps
RUN apk add --no-cache libc6-compat openssl
COPY package.json package-lock.json ./
RUN npm ci --include=dev

FROM base AS build
RUN apk add --no-cache libc6-compat openssl
ENV DATABASE_URL=postgresql://build:build@localhost:5432/build?schema=public
ENV OPERATION_DATA_SOURCE=db
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run db:generate
# 코치 안내메일 "메일 쓰기" 버튼이 쓰는 공용 발송 계정(authuser). NEXT_PUBLIC_이라 빌드 타임에
# 주입돼야 클라이언트 번들에 inline된다. Coolify에서 이 값을 빌드타임 env(build variable)로 전달하면
# 버튼이 항상 그 계정 Gmail 작성창으로 열린다. 미설정(빈값)이면 기존대로 브라우저 활성 계정으로 열림.
ARG NEXT_PUBLIC_SKILLFLO_COACH_MAIL_AUTHUSER=""
ENV NEXT_PUBLIC_SKILLFLO_COACH_MAIL_AUTHUSER=$NEXT_PUBLIC_SKILLFLO_COACH_MAIL_AUTHUSER
RUN npm run build

FROM base AS runner
ENV NODE_ENV=production
ENV HOSTNAME=0.0.0.0
ENV PORT=3000

RUN apk add --no-cache libc6-compat openssl \
  && addgroup --system --gid 1001 nodejs \
  && adduser --system --uid 1001 nextjs

COPY --from=build --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=build --chown=nextjs:nodejs /app/.next/static ./.next/static
COPY --from=build --chown=nextjs:nodejs /app/public ./public
COPY --from=deps --chown=nextjs:nodejs /app/node_modules ./node_modules
COPY --from=build --chown=nextjs:nodejs /app/package.json ./package.json
COPY --from=build --chown=nextjs:nodejs /app/prisma.config.ts ./prisma.config.ts
COPY --from=build --chown=nextjs:nodejs /app/prisma ./prisma
COPY --from=build --chown=nextjs:nodejs /app/src ./src
COPY --from=build --chown=nextjs:nodejs /app/scripts ./scripts
COPY --chown=nextjs:nodejs scripts/docker-entrypoint.sh ./docker-entrypoint.sh

RUN chmod +x /app/docker-entrypoint.sh \
  && echo '[]' > /app/om-requests.json \
  && echo '[]' > /app/team-users.json \
  && chown nextjs:nodejs /app/om-requests.json /app/team-users.json

USER nextjs

EXPOSE 3000

ENTRYPOINT ["./docker-entrypoint.sh"]
CMD ["node", "server.js"]
