import winston from 'winston';

/**
 * Structured JSON logging with Winston.
 *
 * INTERVIEW: "Structured logs (JSON format) are essential in microservices.
 * Tools like ELK Stack or Datadog can parse JSON logs to filter by
 * correlationId, service name, or error type across all services."
 */
export const logger = winston.createLogger({
  level: process.env.LOG_LEVEL || 'info',
  format: winston.format.combine(
    winston.format.timestamp(),
    winston.format.json()
  ),
  defaultMeta: { service: process.env.SERVICE_NAME || 'unknown' },
  transports: [
    new winston.transports.Console({
      format: winston.format.combine(
        winston.format.colorize(),
        winston.format.simple()
      ),
    }),
  ],
});
