FROM node:24-bookworm-slim AS build
WORKDIR /game
COPY package*.json tsconfig.json ./
RUN npm ci
COPY server ./server
RUN npm run build:server && npm prune --omit=dev

FROM node:24-bookworm-slim
WORKDIR /game
ENV NODE_ENV=production HOST=0.0.0.0 PORT=2567 ALLOWED_ORIGINS=https://deadwood-dun.vercel.app
COPY --from=build /game/node_modules ./node_modules
COPY --from=build /game/dist ./dist
COPY package.json ./
COPY server/*.mjs ./server/
COPY js ./js
COPY lib/three.module.min.js ./lib/
USER node
EXPOSE 2567
HEALTHCHECK --interval=30s --timeout=5s CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node","dist/server.js"]
