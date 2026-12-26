FROM node:24-bookworm-slim AS ui
WORKDIR /ui
COPY frontend/package*.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY frontend/ .
RUN npm run build

FROM python:3.11-slim AS base
WORKDIR /nest
ENV PYTHONDONTWRITEBYTECODE=1
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY backend/ backend/
COPY fixtures/ fixtures/
COPY runbooks/ runbooks/
COPY tests/ tests/
COPY benchmarks/ benchmarks/
USER 65534
CMD ["python", "-m", "backend.app"]

FROM base
COPY --from=ui /ui/dist frontend/dist
