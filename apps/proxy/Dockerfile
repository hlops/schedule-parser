FROM node:22-alpine
WORKDIR /app

COPY apps/proxy/dist/apps/proxy .

RUN npm ci --omit=dev

ENV HOST=0.0.0.0
ENV PORT=3002

USER node
EXPOSE 3002
CMD ["node", "main.js"]
