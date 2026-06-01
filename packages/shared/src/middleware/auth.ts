import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { JwtPayload, UserRole } from '../types';

/**
 * JWT Authentication Middleware
 *
 * INTERVIEW INSIGHT:
 * "In a microservices architecture, JWT is preferred over sessions because
 * it's stateless. Any service can verify the token without calling the auth
 * service — no shared session store needed. The token contains the user's
 * ID and role, so downstream services have everything they need."
 */

// Extend Express Request to include user info
declare global {
  namespace Express {
    interface Request {
      user?: JwtPayload;
    }
  }
}

export function authMiddleware(jwtSecret: string) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const authHeader = req.headers.authorization;

    if (!authHeader?.startsWith('Bearer ')) {
      res.status(401).json({ error: 'No token provided' });
      return;
    }

    const token = authHeader.split(' ')[1];

    try {
      const decoded = jwt.verify(token, jwtSecret) as JwtPayload;
      req.user = decoded;
      next();
    } catch {
      res.status(401).json({ error: 'Invalid or expired token' });
    }
  };
}

/**
 * Role-Based Access Control Middleware
 *
 * INTERVIEW: "RBAC at the gateway means we check permissions once at the
 * entry point. Internal service-to-service calls are trusted because they
 * happen within our private Docker network — no external access."
 */
export function requireRole(...roles: UserRole[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }

    if (!roles.includes(req.user.role)) {
      res.status(403).json({ error: 'Insufficient permissions' });
      return;
    }

    next();
  };
}
