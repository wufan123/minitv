FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /app
COPY backend/requirements.txt /app/requirements.txt
RUN pip install --no-cache-dir -r requirements.txt
COPY backend /app/backend
COPY deploy/demo/seed.py /app/seed_demo.py
RUN useradd --uid 10001 --create-home minitv && chown -R minitv:minitv /app
USER minitv
WORKDIR /app/backend
ENV PYTHONPATH=/app/backend
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "18110", "--workers", "1"]
