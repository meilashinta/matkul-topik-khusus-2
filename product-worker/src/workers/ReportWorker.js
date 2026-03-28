const BaseConsumer = require('../base/BaseConsumer');
const reportGenerationHandler = require('../handlers/ReportGenerationHandler');
const logger = require('../config/logger');

/**
 * ReportWorker
 * Consumer for report generation tasks
 * DECISION: Extends BaseConsumer and delegates to ReportGenerationHandler
 *           Separated to allow independent scaling
 */

class ReportWorker extends BaseConsumer {
  constructor() {
    super(
      process.env.RABBITMQ_QUEUE_REPORT || 'queue.report.generate',
      process.env.RABBITMQ_ROUTING_KEY_REPORT || 'product.report'
    );
  }

  /**
   * Handle report generation message
   * DECISION: Thin worker delegating to handler (Controller-Service pattern)
   */
  async handleMessage(message) {
    try {
      logger.debug('ReportWorker: Evaluating message', {
        messageId: message.messageId,
        taskType: message.taskType
      });

      /**
       * Evaluate task type
       * DECISION: Ensure message is for report tasks
       */
      if (message.taskType !== 'report:generate') {
        throw new Error(
          `Invalid task type for ReportWorker: ${message.taskType}. Expected: report:generate`
        );
      }

      /**
       * Validate payload
       * DECISION: Check required fields before handler
       */
      if (!message.payload?.reportType) {
        throw new Error('Missing required field: payload.reportType');
      }

      const validReportTypes = ['daily', 'inventory', 'activity_log', 'custom'];
      if (!validReportTypes.includes(message.payload.reportType)) {
        throw new Error(
          `Invalid report type: ${message.payload.reportType}. Must be one of: ${validReportTypes.join(', ')}`
        );
      }

      /**
       * Call handler
       * DECISION: Delegate business logic to handler
       */
      const result = await reportGenerationHandler.handle(message);

      return result;
    } catch (error) {
      logger.error('ReportWorker error', {
        messageId: message.messageId,
        error: error.message
      });
      throw error;
    }
  }
}

module.exports = ReportWorker;
