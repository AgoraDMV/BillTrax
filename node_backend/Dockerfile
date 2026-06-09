FROM node:20-alpine
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm ci --omit=dev 2>/dev/null || npm ci
COPY . .
EXPOSE 3000
CMD ["node", "server.js"]
