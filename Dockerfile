# One image, one URL: the FastAPI surface serves the built operator console.
#
#   docker build -t backstop .
#   docker run --rm -p 8010:8010 backstop          # http://localhost:8010
#
# Host platforms (Render, Railway, AWS App Runner) set PORT; the server reads it.

# --- console: React + Vite, built to static files -------------------------------
FROM node:22-slim AS console
WORKDIR /console
COPY console/package.json console/package-lock.json ./
RUN npm ci
COPY console/ ./
RUN npm run build

# --- runtime ---------------------------------------------------------------------
FROM python:3.13-slim
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    HOST=0.0.0.0 \
    PORT=8010 \
    BACKSTOP_CONSOLE_DIR=/app/console/dist \
    BACKSTOP_MAX_CASES=10000 \
    BACKSTOP_LLM_MAX_CALLS=200
WORKDIR /app

COPY pyproject.toml README.md ./
COPY src/ src/
# [llm] is installed so setting ANTHROPIC_API_KEY on the host is all T3 needs.
RUN pip install --no-cache-dir ".[serve,llm]" \
 && useradd --create-home --uid 10001 backstop
COPY --from=console /console/dist /app/console/dist

USER backstop
EXPOSE 8010
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD python -c "import os,urllib.request; urllib.request.urlopen(f'http://127.0.0.1:{os.environ[\"PORT\"]}/api/health', timeout=4)"
CMD ["python", "-m", "backstop.api"]
