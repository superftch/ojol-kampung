FROM cloudflare/cloudflared:2026.10.7@sha256:4955524aeaa379e154023d5a027c250f7b35041a2e7e950cf13f144bc9b9c5ba AS tunnel
# Build extension Chrome (TypeScript + esbuild) -> /ext/dist. Hanya hasil build yang masuk image.
FROM node:24-bookworm-slim AS extension
WORKDIR /ext
COPY extension/package.json extension/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY extension/ ./
RUN npm run typecheck && npm run build

FROM python:3.12-slim-bookworm AS runtime
ENV PYTHONUNBUFFERED=1
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates gosu && rm -rf /var/lib/apt/lists/*
RUN useradd -m -u 1000 app
WORKDIR /app
COPY --from=tunnel /usr/local/bin/cloudflared /usr/local/bin/cloudflared
COPY pyproject.toml uv.lock ./
RUN pip install --no-cache-dir uv==0.11.6 && UV_PYTHON_DOWNLOADS=never uv sync --frozen --no-dev --no-cache && pip uninstall -y uv
COPY main.py ./
COPY app ./app
COPY ojol ./ojol
COPY assets ./assets
COPY --from=extension /ext/dist ./extension/dist
COPY docker/entrypoint.sh /usr/local/bin/ojol-entrypoint
# Checkout permissions may be 600/700; the runtime switches to UID 1000.
RUN chmod -R a+rX /app/app /app/ojol /app/assets /app/extension && chmod 644 /app/main.py /app/pyproject.toml /app/uv.lock && chmod 755 /usr/local/bin/ojol-entrypoint
ENV PATH="/app/.venv/bin:$PATH" OJOL_CONFIG_FILE=/data/config.env OJOL_RUNTIME_DIR=/data/runtime
EXPOSE 6080
ENTRYPOINT ["ojol-entrypoint"]
CMD ["python", "-m", "ojol.control"]

FROM cloudflare/mesh:latest@sha256:19d8a76ab667c14e399266fe301081f6913fefa0e40b35b2adc58452878ed365 AS mesh
COPY docker/mesh-entrypoint.sh /mesh-entrypoint.sh
ENTRYPOINT ["/usr/bin/sh", "/mesh-entrypoint.sh"]

FROM runtime AS test
ENV UV_PYTHON_DOWNLOADS=never
COPY tests ./tests
COPY scripts/test.py ./scripts/test.py
RUN pip install --no-cache-dir uv==0.11.6 && uv sync --frozen --no-cache && python scripts/test.py --prepare && chmod -R a+rX tests scripts && mkdir -p .local/testing && chown -R app:app .local .env.testing
RUN uv run ruff check . && uv run ruff format --check . && uv run ty check --python /app/.venv/bin/python app ojol main.py scripts tests && gosu app python scripts/test.py -o cache_dir=/app/.local/testing/pytest-cache
