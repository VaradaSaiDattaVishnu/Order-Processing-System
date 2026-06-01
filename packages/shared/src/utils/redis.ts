import Redis from 'ioredis';
import { logger } from './logger';

let redisClient: Redis | null = null;

export function connectRedis(uri: string): Redis {
  if (redisClient) return redisClient;

  redisClient = new Redis(uri, {
    retryStrategy: (times) => {
      if (times > 10) return null; // Stop retrying after 10 attempts
      return Math.min(times * 200, 5000);
    },
  });

  redisClient.on('connect', () => logger.info('Connected to Redis'));
  redisClient.on('error', (err) => logger.error('Redis error', { error: err.message }));

  return redisClient;
}

export function getRedis(): Redis {
  if (!redisClient) throw new Error('Redis not initialized. Call connectRedis first.');
  return redisClient;
}
