FROM node:22-slim AS build
WORKDIR /srv
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN npm run build && npm prune --omit=dev

FROM node:22-slim
WORKDIR /srv
ENV NODE_ENV=production
COPY --from=build /srv/package.json ./
COPY --from=build /srv/node_modules ./node_modules
COPY --from=build /srv/dist ./dist
RUN mkdir -p /data && chown node /data
USER node
ENV DATA_DIR=/data PORT=3000 HOST=0.0.0.0
EXPOSE 3000
CMD ["node", "dist/src/index.js"]
