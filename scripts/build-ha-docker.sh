#!/bin/sh

cd ..
DOCKER_DEFAULT_PLATFORM=linux/arm64 docker compose down
DOCKER_DEFAULT_PLATFORM=linux/arm64 docker compose build
docker save -o project-arm64.tar schedule-parser-web:latest schedule-parser-api:latest schedule-parser-proxy:latest
scp project-arm64.tar docker-compose.yaml .env root@192.168.31.210:/opt/schedule-parser/
