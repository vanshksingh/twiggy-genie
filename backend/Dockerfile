# Build from repository root:
#   docker build -f backend/Dockerfile -t twiggy-backend .
FROM python:3.12-slim

WORKDIR /app

COPY backend/pyproject.toml ./
COPY backend/app ./app
COPY twiggy_genie_v1/restaurants.json /twiggy_genie_v1/restaurants.json
COPY twiggy_genie_v1/dishes.json /twiggy_genie_v1/dishes.json
COPY twiggy_genie_v1/intents.json /twiggy_genie_v1/intents.json

ENV DATASET_DIR=/twiggy_genie_v1

RUN pip install --no-cache-dir --upgrade pip && pip install --no-cache-dir .

EXPOSE 8000

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
