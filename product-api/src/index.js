/**
 * Server Entry Point
 * DECISION: Start server dan initialize connections
 * PURPOSE: Main application startup logic
 */

require('dotenv').config();
const app = require('./app');
const rabbitmq = require('./config/rabbitmq');
const logger = require('./config/logger');

const PORT = process.env.PORT || 3000;

/**
 * Initialize RabbitMQ connection
 * DECISION: Connect ke RabbitMQ sebelum start server
 * PURPOSE: Ensure queue infrastructure ready sebelum handle requests
 */
async function initializeConnections() {
  try {
    logger.info('Initializing connections...');
    await rabbitmq.connect();
    logger.info('✓ RabbitMQ connected');
  } catch (error) {
    logger.error('Failed to initialize connections:', error);
    process.exit(1);
  }
}

/**
 * Start server
 */
async function startServer() {
  try {
    // Initialize connections
    await initializeConnections();

    // Start Express server
    const server = app.listen(PORT, () => {
      logger.info(`✓ Server running on port ${PORT}`);
      logger.info(`✓ Environment: ${process.env.NODE_ENV || 'development'}`);
      logger.info(`✓ API endpoint: http://localhost:${PORT}/api`);
    });

    // Graceful shutdown
    process.on('SIGTERM', () => {
      logger.info('SIGTERM received, shutting down gracefully...');
      server.close(async () => {
        await rabbitmq.disconnect();
        process.exit(0);
      });
    });

    process.on('SIGINT', () => {
      logger.info('SIGINT received, shutting down gracefully...');
      server.close(async () => {
        await rabbitmq.disconnect();
        process.exit(0);
      });
    });

    // Handle unhandled promise rejections
    process.on('unhandledRejection', (reason, promise) => {
      logger.error('Unhandled Rejection:', {
        reason,
        promise: promise.toString()
      });
    });

  } catch (error) {
    logger.error('Failed to start server:', error);
    process.exit(1);
  }
}

// Start the server
startServer();
