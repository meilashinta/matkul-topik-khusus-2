const winston = require('winston');
const path = require('path');

/**
 * Winston Logger Configuration
 * DECISION: Structured JSON logging for production use with file persistence
 *           Enables log aggregation and monitoring in production environments
 */

const logDir = path.join(__dirname, '../../logs');

const logger = winston.createLogger({
  level: process.env.LOG_LEVEL || 'info',
  
  /**
   * Log format: JSON for easy parsing by log aggregation tools
   * DECISION: JSON format instead of text for machine-readable logs
   */
  format: winston.format.combine(
    winston.format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
    winston.format.errors({ stack: true }),
    winston.format.splat(),
    winston.format.json()
  ),

  /**
   * Default metadata to include in all logs
   * DECISION: Add service identifier for distributed logging
   */
  defaultMeta: {
    service: 'product-worker',
    version: '1.0.0'
  },

  transports: [
    /**
     * Error logs: Only errors and above
     * DECISION: Separate error logs for faster troubleshooting
     */
    new winston.transports.File({
      filename: path.join(logDir, 'error.log'),
      level: 'error',
      maxsize: 5242880, // 5MB
      maxFiles: 5,
      tailable: true
    }),

    /**
     * Combined logs: All levels
     * DECISION: Combined logs for full audit trail
     */
    new winston.transports.File({
      filename: path.join(logDir, 'combined.log'),
      maxsize: 5242880, // 5MB
      maxFiles: 5,
      tailable: true
    })
  ]
});

/**
 * Console output for development
 * DECISION: Pretty print in development, silent in production
 */
if (process.env.NODE_ENV !== 'production') {
  logger.add(new winston.transports.Console({
    format: winston.format.combine(
      winston.format.cli(),
      winston.format.printf(({ timestamp, level, message, ...meta }) => {
        const metaStr = Object.keys(meta).length > 0
          ? ' ' + JSON.stringify(meta)
          : '';
        return `[${timestamp}] ${level}: ${message}${metaStr}`;
      })
    )
  }));
}

module.exports = logger;
