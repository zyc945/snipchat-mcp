FROM node:22-alpine

WORKDIR /app

COPY package.json server.json glama.json SKILL.md README.md LICENSE ./
COPY bin ./bin
COPY cli ./cli
COPY skills ./skills

ENV NODE_ENV=production

ENTRYPOINT ["node", "/app/bin/snipchat-mcp.mjs"]
