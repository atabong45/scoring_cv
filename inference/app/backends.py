"""Moteurs d'analyse du texte, sans modèle génératif.

- Plongements (embeddings) : BGE-M3 par défaut via sentence-transformers, ou moteur
  « lexical » (n-grammes de caractères hachés) quand les modèles ne sont pas installés.
- Reranker : cross-encodeur (bge-reranker-v2-m3) ou recouvrement lexical.
- Entités nommées : GLiNER (zéro-shot, étiquettes libres) ou aucun.

Chaque moteur annonce son nom et la plage de calibrage de son cosinus, pour que le
service Node.js ramène les similarités sur [0, 1] de façon cohérente.
"""

from __future__ import annotations

import hashlib
import logging
import os
import re
import threading
import unicodedata
from collections import OrderedDict
from dataclasses import dataclass

import numpy as np

log = logging.getLogger("inference")


def fold(text: str) -> str:
    text = unicodedata.normalize("NFKD", text.lower())
    return "".join(c for c in text if not unicodedata.combining(c))


@dataclass(frozen=True)
class Calibration:
    lo: float
    hi: float


class LexicalEmbedder:
    """Vecteurs de n-grammes de caractères (3 à 5) hachés, pondérés en log, normalisés.

    Ce n'est pas un modèle de sens : il rapproche les textes qui partagent des morceaux de
    mots. Il sert de repli et de référence pour les tests.
    """

    name = "lexical-char-ngrams-v1"
    calibration = Calibration(lo=0.15, hi=0.6)

    def __init__(self, dim: int = 4096) -> None:
        self.dim = dim

    def _vector(self, text: str) -> np.ndarray:
        v = np.zeros(self.dim, dtype=np.float32)
        words = re.findall(r"[a-z0-9+#]+", fold(text))
        for w in words:
            padded = f" {w} "
            for n in (3, 4, 5):
                for i in range(max(1, len(padded) - n + 1)):
                    g = padded[i : i + n]
                    h = int.from_bytes(hashlib.blake2b(g.encode(), digest_size=8).digest(), "little")
                    v[h % self.dim] += 1.0
        v = np.log1p(v)
        norm = float(np.linalg.norm(v))
        return v / norm if norm > 0 else v

    def encode(self, texts: list[str], kind: str = "passage") -> np.ndarray:
        if not texts:
            return np.zeros((0, self.dim), dtype=np.float32)
        return np.stack([self._vector(t) for t in texts])


class SentenceTransformerEmbedder:
    """BGE-M3 (ou autre modèle compatible) via sentence-transformers, vecteurs normalisés."""

    calibration = Calibration(
        lo=float(os.getenv("EMBEDDING_COS_LO", "0.55")),
        hi=float(os.getenv("EMBEDDING_COS_HI", "0.85")),
    )

    def __init__(self, model_name: str, device: str | None = None) -> None:
        from sentence_transformers import SentenceTransformer  # import tardif : paquet optionnel

        self.name = model_name
        self.model = SentenceTransformer(model_name, device=device)
        self.model.max_seq_length = int(os.getenv("EMBEDDING_MAX_TOKENS", "512"))

    def encode(self, texts: list[str], kind: str = "passage") -> np.ndarray:
        return np.asarray(
            self.model.encode(texts, batch_size=32, normalize_embeddings=True, show_progress_bar=False),
            dtype=np.float32,
        )


class LexicalReranker:
    name = "lexical-overlap-v1"

    def score(self, query: str, passages: list[str]) -> list[float]:
        q = set(re.findall(r"[a-z0-9+#]{3,}", fold(query)))
        out = []
        for p in passages:
            w = set(re.findall(r"[a-z0-9+#]{3,}", fold(p)))
            out.append(len(q & w) / len(q) if q else 0.0)
        return out


class CrossEncoderReranker:
    def __init__(self, model_name: str, device: str | None = None) -> None:
        from sentence_transformers import CrossEncoder

        self.name = model_name
        self.model = CrossEncoder(model_name, device=device, max_length=512)

    def score(self, query: str, passages: list[str]) -> list[float]:
        if not passages:
            return []
        raw = self.model.predict([(query, p) for p in passages], batch_size=32, show_progress_bar=False)
        return [float(1 / (1 + np.exp(-x))) for x in np.atleast_1d(raw)]


class GlinerNer:
    def __init__(self, model_name: str) -> None:
        from gliner import GLiNER

        self.name = model_name
        self.model = GLiNER.from_pretrained(model_name)

    def extract(self, text: str, labels: list[str], threshold: float) -> list[dict]:
        ents = self.model.predict_entities(text, labels, threshold=threshold)
        return [
            {"start": e["start"], "end": e["end"], "label": e["label"], "text": e["text"], "score": float(e["score"])}
            for e in ents
        ]


class NoNer:
    name = "none"

    def extract(self, text: str, labels: list[str], threshold: float) -> list[dict]:
        return []


