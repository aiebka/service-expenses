FROM node:24-alpine
WORKDIR /app
COPY package.json ./
COPY src ./src
COPY public ./public
ENV PORT=8080 DB_PATH=/data/app.db
VOLUME /data
EXPOSE 8080
CMD ["node", "src/server.js"]
