"""Make the test run hermetic: no Mongo, no Redis, no scheduler, no disk model.

Setting MONGODB_URI/REDIS_URI to empty makes the data layer degrade instantly
to the synthetic bootstrap and empty per-user history, so tests are fast and
don't depend on any external service.
"""
import os
import tempfile

os.environ["MONGODB_URI"] = ""
os.environ["REDIS_URI"] = ""
os.environ["ENABLE_SCHEDULER"] = "false"
# Force cold-start (synthetic) training regardless of any reachable DB.
os.environ["MIN_TRAINING_SAMPLES"] = "100000000"

_model_path = os.path.join(tempfile.gettempdir(), "ml_service_test_model.joblib")
if os.path.exists(_model_path):
    os.remove(_model_path)
os.environ["MODEL_PATH"] = _model_path
