const BaseConsumer = require('../base/BaseConsumer');
const cacheInvalidationHandler = require('../handlers/CacheInvalidationHandler');
const logger = require('../config/logger');

/**
 * CacheWorker
 * Consumer for cache invalidation tasks
 * DECISION: Extends BaseConsumer and delegates to CacheInvalidationHandler
 *           Separated to allow independent scaling
 */

class CacheWorker extends BaseConsumer {
  constructor() {
    super(
      process.env.RABBITMQ_QUEUE_CACHE || 'queue.cache.invalidate',
      process.env.RABBITMQ_ROUTING_KEY_CACHE || 'product.cache'
    );
  }

  /**
   * Handle cache invalidation message
   * DECISION: Thin worker delegating to handler (Controller-Service pattern)
   */
  async handleMessage(message) {
    try {
      logger.debug('CacheWorker: Evaluating message', {
        messageId: message.messageId,
        taskType: message.taskType
      });

      /**
       * Evaluate task type
       * DECISION: Ensure message is for cache tasks
       */
      if (message.taskType !== 'cache:invalidate') {
        throw new Error(
          `Invalid task type for CacheWorker: ${message.taskType}. Expected: cache:invalidate`
        );
      }

      /**
       * Call handler
       * DECISION: Delegate business logic to handler
       */
      const result = await cacheInvalidationHandler.handle(message);

      return result;
    } catch (error) {
      logger.error('CacheWorker error', {
        messageId: message.messageId,
        error: error.message
      });
      throw error;
    }
  }
}

module.exports = CacheWorker;
