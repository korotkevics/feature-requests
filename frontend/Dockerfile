FROM node:20-alpine AS build
WORKDIR /app

COPY packages/ui/package*.json ./packages/ui/
RUN cd packages/ui && npm ci

COPY packages/ui ./packages/ui
RUN cd packages/ui && npm run build

COPY frontend/package*.json ./frontend/
RUN cd frontend && npm install

COPY frontend ./frontend
RUN cd frontend && npm run build && cp /app/packages/ui/dist/widget.iife.js /app/frontend/dist/widget.iife.js

FROM nginx:stable-alpine
COPY --from=build /app/frontend/dist /usr/share/nginx/html
COPY frontend/nginx.conf /etc/nginx/conf.d/default.conf
EXPOSE 80
