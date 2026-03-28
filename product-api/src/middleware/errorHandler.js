/**
 * Global Error Handler Middleware
 * DECISION: Centralized error handling untuk consistent responses
 * PURPOSE: Catch all errors dan return proper HTTP responses
 */

const logger = require('../config/logger');

/**
 * Error handler middleware
 * DECISION: Express error handler dengan 4 parameters (err, req, res, next)
 */
const errorHandler = (err, req, res, next) => {
  const status = err.status || err.statusCode || 500;
  const message = err.message || 'Internal Server Error';

  logger.error('Unhandled error', {
    status,
    message,
    stack: err.stack,
    path: req.path,
    method: req.method
  });

  res.status(status).json({
    success: false,
    message,
    ...(process.env.NODE_ENV === 'development' && { stack: err.stack })
  });
};

/**
 * 404 Not Found handler
 */
const notFoundHandler = (req, res) => {
  res.status(404).json({
    success: false,
    message: 'Resource not found',
    path: req.path
  });
};

module.exports = {
  errorHandler,
  notFoundHandler
};
