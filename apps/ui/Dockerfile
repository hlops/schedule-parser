FROM nginx:alpine
WORKDIR /app

COPY apps/ui/dist/apps/ui /usr/share/nginx/html
COPY apps/ui/nginx.conf /etc/nginx/conf.d/default.conf

EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
