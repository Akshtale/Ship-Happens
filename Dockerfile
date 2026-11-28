FROM node:22-alpine
WORKDIR /app
COPY server ./server
COPY public ./public
COPY missions ./missions
ENV PORT=3000
EXPOSE 3000
CMD ["node", "server/index.js"]
