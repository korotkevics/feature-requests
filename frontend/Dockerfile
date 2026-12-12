FROM node:20-alpine AS build
WORKDIR /app
COPY frontend/package*.json ./
COPY frontend/vendor ./vendor
RUN npm install
COPY frontend ./
RUN npm run build && cp /app/vendor/*.tgz /tmp/pkg.tgz && tar -xzf /tmp/pkg.tgz -C /tmp && cp /tmp/package/dist/widget.iife.js /app/dist/widget.iife.js

FROM nginx:stable-alpine
COPY --from=build /app/dist /usr/share/nginx/html
COPY frontend/nginx.conf /etc/nginx/conf.d/default.conf
EXPOSE 80
