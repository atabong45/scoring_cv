import os

os.environ["INFERENCE_BACKEND"] = "lexical"

from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402

client = TestClient(app)


def test_health_reports_lexical_backend():
    r = client.get("/health")
    assert r.status_code == 200
    body = r.json()
    assert body["embedding"]["model"].startswith("lexical")
    assert 0 < body["embedding"]["calibration"]["lo"] < body["embedding"]["calibration"]["hi"] <= 1


def test_embed_is_normalized_and_stable():
    r = client.post("/embed", json={"texts": ["Développeur Java Spring Boot", "Développeur Java Spring Boot"]})
    v = r.json()["vectors"]
    assert len(v) == 2 and v[0] == v[1]
    assert abs(sum(x * x for x in v[0]) - 1) < 1e-3


def test_similarity_ranks_related_text_higher():
    r = client.post(
        "/similarity",
        json={
            "queries": ["Développer des API REST en Java avec Spring Boot"],
            "passages": ["Conception d'API REST en Java et Spring Boot", "Tenue de la comptabilité générale SYSCOHADA"],
        },
    )
    m = r.json()["matrix"][0]
    assert m[0] > m[1]


def test_rerank_and_ner_shapes():
    r = client.post("/rerank", json={"query": "gestion de la paie", "passages": ["paie et CNPS", "Java"]})
    s = r.json()["scores"]
    assert s[0] > s[1]
    r = client.post("/ner", json={"text": "Paul travaille chez Orange", "labels": ["entreprise"]})
    assert r.status_code == 200 and r.json()["entities"] == []


def test_limits_are_enforced():
    r = client.post("/embed", json={"texts": []})
    assert r.status_code == 422
    r = client.post("/embed", json={"texts": ["a"], "kind": "autre"})
    assert r.status_code == 422


def test_token_required_when_configured(monkeypatch):
    monkeypatch.setenv("INFERENCE_TOKEN", "secret")
    assert client.post("/embed", json={"texts": ["a"]}).status_code == 401
    assert client.post("/embed", json={"texts": ["a"]}, headers={"X-Inference-Token": "secret"}).status_code == 200


def test_cache_keeps_no_plain_text():
    from app.main import engines

    secret = "Marie Fotso, 12 rue des Manguiers, Yaoundé"
    client.post("/embed", json={"texts": [secret]})
    assert all(secret not in k and "Fotso" not in k for k in engines.cache.data)
    assert all(len(k) == 32 for k in engines.cache.data)


def test_duplicates_in_one_call_are_computed_once(monkeypatch):
    from app.main import engines

    calls: list[int] = []
    real = engines.embedder.encode

    def spy(texts, kind="passage"):
        calls.append(len(texts))
        return real(texts, kind)

    monkeypatch.setattr(engines.embedder, "encode", spy)
    r = client.post("/embed", json={"texts": ["texte neuf A", "texte neuf A", "texte neuf B", "texte neuf A"]})
    assert r.status_code == 200 and len(r.json()["vectors"]) == 4
    assert calls == [2]
    client.post("/embed", json={"texts": ["texte neuf B"]})
    assert calls == [2]  # déjà en cache


def test_busy_service_answers_503(monkeypatch):
    from app.main import engines
    from app.backends import Gate

    gate = Gate(1, 0.05)
    gate.sem.acquire()  # un calcul déjà en cours
    monkeypatch.setattr(engines, "gate", gate)
    r = client.post("/embed", json={"texts": ["jamais vu avant 503"]})
    assert r.status_code == 503
    assert r.headers.get("retry-after") == "2"
    gate.sem.release()
