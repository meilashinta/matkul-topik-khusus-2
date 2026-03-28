/**
 * RabbitMQ Connection Manager
 * DECISION: Singleton pattern untuk single connection instance
 * PURPOSE: Centralized connection management dengan auto-recovery
 */

const amqp = require('amqplib');
const logger = require('./logger');

class RabbitMQConnection {
  constructor() {
    this.connection = null;
    this.channel = null;
    this.isConnected = false;
    this.reconnectAttempts = 0;
    this.maxReconnectAttempts = 5;
    this.reconnectDelay = 5000;
  }

  /**
   * Connect to RabbitMQ
   * DECISION: Async initialization untuk non-blocking startup
   */
  async connect() {
    try {
      const RABBITMQ_URL = process.env.RABBITMQ_URL || 'amqp://localhost';

      logger.info('Connecting to RabbitMQ...');
      this.connection = await amqp.connect(RABBITMQ_URL);

      logger.info('Creating channel...');
      this.channel = await this.connection.createChannel();

      // DECISION: Set prefetch untuk fair distribution
      await this.channel.prefetch(1);

      // Register error handlers
      // DECISION: Handle connection errors untuk auto-recovery
      this.connection.on('error', (err) => {
        logger.error('RabbitMQ connection error:', err);
        this.handleConnectionError(err);
      });

      this.connection.on('close', () => {
        logger.warn('RabbitMQ connection closed');
        this.isConnected = false;
      });

      this.isConnected = true;
      this.reconnectAttempts = 0;

      logger.info('✓ Connected to RabbitMQ');
      return this.channel;
    } catch (error) {
      logger.error('Failed to connect to RabbitMQ:', error);
      throw error;
    }
  }

  /**
   * Get channel (lazy initialization)
   */
  async getChannel() {
    if (!this.channel || !this.isConnected) {
      await this.connect();
    }
    return this.channel;
  }

  /**
   * Handle connection errors dengan exponential backoff
   * DECISION: Auto-reconnect untuk ensure high availability
   */
  async handleConnectionError(error) {
    if (!this.isConnected) {
      this.reconnectAttempts++;

      if (this.reconnectAttempts > this.maxReconnectAttempts) {
        logger.error('Max reconnect attempts exceeded. Exiting...');
        process.exit(1);
      }

      // DECISION: Exponential backoff formula
      const delay = Math.min(
        this.reconnectDelay * Math.pow(2, this.reconnectAttempts - 1),
        60000  // Max 60 seconds
      );

      logger.warn(
        `Reconnecting in ${delay}ms (attempt ${this.reconnectAttempts}/${this.maxReconnectAttempts})`
      );

      setTimeout(() => {
        this.connect().catch((err) => {
          this.handleConnectionError(err);
        });
      }, delay);
    }
  }

  /**
   * Graceful disconnect
   */
  async disconnect() {
    try {
      if (this.channel) {
        await this.channel.close();
      }
      if (this.connection) {
        await this.connection.close();
      }
      this.isConnected = false;
      logger.info('Disconnected from RabbitMQ');
    } catch (error) {
      logger.error('Error during RabbitMQ disconnect:', error);
    }
  }
}

// DECISION: Singleton instance
module.exports = new RabbitMQConnection();
