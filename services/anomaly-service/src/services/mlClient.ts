import { AnomalyFactor, logger } from '@shared/common';

/**
 * Thin HTTP client for the Python ml-service.
 *
 * The anomaly-service is intentionally a *thin* orchestrator now: it listens
 * for order events and delegates the actual scoring to the dedicated ML
 * microservice (FastAPI + scikit-learn Isolation Forest). All feature
 * engineering and model logic lives in one place — the ML service — which
 * owns its own training data and model lifecycle.
 *
 * This is the right microservices seam: the Node side speaks the domain
 * (orders, events), the Python side speaks ML (features, models, scoring).
 */
const ML_SERVICE_URL = process.env.ML_SERVICE_URL || 'http://localhost:8000';
const SCORE_TIMEOUT_MS = Number(process.env.ML_SCORE_TIMEOUT_MS || 5000);

export interface MlScore {
  score: number;
  is_anomaly: boolean;
  threshold: number;
  decision_function: number;
  model_version: string;
  cold_start: boolean;
  top_factors: AnomalyFactor[];
  reasons: string[];
}

export interface OrderForScoring {
  orderId: string;
  userId: string;
  totalAmount: number;
  items: Array<{ productId?: string; name?: string; quantity: number; price: number }>;
  createdAt?: string;
}

/**
 * Score an order. Returns null on any failure (ML service down, timeout, bad
 * response) — callers should "fail open": a scoring outage must never block
 * the order pipeline. We log loudly so the gap is visible.
 */
export async function scoreOrder(order: OrderForScoring): Promise<MlScore | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SCORE_TIMEOUT_MS);

  try {
    const res = await fetch(`${ML_SERVICE_URL}/score`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(order),
      signal: controller.signal,
    });

    if (!res.ok) {
      logger.error(`ML service returned ${res.status} for order ${order.orderId}`);
      return null;
    }
    return (await res.json()) as MlScore;
  } catch (err) {
    logger.error('Failed to reach ML service for scoring', {
      orderId: order.orderId,
      error: (err as Error).message,
    });
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Best-effort readiness probe used at startup for an informative log line.
 */
export async function pingMlService(): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3000);
  try {
    const res = await fetch(`${ML_SERVICE_URL}/health`, { signal: controller.signal });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}
