require('dotenv').config();
const logger = require('./config/logger');
const rabbitmqConnection = require('./config/rabbitmq');
const CacheWorker = require('./workers/CacheWorker');
const SearchWorker = require('./workers/SearchWorker');
const ReportWorker = require('./workers/ReportWorker');

/**
 * Application Entry Point
 * DECISION: Start all three workers as daemon background processes
 *           Each worker independently listens to its queue
 */

class WorkerManager {
  constructor() {
    this.workers = [];
  }

  /**
   * Initialize and start all workers
   */
  async start() {
    try {
      logger.info('Starting Product Worker Application', {
        environment: process.env.NODE_ENV || 'development',
        nodeVersion: process.version
      });

      /**
       * Step 1: Connect to RabbitMQ
       * DECISION: Establish connection before starting workers
       */
      logger.info('Connecting to RabbitMQ broker...');
      await rabbitmqConnection.connect();
      logger.info('✅ Connected to RabbitMQ');

      /**
       * Step 2: Initialize workers
       * DECISION: Create instances of all three workers
       */
      this.workers = [
        new CacheWorker(),
        new SearchWorker(),
        new ReportWorker()
      ];

      logger.info(`Initialized ${this.workers.length} workers`, {
        workers: this.workers.map(w => ({
          name: w.constructor.name,
          queue: w.queueName,
          routingKey: w.routingKey
        }))
      });

      /**
       * Step 3: Start all workers
       * DECISION: Sequential start ensures proper initialization
       */
      logger.info('Starting all workers...');
      for (const worker of this.workers) {
        await worker.start();
      }

      logger.info('✅ All workers started successfully', {
        workerCount: this.workers.length
      });

      /**
       * Step 4: Display ready message
       */
      this.displayReadyMessage();

      /**
       * Step 5: Setup graceful shutdown handlers
       */
      this.setupShutdownHandlers();

    } catch (error) {
      logger.error('Failed to start Worker Application', {
        error: error.message,
        stack: error.stack
      });
      process.exit(1);
    }
  }

  /**
   * Display ready message
   */
  displayReadyMessage() {
    const message = `
╔════════════════════════════════════════════════════════════╗
║                 🚀 WORKER APPLICATION READY                 ║
╟────────────────────────────────────────────────────────────╢
║                                                              ║
║  🗑️  Cache Invalidation Worker    [LISTENING]               ║
║      Queue: queue.cache.invalidate                          ║
║      Routing Key: product.cache                             ║
║                                                              ║
║  🔍 Search Synchronization Worker [LISTENING]               ║
║      Queue: queue.search.sync                               ║
║      Routing Key: product.search                            ║
║                                                              ║
║  📊 Report Generation Worker      [LISTENING]               ║
║      Queue: queue.report.generate                           ║
║      Routing Key: product.report                            ║
║                                                              ║
║  Status: All workers connected and ready to process tasks ║
║  Environment: ${(process.env.NODE_ENV || 'development').padEnd(11)}                            ║
║  Timestamp: ${new Date().toISOString()}                   ║
║                                                              ║
╚════════════════════════════════════════════════════════════╝
    `;
    console.log(message);
    logger.info('Worker application ready and listening for messages', {
      timestamp: new Date().toISOString()
    });
  }

  /**
   * Setup graceful shutdown handlers
   * DECISION: Handle SIGTERM and SIGINT signals for clean shutdown
   */
  setupShutdownHandlers() {
    const shutdown = async (signal) => {
      logger.warn(`Received ${signal} signal, shutting down gracefully...`, {
        signal,
        timestamp: new Date().toISOString()
      });

      try {
        /**
         * Stop all workers
         */
        for (const worker of this.workers) {
          logger.info(`Stopping worker: ${worker.constructor.name}`);
          await worker.stop();
        }

        /**
         * Disconnect from RabbitMQ
         */
        logger.info('Disconnecting from RabbitMQ...');
        await rabbitmqConnection.disconnect();

        logger.info('✅ Graceful shutdown completed', {
          workersCount: this.workers.length,
          shutdownTime: new Date().toISOString()
        });

        process.exit(0);
      } catch (error) {
        logger.error('Error during shutdown', {
          error: error.message,
          signal
        });
        process.exit(1);
      }
    };

    process.on('SIGTERM', () => shutdown('SIGTERM'));
    process.on('SIGINT', () => shutdown('SIGINT'));

    /**
     * Handle uncaught exceptions
     * DECISION: Log the error but continue processing
     */
    process.on('uncaughtException', (error) => {
      logger.error('Uncaught Exception', {
        error: error.message,
        stack: error.stack
      });
      // Don't exit - worker should continue processing
    });

    /**
     * Handle unhandled promise rejections
     * DECISION: Log the error but continue processing
     */
    process.on('unhandledRejection', (reason, promise) => {
      logger.error('Unhandled Promise Rejection', {
        reason: reason instanceof Error ? reason.message : String(reason),
        promise: String(promise)
      });
      // Don't exit - worker should continue processing
    });
  }

  /**
   * Get worker status
   */
  getStatus() {
    return {
      timestamp: new Date().toISOString(),
      workerCount: this.workers.length,
      workers: this.workers.map(w => w.getStatus()),
      rabbitmqConnected: rabbitmqConnection.connection !== null
    };
  }
}

/**
 * Main execution
 */
async function main() {
  const manager = new WorkerManager();
  await manager.start();

  /**
   * Log status periodically (every 5 minutes)
   * DECISION: Periodic status logging for monitoring
   */
  setInterval(() => {
    const status = manager.getStatus();
    logger.info('Worker Status Report', status);
  }, 5 * 60 * 1000); // 5 minutes
}

// Start application
main().catch(error => {
  logger.error('Fatal error in main', { error: error.message });
  process.exit(1);
});
