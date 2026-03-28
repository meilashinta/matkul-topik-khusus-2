/**
 * Product Task Service
 * DECISION: Business logic layer untuk task publishing
 * PURPOSE: Centralize validation dan task processing
 */

const publisherService = require('./publisherService');
const logger = require('../config/logger');

// Supported task types
const TASK_TYPES = {
  CACHE_INVALIDATE: 'cache:invalidate',
  SEARCH_SYNC: 'search:sync',
  REPORT_GENERATE: 'report:generate'
};

class ProductTaskService {
  /**
   * Create and publish task
   * DECISION: Wrapper method untuk validation dan publishing
   *
   * @param {string} taskType - Type of task
   * @param {Object} payload - Task payload
   * @returns {Promise<Object>} Result dengan messageId
   */
  async createTask(taskType, payload) {
    try {
      // Step 1: Validate task type
      if (!Object.values(TASK_TYPES).includes(taskType)) {
        throw new Error(
          `Invalid task type: ${taskType}. Valid types: ${Object.values(TASK_TYPES).join(', ')}`
        );
      }

      // Step 2: Validate payload
      this.validatePayload(taskType, payload);

      // Step 3: Publish task
      // DECISION: Don't await - fire-and-forget pattern
      const messageId = await publisherService.publish(taskType, payload);

      logger.info('Task created successfully', {
        taskType,
        messageId,
        payloadSize: JSON.stringify(payload).length
      });

      return {
        success: true,
        messageId,
        taskType,
        createdAt: new Date().toISOString()
      };
    } catch (error) {
      logger.error('Failed to create task:', {
        taskType,
        error: error.message
      });
      throw error;
    }
  }

  /**
   * Validate payload berdasarkan task type
   * DECISION: Separate validation method untuk reusability
   */
  validatePayload(taskType, payload) {
    if (!payload || typeof payload !== 'object') {
      throw new Error('Payload must be a valid object');
    }

    switch (taskType) {
      case TASK_TYPES.CACHE_INVALIDATE:
        this.validateCachePayload(payload);
        break;

      case TASK_TYPES.SEARCH_SYNC:
        this.validateSearchPayload(payload);
        break;

      case TASK_TYPES.REPORT_GENERATE:
        this.validateReportPayload(payload);
        break;

      default:
        throw new Error(`Unknown task type: ${taskType}`);
    }
  }

  /**
   * Validate cache invalidation payload
   */
  validateCachePayload(payload) {
    if (!payload.productId) {
      throw new Error('Cache task requires: productId');
    }

    if (!Array.isArray(payload.cacheKeys) || payload.cacheKeys.length === 0) {
      throw new Error('Cache task requires: cacheKeys (non-empty array)');
    }

    // Validate cache key format
    payload.cacheKeys.forEach((key) => {
      if (typeof key !== 'string' || key.trim() === '') {
        throw new Error('Each cache key must be a non-empty string');
      }
    });
  }

  /**
   * Validate search sync payload
   */
  validateSearchPayload(payload) {
    if (!payload.productId) {
      throw new Error('Search task requires: productId');
    }

    const validActions = ['create', 'update', 'delete'];
    if (payload.action && !validActions.includes(payload.action)) {
      throw new Error(
        `Search task action must be one of: ${validActions.join(', ')}`
      );
    }
  }

  /**
   * Validate report generation payload
   */
  validateReportPayload(payload) {
    if (!payload.reportType) {
      throw new Error('Report task requires: reportType');
    }

    const validReportTypes = [
      'daily',
      'inventory',
      'activity_log',
      'custom'
    ];
    if (!validReportTypes.includes(payload.reportType)) {
      throw new Error(
        `Report type must be one of: ${validReportTypes.join(', ')}`
      );
    }
  }

  /**
   * Get all supported task types
   */
  getSupportedTaskTypes() {
    return Object.values(TASK_TYPES);
  }

  /**
   * Check if task type is valid
   */
  isValidTaskType(taskType) {
    return Object.values(TASK_TYPES).includes(taskType);
  }
}

module.exports = new ProductTaskService();
