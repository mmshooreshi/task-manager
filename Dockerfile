# ==========================================
# Multi-stage Dockerfile for WANDOS Tasks PWA
# ==========================================

# Stage 1: Build Frontend PWA
FROM node:20-alpine AS frontend-builder
WORKDIR /app/frontend

COPY frontend/package*.json ./
RUN npm ci

COPY frontend/ ./
RUN npm run build

# Stage 2: Python Backend with uv
FROM ghcr.io/astral-sh/uv:python3.12-bookworm-slim AS final
WORKDIR /app

ENV UV_COMPILE_BYTECODE=1
ENV UV_LINK_MODE=copy
ENV PORT=8000
ENV HOST=0.0.0.0

# Install backend dependencies
COPY backend/pyproject.toml backend/uv.lock* ./backend/
WORKDIR /app/backend
RUN uv sync --frozen --no-dev --no-install-project

# Copy backend source code
COPY backend/app ./app
COPY backend/main.py ./

# Copy built frontend PWA
COPY --from=frontend-builder /app/frontend/dist /app/frontend/dist

# Expose port
EXPOSE 8000

# Volume for persistent SQLite database
VOLUME /app/backend/data
ENV DATABASE_URL="sqlite:////app/backend/data/wandos.db"

# Run FastAPI app
CMD ["uv", "run", "uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