class LruCache:
    def __init__(self, size: int) -> None:
        self.size = size
        self.data: OrderedDict[str, np.ndarray] = OrderedDict()
        self.lock = threading.Lock()

    def get(self, key: str) -> np.ndarray | None:
        with self.lock:
            v = self.data.get(key)
            if v is not None:
                self.data.move_to_end(key)
            return v

    def put(self, key: str, value: np.ndarray) -> None:
        with self.lock:
            self.data[key] = value
            self.data.move_to_end(key)
            while len(self.data) > self.size:
                self.data.popitem(last=False)


class Engines:
    """Charge les moteurs selon la configuration ; un modèle absent fait basculer sur le repli."""

    def __init__(self) -> None:
        backend = os.getenv("INFERENCE_BACKEND", "auto")  # auto | models | lexical
        device = os.getenv("INFERENCE_DEVICE") or None
        self.embedder: LexicalEmbedder | SentenceTransformerEmbedder = LexicalEmbedder()
        self.reranker: LexicalReranker | CrossEncoderReranker = LexicalReranker()
        self.ner: GlinerNer | NoNer = NoNer()
        self.errors: list[str] = []
        if backend in ("auto", "models"):
            self._try("embedder", lambda: SentenceTransformerEmbedder(os.getenv("EMBEDDING_MODEL", "BAAI/bge-m3"), device), backend)
            self._try("reranker", lambda: CrossEncoderReranker(os.getenv("RERANK_MODEL", "BAAI/bge-reranker-v2-m3"), device), backend)
            if os.getenv("NER_MODEL", "urchade/gliner_multi-v2.1") != "none":
                self._try("ner", lambda: GlinerNer(os.getenv("NER_MODEL", "urchade/gliner_multi-v2.1")), backend)
        self.cache = LruCache(int(os.getenv("EMBEDDING_CACHE_SIZE", "20000")))
        self.gate = Gate(int(os.getenv("MODEL_CONCURRENCY", "1")), float(os.getenv("MODEL_QUEUE_WAIT_S", "20")))
        threads = os.getenv("TORCH_THREADS")
        if threads and not isinstance(self.embedder, LexicalEmbedder):
            import torch

            torch.set_num_threads(int(threads))

    def _try(self, attr: str, factory, backend: str) -> None:
        try:
            setattr(self, attr, factory())
        except Exception as exc:  # paquet ou modèle absent
            msg = f"{attr}: {type(exc).__name__}: {exc}"
            if backend == "models":
                raise RuntimeError(msg) from exc
            log.warning("repli sur le moteur lexical pour %s", msg)
            self.errors.append(msg)

    def cache_key(self, text: str, kind: str) -> str:
        """Empreinte du texte : le cache ne garde aucun texte en clair, seulement des vecteurs."""
        h = hashlib.blake2b(digest_size=16)
        for part in (self.embedder.name, kind, text):
            h.update(part.encode("utf-8", "surrogatepass"))
            h.update(b"\x00")
        return h.hexdigest()

    def embed(self, texts: list[str], kind: str = "passage") -> np.ndarray:
        if not texts:
            return np.zeros((0, 1), dtype=np.float32)
        keys = [self.cache_key(t, kind) for t in texts]
        out: list[np.ndarray | None] = [self.cache.get(k) for k in keys]
        # Textes absents du cache, sans doublon : un même passage n'est calculé qu'une fois.
        todo: dict[str, int] = {}
        for i, v in enumerate(out):
            if v is None and keys[i] not in todo:
                todo[keys[i]] = i
        if todo:
            idx = list(todo.values())
            with self.gate:
                vecs = self.embedder.encode([texts[i] for i in idx], kind)
            fresh = {keys[i]: v for i, v in zip(idx, vecs)}
            for k, v in fresh.items():
                self.cache.put(k, v)
            out = [v if v is not None else fresh[keys[i]] for i, v in enumerate(out)]
        return np.stack(out)  # type: ignore[arg-type]

    def rerank(self, query: str, passages: list[str]) -> list[float]:
        with self.gate:
            return self.reranker.score(query, passages)

    def ner_extract(self, text: str, labels: list[str], threshold: float) -> list[dict]:
        with self.gate:
            return self.ner.extract(text, labels, threshold)


class Busy(Exception):
    """Trop d'appels en attente : le client bascule sur son repli au lieu d'attendre."""


class Gate:
    """Limite le nombre de calculs de modèle simultanés.

    Plusieurs passes avant d'un modèle en parallèle sur le même processeur se gênent (chaque
    passe utilise déjà tous les cœurs) : on les fait passer une par une, avec une attente bornée.
    """

    def __init__(self, slots: int, wait_s: float) -> None:
        self.sem = threading.BoundedSemaphore(max(1, slots))
        self.wait_s = wait_s

    def __enter__(self) -> None:
        if not self.sem.acquire(timeout=self.wait_s):
            raise Busy(f"service occupé (attente > {self.wait_s} s)")

    def __exit__(self, *exc: object) -> None:
        self.sem.release()
