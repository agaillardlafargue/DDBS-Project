# Image for the command-line tools (bulk loader, media upload). The code is mounted at /app.
FROM python:3.12-slim
COPY requirements.txt /tmp/requirements.txt
RUN pip install --no-cache-dir -r /tmp/requirements.txt
WORKDIR /app
