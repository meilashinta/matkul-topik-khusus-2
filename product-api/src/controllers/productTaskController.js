/**
 * Product Task Controller
 * DECISION: Thin controller untuk HTTP request/response handling
 * PURPOSE: Parse request, delegate to service, return response
 */

const productTaskService = require('../services/productTaskService');
const logger = require('../config/logger');

class ProductTaskController {
  /**
   * Create product task
   * DECISION: Fire-and-forget pattern - don't wait for task completion
   * PURPOSE: Return response immediately while task processes in background
   *
   * @param {Object} req - Express request
   * @param {Object} res - Express response
   * @param {Function} next - Express next middleware
   */
  async createTask(req, res, next) {
    try {
      const { taskType, payload } = req.body;

      logger.info('Creating task request', {
        taskType,
        ipAddress: req.ip
      });

      // Step 1: Call service (validates and publishes)
      const result = await productTaskService.createTask(taskType, payload);

      // Step 2: Return response immediately (fire-and-forget)
      // DECISION: 202 Accepted indicates async processing
      res.status(202).json({
        success: true,
        message: 'Task published successfully',
        data: result
      });
    } catch (error) {
      logger.error('Failed to create task:', {
        error: error.message,
        body: req.body
      });
      next(error);
    }
  }

  /**
   * Get supported task types
   * DECISION: Helper endpoint untuk client integration
   * PURPOSE: Clients dapat discover supported task types
   */
  getTaskTypes(req, res) {
    try {
      const taskTypes = productTaskService.getSupportedTaskTypes();

      res.status(200).json({
        success: true,
        data: {
          taskTypes,
          description: {
            'cache:invalidate': 'Invalidate cached keys',
            'search:sync': 'Synchronize with search engine',
            'report:generate': 'Generate reports'
          }
        }
      });
    } catch (error) {
      logger.error('Failed to get task types:', error);
      res.status(500).json({
        success: false,
        message: 'Failed to get task types'
      });
    }
  }

  /**
   * Health check for task service
   */
  async healthCheck(req, res) {
    try {
      res.status(200).json({
        success: true,
        message: 'Task service is healthy',
        timestamp: new Date().toISOString()
      });
    } catch (error) {
      logger.error('Health check failed:', error);
      res.status(500).json({
        success: false,
        message: 'Health check failed'
      });
    }
  }
}

module.exports = new ProductTaskController();
