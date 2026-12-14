FROM node:24-slim

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY src ./src
COPY public ./public

ENV CRM_DB_PATH=/data/crm.db
EXPOSE 3873

CMD ["node", "src/server.ts"]
