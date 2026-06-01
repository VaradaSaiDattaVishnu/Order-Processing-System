import express from 'express';
import cors from 'cors';
import { logger, errorHandler } from '@shared/common';
import { createRateLimiter } from './middleware/rateLimiter';
import { rbacMiddleware } from './middleware/rbac';
import proxyRoutes from './routes/proxy';

/**
 * API Gateway — the single entry point for all client requests.
 *
 * INTERVIEW INSIGHT:
 * "The gateway handles cross-cutting concerns in one place:
 * 1. Rate limiting — protects all services from abuse
 * 2. Authentication — verifies JWT once, forwards user info
 * 3. RBAC — enforces role-based permissions
 * 4. Routing — clients talk to one URL, gateway routes internally
 * 5. Logging — centralized request logging
 *
 * Without a gateway, every service would need to implement auth,
 * rate limiting, CORS, etc. independently — error-prone and inconsistent."
 */

const PORT = process.env.PORT || 3000;
const app = express();

// CORS — allows the Next.js frontend to call the API
app.use(cors({
  origin: process.env.FRONTEND_URL || 'http://localhost:3007',
  credentials: true,
}));

// Parse JSON bodies (needed before proxying POST requests)
app.use(express.json());

// Rate limiting — applied globally to all routes
app.use(createRateLimiter());

// RBAC — checks role permissions after auth
app.use(rbacMiddleware);

// Proxy routes to downstream services
app.use(proxyRoutes);

app.use(errorHandler);

app.listen(PORT, () => {
  logger.info(`API Gateway running on port ${PORT}`);
});
