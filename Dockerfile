# syntax=docker/dockerfile:1

FROM node:22-bookworm-slim AS node-runtime

FROM python:3.12-slim-bookworm

COPY --from=node-runtime /usr/local/ /usr/local/

ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    PIP_NO_CACHE_DIR=1 \
    PORT=10000 \
    HOSTNAME=0.0.0.0

RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        ca-certificates \
        fontconfig \
        fonts-noto-cjk \
        libgl1 \
        libglib2.0-0 \
        libgomp1 \
        poppler-utils \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd --system node \
    && useradd --system --gid node --create-home node

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --include=dev

RUN python -m venv .venv-pdf2zh \
    && .venv-pdf2zh/bin/pip install \
        "numpy>=2.0.2" \
        "pdf2zh==1.9.11" \
        "argostranslate" \
        "tencentcloud-sdk-python-tmt==3.0.1257"

COPY . .

RUN .venv-pdf2zh/bin/python -c "from importlib.metadata import version; version('argostranslate'); version('pdf2zh')"

# Render exposes service environment variables as Docker build arguments.
# These three values are public client configuration and must be present when
# Next.js builds the browser bundle. Secrets remain runtime-only variables.
ARG NEXT_PUBLIC_SUPABASE_URL
ARG NEXT_PUBLIC_SUPABASE_ANON_KEY
ARG NEXT_PUBLIC_SITE_URL
ENV NEXT_PUBLIC_SUPABASE_URL=$NEXT_PUBLIC_SUPABASE_URL \
    NEXT_PUBLIC_SUPABASE_ANON_KEY=$NEXT_PUBLIC_SUPABASE_ANON_KEY \
    NEXT_PUBLIC_SITE_URL=$NEXT_PUBLIC_SITE_URL

RUN mkdir -p \
        .local-pdf2zh/cache \
        .local-pdf2zh/config \
        .local-pdf2zh/data \
        .local-pdf2zh/runtime-home \
    && npm run build \
    && npm prune --omit=dev \
    && chown -R node:node /app

USER node

EXPOSE 10000

CMD ["npm", "run", "start", "--", "--hostname", "0.0.0.0", "--port", "10000"]
