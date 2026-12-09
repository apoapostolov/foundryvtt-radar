FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:22-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=4173 \
    RADAR_DATA=/data \
    RADAR_FOUNDRY_DATA=/foundry-data
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /app/dist ./dist
COPY server ./server
COPY mcp-server ./mcp-server
VOLUME ["/data", "/foundry-data"]
EXPOSE 4173
CMD ["npm", "start"]
