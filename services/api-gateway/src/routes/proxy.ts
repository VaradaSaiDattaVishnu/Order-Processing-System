import { Router, Request, Response } from 'express';
import { createProxyMiddleware, Options } from 'http-proxy-middleware';
import { authMiddleware, getJwtSecret } from '@shared/common';
import { ClientRequest, IncomingMessage } from 'http';

const router = Router();
const JWT_SECRET = getJwtSecret();

// Service URLs — in Docker, services resolve by container name
const USER_SERVICE_URL = process.env.USER_SERVICE_URL || 'http://localhost:3001';
const ORDER_SERVICE_URL = process.env.ORDER_SERVICE_URL || 'http://localhost:3002';
const INVENTORY_SERVICE_URL = process.env.INVENTORY_SERVICE_URL || 'http://localhost:3003';
const PAYMENT_SERVICE_URL = process.env.PAYMENT_SERVICE_URL || 'http://localhost:3004';
const NOTIFICATION_SERVICE_URL = process.env.NOTIFICATION_SERVICE_URL || 'http://localhost:3005';

/**
 * Proxy configuration for each microservice.
 *
 * INTERVIEW INSIGHT:
 * "The gateway uses http-proxy-middleware to forward requests to downstream
 * services. We strip the /api/users prefix and forward the rest. This way,
 * the user-service doesn't know it's behind a gateway — it just handles
 * requests at its own routes. Services are location-transparent."
 */

// Helper: creates a proxy that forwards user identity via headers
function createServiceProxy(target: string, pathRewrite: Record<string, string>) {
  const options: Options = {
    target,
    changeOrigin: true,
    pathRewrite,
    onProxyReq: (proxyReq: ClientRequest, req: IncomingMessage) => {
      const expressReq = req as Request;
      // Forward authenticated user info to downstream services
      if (expressReq.user) {
        proxyReq.setHeader('x-user-id', expressReq.user.userId);
        proxyReq.setHeader('x-user-email', expressReq.user.email);
        proxyReq.setHeader('x-user-role', expressReq.user.role);
      }

      // Forward the body for POST/PUT requests
      if (expressReq.body && Object.keys(expressReq.body).length > 0) {
        const bodyData = JSON.stringify(expressReq.body);
        proxyReq.setHeader('Content-Type', 'application/json');
        proxyReq.setHeader('Content-Length', Buffer.byteLength(bodyData));
        proxyReq.write(bodyData);
      }
    },
  };

  return createProxyMiddleware(options);
}

// ─── Public Routes (no auth required) ────────────────────
router.use(
  '/api/users/register',
  createServiceProxy(USER_SERVICE_URL, { '^/api/users': '' })
);

router.use(
  '/api/users/login',
  createServiceProxy(USER_SERVICE_URL, { '^/api/users': '' })
);

// Notifications feed — read-only demo endpoint, routed through the gateway so
// the frontend never needs a hard-coded backend host.
router.use(
  '/api/notifications',
  createServiceProxy(NOTIFICATION_SERVICE_URL, { '^/api/notifications': '/notifications' })
);

// ─── Protected Routes (auth required) ────────────────────
router.use(
  '/api/users',
  authMiddleware(JWT_SECRET),
  createServiceProxy(USER_SERVICE_URL, { '^/api/users': '' })
);

router.use(
  '/api/orders',
  authMiddleware(JWT_SECRET),
  createServiceProxy(ORDER_SERVICE_URL, { '^/api/orders': '' })
);

router.use(
  '/api/inventory',
  authMiddleware(JWT_SECRET),
  createServiceProxy(INVENTORY_SERVICE_URL, { '^/api/inventory': '' })
);

router.use(
  '/api/payments',
  authMiddleware(JWT_SECRET),
  createServiceProxy(PAYMENT_SERVICE_URL, { '^/api/payments': '' })
);

// ─── Health check aggregator ─────────────────────────────
router.get('/health', (_req: Request, res: Response) => {
  res.json({ status: 'ok', service: 'api-gateway' });
});

export default router;
