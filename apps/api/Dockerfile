FROM node:22-alpine
WORKDIR /app

COPY apps/api/dist/apps/api .

RUN npm ci --omit=dev

RUN mkdir -p /app/data/uploads
#COPY apps/api/data /app/data
RUN chown -R node:node /app/data

USER node
EXPOSE 3000
CMD ["node", "main.js"]
