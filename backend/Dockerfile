# Local-only HivisionIDPhotos engine for ID Photo Maker.
# Builds Hivision (Apache-2.0) from a pinned commit and adds serve.py (allow-listed CORS,
# approved models only, Gradio analytics off). Model weights are NOT in the image:
# they live in the ./weights volume and are downloaded with fetch-weights (see README.md).
FROM python:3.10-slim

ARG HIVISION_REPO=https://github.com/Zeyi-Lin/HivisionIDPhotos.git
# master on 2026-07-03. Bump deliberately and re-test.
ARG HIVISION_COMMIT=5c191e2577f14755a69d9df6db415fab23aca484

RUN apt-get update && apt-get install -y --no-install-recommends git libgl1 libglib2.0-0 \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
RUN git init -q . && git remote add origin "$HIVISION_REPO" \
    && git fetch -q --depth 1 origin "$HIVISION_COMMIT" && git checkout -q FETCH_HEAD \
    && rm -rf .git
RUN pip install --no-cache-dir -r requirements.txt -r requirements-app.txt uvicorn python-multipart

COPY serve.py fetch_birefnet.py ./

ENV GRADIO_ANALYTICS_ENABLED=False \
    HOST=0.0.0.0 \
    PORT=8080
EXPOSE 8080
CMD ["python3", "serve.py"]
