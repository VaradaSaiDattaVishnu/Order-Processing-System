import { logger } from './logger';

const INSECURE_DEFAULT = 'super-secret-key-change-in-production';

/**
 * Resolve the JWT signing secret with a fail-loud policy.
 *
 * In production we refuse to boot with a missing or default secret — shipping
 * the well-known dev placeholder would let anyone forge tokens. In development
 * we allow the default but warn, so local runs stay frictionless.
 */
export function getJwtSecret(): string {
  const secret = process.env.JWT_SECRET;
  const isProd = process.env.NODE_ENV === 'production';

  if (!secret || secret === INSECURE_DEFAULT) {
    if (isProd) {
      throw new Error(
        'JWT_SECRET is missing or set to the insecure default. Set a strong, ' +
          'unique JWT_SECRET in production.'
      );
    }
    logger.warn(
      'Using the insecure default JWT_SECRET — fine for local dev, never for production.'
    );
    return INSECURE_DEFAULT;
  }
  return secret;
}
