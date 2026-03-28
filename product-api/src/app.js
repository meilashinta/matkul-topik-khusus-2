/**
 * Express App Configuration
 * DECISION: Separate app setup dari server startup
 * PURPOSE: Enable testing dan flexible server initialization
 */

const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const requestLogger = require('./middleware/logger');
const { errorHandler, notFoundHandler } = require('./middleware/errorHandler');
const productTaskRoutes = require('./routes/productTask');
const logger = require('./config/logger');

const app = express();

// Security Middleware
app.use(helmet());

// CORS Middleware
// DECISION: Allow requests dari specified origins
app.use(cors({
  origin: process.env.CORS_ORIGINS?.split(',') || '*',
  credentials: true
}));

// Body Parser Middleware
app.use(express.json({
  limit: process.env.REQUEST_BODY_LIMIT || '10mb'
}));
app.use(express.urlencoded({
  limit: process.env.REQUEST_BODY_LIMIT || '10mb',
  extended: true
}));

// Request Logging
app.use(requestLogger);

// Health Check Endpoint
app.get('/health', (req, res) => {
  res.status(200).json({
    success: true,
    message: 'API is healthy',
    service: 'product-api',
    timestamp: new Date().toISOString(),
    version: '1.0.0'
  });
});

// API Routes
// DECISION: Prefix /api untuk versioning dan clarity
app.use('/api', productTaskRoutes);

// 404 Handler
// DECISION: Handle requests ke undefined routes
app.use(notFoundHandler);

// Error Handler (must be last)
// DECISION: Global error handling untuk semua exceptions
app.use(errorHandler);

logger.info('Express app configured');

module.exports = app;
