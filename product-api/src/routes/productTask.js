/**
 * Product Task Routes
 * DECISION: Centralized route definitions
 * PURPOSE: Define API endpoints untuk task publishing
 */

const express = require('express');
const router = express.Router();
const { body, validationResult } = require('express-validator');
const productTaskController = require('../controllers/productTaskController');
const logger = require('../config/logger');

/**
 * Validation middleware
 * DECISION: Use express-validator untuk request validation
 */
const validateTaskPayload = [
  body('taskType')
    .trim()
    .notEmpty()
    .withMessage('taskType is required')
    .isString()
    .withMessage('taskType must be a string'),

  body('payload')
    .notEmpty()
    .withMessage('payload is required')
    .isObject()
    .withMessage('payload must be an object'),

  // DECISION: Middleware untuk handle validation errors
  (req, res, next) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      logger.warn('Validation errors', {
        errors: errors.array(),
        body: req.body
      });

      return res.status(400).json({
        success: false,
        message: 'Validation failed',
        errors: errors.array()
      });
    }
    next();
  }
];

/**
 * POST /api/product-tasks
 * Create new product task
 *
 * @body {string} taskType - Type of task (cache:invalidate, search:sync, report:generate)
 * @body {Object} payload - Task payload
 * @returns {202} Accepted with messageId
 */
router.post('/product-tasks', validateTaskPayload, (req, res, next) => {
  productTaskController.createTask(req, res, next);
});

/**
 * GET /api/product-tasks/types
 * Get supported task types
 *
 * @returns {200} List of supported task types
 */
router.get('/product-tasks/types', (req, res) => {
  productTaskController.getTaskTypes(req, res);
});

/**
 * GET /api/product-tasks/health
 * Health check for task service
 *
 * @returns {200} Health status
 */
router.get('/product-tasks/health', (req, res) => {
  productTaskController.healthCheck(req, res);
});

module.exports = router;
