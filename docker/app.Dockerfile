# Application image: the API (FastAPI), which also serves the built web interface.

# Stage 1: build the interface into /frontend/dist.
FROM node:24-slim AS frontend
WORKDIR /frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
RUN npm run build

# Stage 2: the API, with the built interface at /app/frontend/dist (config.FRONTEND_DIR).
FROM python:3.12-slim
WORKDIR /app
COPY backend/requirements.txt /tmp/requirements.txt
RUN pip install --no-cache-dir -r /tmp/requirements.txt
COPY ddbs/ ddbs/
COPY backend/ backend/
COPY --from=frontend /frontend/dist frontend/dist
ENV PYTHONUNBUFFERED=1
EXPOSE 8000
CMD ["uvicorn", "backend.app.main:app", "--host", "0.0.0.0", "--port", "8000"]
