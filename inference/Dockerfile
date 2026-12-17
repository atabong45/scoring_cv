FROM python:3.12-slim
WORKDIR /srv
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 HF_HOME=/models
COPY requirements.txt requirements-models.txt ./
# INSTALL_MODELS=0 construit une image légère avec le seul moteur lexical (tests).
ARG INSTALL_MODELS=1
RUN pip install --no-cache-dir -r requirements.txt \
 && if [ "$INSTALL_MODELS" = "1" ]; then pip install --no-cache-dir --extra-index-url https://download.pytorch.org/whl/cpu -r requirements-models.txt; fi
COPY app ./app
RUN useradd --system --uid 10001 app && mkdir -p /models && chown app /models
USER app
EXPOSE 8000
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--workers", "1"]
