FROM node:22-alpine
WORKDIR /app
# zero npm dependencies: nothing to install, nothing to audit
COPY server ./server
COPY public ./public
COPY missions ./missions
ENV NODE_ENV=production PORT=3000
USER node
EXPOSE 3000
CMD ["node", "server/index.js"]
