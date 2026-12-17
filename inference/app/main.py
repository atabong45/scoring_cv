"""Service d'inférence du scoring CV / offre (FastAPI).

Points d'entrée : /health, /embed, /similarity, /rerank, /ner.
Le service ne garde aucun texte : seul un cache mémoire de vecteurs, borné, accélère les appels.
"""

from __future__ import annotations

import logging
import os
import time

import numpy as np
from fastapi import Depends, FastAPI, Header, HTTPException, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from .backends import Busy, Engines

logging.basicConfig(level=os.getenv("LOG_LEVEL", "INFO"))

MAX_TEXTS = int(os.getenv("MAX_TEXTS", "512"))
MAX_CHARS = int(os.getenv("MAX_CHARS", "4000"))

app = FastAPI(title="scoring-cv inference", version="1.0.0")
engines = Engines()


@app.exception_handler(Busy)
def busy_handler(_: Request, exc: Busy) -> JSONResponse:
    return JSONResponse(status_code=503, content={"detail": str(exc)}, headers={"Retry-After": "2"})


def check_token(x_inference_token: str | None = Header(default=None)) -> None:
    expected = os.getenv("INFERENCE_TOKEN")
    if expected and x_inference_token != expected:
        raise HTTPException(status_code=401, detail="jeton invalide")


Text = Field(min_length=1, max_length=MAX_CHARS)


class EmbedIn(BaseModel):
    texts: list[str] = Field(min_length=1, max_length=MAX_TEXTS)
    kind: str = Field(default="passage", pattern="^(query|passage)$")


class SimilarityIn(BaseModel):
    queries: list[str] = Field(min_length=1, max_length=MAX_TEXTS)
    passages: list[str] = Field(min_length=1, max_length=MAX_TEXTS)


class RerankIn(BaseModel):
    query: str = Text
    passages: list[str] = Field(min_length=1, max_length=MAX_TEXTS)


class NerIn(BaseModel):
    text: str = Field(min_length=1, max_length=20000)
    labels: list[str] = Field(min_length=1, max_length=30)
    threshold: float = Field(default=0.5, ge=0, le=1)


def _clip(texts: list[str]) -> list[str]:
    return [t[:MAX_CHARS] for t in texts]


@app.get("/health")
def health() -> dict:
    cal = engines.embedder.calibration
    return {
        "status": "ok",
        "embedding": {"model": engines.embedder.name, "calibration": {"lo": cal.lo, "hi": cal.hi}},
        "rerank": {"model": engines.reranker.name},
        "ner": {"model": engines.ner.name},
        "fallbacks": engines.errors,
        "cache": {"entries": len(engines.cache.data), "capacity": engines.cache.size},
    }


@app.post("/embed", dependencies=[Depends(check_token)])
def embed(body: EmbedIn) -> dict:
    vecs = engines.embed(_clip(body.texts), body.kind)
    cal = engines.embedder.calibration
    return {
        "model": engines.embedder.name,
        "dim": int(vecs.shape[1]),
        "calibration": {"lo": cal.lo, "hi": cal.hi},
        "vectors": np.round(vecs, 6).tolist(),
    }


@app.post("/similarity", dependencies=[Depends(check_token)])
def similarity(body: SimilarityIn) -> dict:
    t0 = time.perf_counter()
    q = engines.embed(_clip(body.queries), "query")
    p = engines.embed(_clip(body.passages), "passage")
    matrix = np.clip(q @ p.T, -1.0, 1.0)
    cal = engines.embedder.calibration
    return {
        "model": engines.embedder.name,
        "calibration": {"lo": cal.lo, "hi": cal.hi},
        "matrix": np.round(matrix, 4).tolist(),
        "ms": round((time.perf_counter() - t0) * 1000, 1),
    }


@app.post("/rerank", dependencies=[Depends(check_token)])
def rerank(body: RerankIn) -> dict:
    return {"model": engines.reranker.name, "scores": [round(s, 4) for s in engines.rerank(body.query, _clip(body.passages))]}


@app.post("/ner", dependencies=[Depends(check_token)])
def ner(body: NerIn) -> dict:
    return {"model": engines.ner.name, "entities": engines.ner_extract(body.text, body.labels, body.threshold)}
