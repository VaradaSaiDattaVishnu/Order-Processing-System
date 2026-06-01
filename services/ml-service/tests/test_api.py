from fastapi.testclient import TestClient

from app.main import app


def test_health_and_scoring_flow():
    # The context manager triggers the lifespan → cold-start training.
    with TestClient(app) as client:
        health = client.get("/health").json()
        assert health["status"] == "ok"
        assert health["model_loaded"] is True

        metrics = client.get("/metrics").json()
        assert metrics["cold_start"] is True
        assert len(metrics["feature_names"]) == len(metrics["feature_importances"])

        normal = client.post("/score", json={
            "userId": "u1", "totalAmount": 110.0,
            "items": [{"price": 55, "quantity": 2}],
            "createdAt": "2026-01-01T14:00:00Z",
        }).json()
        anomalous = client.post("/score", json={
            "userId": "u1", "totalAmount": 90000.0,
            "items": [{"price": 3000, "quantity": 30}],
            "createdAt": "2026-01-01T03:00:00Z",
        }).json()

        assert 0.0 <= normal["score"] <= 1.0
        assert anomalous["score"] > normal["score"]
        assert anomalous["is_anomaly"] is True
        assert len(anomalous["top_factors"]) >= 1
        assert len(anomalous["reasons"]) == len(anomalous["top_factors"])


def test_retrain_endpoint():
    with TestClient(app) as client:
        out = client.post("/train").json()
        assert out["trained_on"] > 0
        assert "model_version" in out
