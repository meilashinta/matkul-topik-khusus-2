const BaseConsumer = require('../base/BaseConsumer');
const searchSyncHandler = require('../handlers/SearchSyncHandler');
const logger = require('../config/logger');

/**
 * SearchWorker
 * Consumer for search synchronization tasks
 * DECISION: Extends BaseConsumer and delegates to SearchSyncHandler
 *           Separated to allow independent scaling
 */

class SearchWorker extends BaseConsumer {
  constructor() {
    super(
      process.env.RABBITMQ_QUEUE_SEARCH || 'queue.search.sync',
      process.env.RABBITMQ_ROUTING_KEY_SEARCH || 'product.search'
    );
  }

  /**
   * Handle search synchronization message
   * DECISION: Thin worker delegating to handler (Controller-Service pattern)
   */
  async handleMessage(message) {
    try {
      logger.debug('SearchWorker: Evaluating message', {
        messageId: message.messageId,
        taskType: message.taskType
      });

      /**
       * Evaluate task type
       * DECISION: Ensure message is for search tasks
       */
      if (message.taskType !== 'search:sync') {
        throw new Error(
          `Invalid task type for SearchWorker: ${message.taskType}. Expected: search:sync`
        );
      }

      /**
       * Validate payload
       * DECISION: Check required fields before handler
       */
      if (!message.payload?.productId) {
        throw new Error('Missing required field: payload.productId');
      }

      if (!message.payload?.action) {
        throw new Error('Missing required field: payload.action');
      }

      const validActions = ['create', 'update', 'delete'];
      if (!validActions.includes(message.payload.action)) {
        throw new Error(
          `Invalid action: ${message.payload.action}. Must be one of: ${validActions.join(', ')}`
        );
      }

      /**
       * Call handler
       * DECISION: Delegate business logic to handler
       */
      const result = await searchSyncHandler.handle(message);

      return result;
    } catch (error) {
      logger.error('SearchWorker error', {
        messageId: message.messageId,
        error: error.message
      });
      throw error;
    }
  }
}

module.exports = SearchWorker;
