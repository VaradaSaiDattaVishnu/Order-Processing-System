import { Request, Response, NextFunction } from 'express';
import { UserRole } from '@shared/common';

/**
 * Route-level RBAC configuration.
 *
 * INTERVIEW: "Role-based access control at the gateway layer means services
 * don't need to implement authorization logic. The gateway enforces who can
 * access what, keeping auth centralized and consistent."
 */
interface RoutePermission {
  path: RegExp;
  method: string;
  roles: UserRole[];
}

const routePermissions: RoutePermission[] = [
  // Admin-only routes
  { path: /^\/api\/inventory/, method: 'POST', roles: [UserRole.ADMIN] },
  { path: /^\/api\/inventory/, method: 'PUT', roles: [UserRole.ADMIN] },
  { path: /^\/api\/inventory/, method: 'DELETE', roles: [UserRole.ADMIN] },

  // User routes — any authenticated user
  { path: /^\/api\/orders/, method: 'POST', roles: [UserRole.USER, UserRole.ADMIN] },
  { path: /^\/api\/orders/, method: 'GET', roles: [UserRole.USER, UserRole.ADMIN] },
];

export function rbacMiddleware(req: Request, res: Response, next: NextFunction): void {
  // Skip RBAC for public routes (login, register, health)
  if (req.path.match(/\/(login|register|health)/)) {
    next();
    return;
  }

  const user = req.user;
  if (!user) {
    next(); // Let auth middleware handle unauthenticated requests
    return;
  }

  const matchingRule = routePermissions.find(
    (rule) => rule.path.test(req.path) && rule.method === req.method
  );

  // If no rule matches, allow access (only protected routes need rules)
  if (!matchingRule) {
    next();
    return;
  }

  if (!matchingRule.roles.includes(user.role)) {
    res.status(403).json({ error: 'Insufficient permissions for this action' });
    return;
  }

  next();
}
