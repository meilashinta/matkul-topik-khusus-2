const amqp = require('amqplib');
const logger = require('./logger');

/**
 * RabbitMQ Connection Manager (Singleton Pattern)
 * DECISION: Singleton pattern to maintain single connection per process
 *           Prevents connection leaks and reduces resource usage
 */

class RabbitMQConnection {
  constructor() {
    this.connection = null;
    this.channel = null;
    this.reconnectAttempts = 0;
    this.maxReconnectAttempts = 5;
    this.reconnectDelays = [5000, 10000, 20000, 40000, 60000]; // 5s to 60s
  }

  /**
   * Connect to RabbitMQ broker
   * DECISION: Create connection and channel during worker startup
   *           Set prefetch (1) for fair distribution of tasks to workers
   */
  async connect() {
    try {
      const url = process.env.RABBITMQ_URL || 'amqp://guest:guest@localhost:5672';
      
      logger.info('Connecting to RabbitMQ', { url: url.replace(/:[^@]*@/, ':***@') });
      
      this.connection = await amqp.connect(url);
      this.channel = await this.connection.createChannel();
      
      /**
       * Set prefetch(1): Process one message at a time
       * DECISION: Fair distribution - prevents one worker from hogging tasks
       */
      await this.channel.prefetch(parseInt(process.env.WORKER_PREFETCH) || 1);
      
      // Reset reconnect attempts on successful connection
      this.reconnectAttempts = 0;
      
      // Setup error handlers
      this.setupErrorHandlers();
      
      logger.info('Successfully connected to RabbitMQ');
      return this.channel;
    } catch (error) {
      logger.error('Failed to connect to RabbitMQ', {
        error: error.message,
        attempt: this.reconnectAttempts + 1
      });
      await this.handleConnectionError();
    }
  }

  /**
   * Get existing channel
   * DECISION: Return cached channel or throw error if not connected
   */
  getChannel() {
    if (!this.channel) {
      throw new Error('RabbitMQ channel not initialized. Call connect() first.');
    }
    return this.channel;
  }

  /**
   * Setup error event handlers
   * DECISION: Listen for connection errors to implement reconnection logic
   */
  setupErrorHandlers() {
    this.connection.on('error', (err) => {
      logger.error('RabbitMQ connection error', { error: err.message });
      this.handleConnectionError();
    });

    this.connection.on('close', () => {
      logger.warn('RabbitMQ connection closed');
      this.handleConnectionError();
    });

    if (this.channel) {
      this.channel.on('error', (err) => {
        logger.error('RabbitMQ channel error', { error: err.message });
      });
    }
  }

  /**
   * Handle connection failures with exponential backoff
   * DECISION: Exponential backoff (5s → 10s → 20s → 40s → 60s)
   *           Prevents reconnection storms and gives broker time to recover
   */
  async handleConnectionError() {
    if (this.reconnectAttempts >= this.maxReconnectAttempts) {
      logger.error('Max reconnection attempts reached. Shutting down worker.', {
        attempts: this.reconnectAttempts
      });
      process.exit(1);
    }

    const delay = this.reconnectDelays[this.reconnectAttempts];
    this.reconnectAttempts++;

    logger.warn('Attempting to reconnect to RabbitMQ', {
      attempt: this.reconnectAttempts,
      delayMs: delay
    });

    await this.sleep(delay);
    await this.connect();
  }

  /**
   * Sleep utility
   */
  sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  /**
   * Gracefully disconnect from RabbitMQ
   */
  async disconnect() {
    try {
      if (this.channel) {
        await this.channel.close();
        logger.info('RabbitMQ channel closed');
      }
      if (this.connection) {
        await this.connection.close();
        logger.info('RabbitMQ connection closed');
      }
    } catch (error) {
      logger.error('Error closing RabbitMQ connection', { error: error.message });
    }
  }
}

/**
 * Export singleton instance
 * DECISION: Single instance per process prevents multiple connections
 */
module.exports = new RabbitMQConnection();
