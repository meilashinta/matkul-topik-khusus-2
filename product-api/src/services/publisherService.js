/**
 * Publisher Service
 * DECISION: Centralized publisher untuk consistent message format
 * PURPOSE: Single entry point untuk semua message publishing operations
 */

const rabbitmq = require('../config/rabbitmq');
const logger = require('../config/logger');

const EXCHANGE = process.env.RABBITMQ_EXCHANGE || 'product_exchange';

// DECISION: Mapping dari task type ke routing key
// Easier to maintain dan change routing strategy
const TASK_ROUTING_MAP = {
  'cache:invalidate': process.env.RABBITMQ_ROUTING_KEY_CACHE || 'product.cache',
  'search:sync': process.env.RABBITMQ_ROUTING_KEY_SEARCH || 'product.search',
  'report:generate': process.env.RABBITMQ_ROUTING_KEY_REPORT || 'product.report'
};

class PublisherService {
  /**
   * Main publish method
   * DECISION: Single entry point untuk semua task types
   * REASONING: Ensures consistent message format dan metadata
   *
   * @param {string} taskType - Type of task
   * @param {Object} payload - Task payload
   * @returns {Promise<string>} Message ID
   */
  async publish(taskType, payload) {
    try {
      // Step 1: Validate inputs
      if (!taskType || !payload) {
        throw new Error('taskType and payload are required');
      }

      // Step 2: Get routing key
      const routingKey = this.getRoutingKey(taskType);
      if (!routingKey) {
        throw new Error(`Unknown task type: ${taskType}`);
      }

      // Step 3: Build standard message format
      // DECISION: Include metadata (messageId, timestamp, retries) untuk tracking
      const message = {
        messageId: this.generateMessageId(),
        taskType,
        timestamp: new Date().toISOString(),
        payload,
        retries: 0,
        maxRetries: 3
      };

      // Step 4: Publish to RabbitMQ
      const channel = await rabbitmq.getChannel();
      const messageBuffer = Buffer.from(JSON.stringify(message));

      // DECISION: persistent=true ensures message survives broker restart
      const published = channel.publish(
        EXCHANGE,
        routingKey,
        messageBuffer,
        {
          persistent: true,
          contentType: 'application/json',
          timestamp: Date.now()
        }
      );

      if (!published) {
        logger.warn('Publisher-confirm failed (broker full?)', {
          messageId: message.messageId,
          taskType
        });
      }

      logger.info('Task published to queue', {
        messageId: message.messageId,
        taskType,
        routingKey,
        exchange: EXCHANGE
      });

      return message.messageId;
    } catch (error) {
      logger.error('Failed to publish task:', {
        taskType,
        error: error.message
      });
      throw error;
    }
  }

  /**
   * Convenience method: Publish cache invalidation task
   * DECISION: Semantic methods untuk common operations
   */
  async publishInvalidation(productId, cacheKeys, reason = 'manual') {
    return this.publish('cache:invalidate', {
      productId,
      cacheKeys,
      reason,
      triggeredAt: new Date().toISOString()
    });
  }

  /**
   * Convenience method: Publish search sync task
   */
  async publishSync(productId, action = 'update') {
    return this.publish('search:sync', {
      productId,
      action,  // create, update, delete
      requestedAt: new Date().toISOString()
    });
  }

  /**
   * Convenience method: Publish report generation task
   */
  async publishReport(reportType, filters = {}) {
    return this.publish('report:generate', {
      reportType,
      filters,
      requestedAt: new Date().toISOString()
    });
  }

  /**
   * Get routing key dari task type
   * DECISION: Centralized mapping untuk avoid hardcoding
   */
  getRoutingKey(taskType) {
    return TASK_ROUTING_MAP[taskType] || null;
  }

  /**
   * Generate unique message ID
   * DECISION: Timestamp + random untuk guarantee uniqueness dan traceability
   */
  generateMessageId() {
    const timestamp = Date.now();
    const random = Math.random().toString(36).substring(2, 9);
    return `msg_${timestamp}_${random}`;
  }
}

module.exports = new PublisherService();
