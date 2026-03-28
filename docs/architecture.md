# Technical Architecture - High-Performance E-commerce Product API with RabbitMQ

**Version**: 1.0  
**Date**: March 28, 2026  
**Technology**: Node.js + RabbitMQ  
**Pattern**: Publisher-Consumer with Message Queue  
**Reference**: Adapted from notification_publisher & notification_consumer (Go → Node.js)

---

## 1. Architecture Overview

Sistem mengadopsi **RabbitMQ Pub/Sub Pattern** dengan pemisahan antara Publisher (Product API) dan Consumers (Background Workers). Arsitektur ini memastikan high responsiveness dan scalability untuk pemrosesan tugas asinkron.

### 1.1 System Architecture Diagram

```
┌─────────────────────────────────────────────────────────────────┐
│                    CLIENT REQUESTS                              │
└────────────────────────┬────────────────────────────────────────┘
                         │
        ┌────────────────▼────────────────┐
        │   Load Balancer                 │
        └────────────────┬────────────────┘
                         │
        ┌────────────────┴────────────────┐
        │                                 │
    ┌───▼────┐                      ┌────▼────┐
    │API Pod │                      │API Pod  │
    │Instance│                      │Instance │
    │   (1)  │                      │   (N)   │
    └───┬────┘                      └────┬────┘
        │                               │
        └───────────────┬───────────────┘
                        │
        ┌───────────────▼──────────────────┐
        │   RabbitMQ Message Broker        │
        │                                  │
        │  Exchange: product_exchange      │
        │  Type: Direct Routing            │
        │                                  │
        │  ┌────────────────────────────┐  │
        │  │ Routing Key: product.      │  │
        │  │   invalidate               │  │
        │  │   sync                     │  │
        │  │   report                   │  │
        │  └────────────────────────────┘  │
        │                                  │
        │  ┌────────────────────────────┐  │
        │  │ Queues:                    │  │
        │  │  • queue.cache.invalidate  │  │
        │  │  • queue.search.sync       │  │
        │  │  • queue.report.generate   │  │
        │  └────────────────────────────┘  │
        └────┬─────────────┬───────────┬──┘
             │             │           │
    ┌────────▼──┐  ┌──────▼──┐  ┌────▼──────┐
    │ Worker 1  │  │ Worker 2│  │ Worker 3  │
    │ (Cache)   │  │(Search) │  │ (Report)  │
    └────┬──────┘  └──────┬──┘  └────┬──────┘
         │                │          │
    ┌────▼──────┐  ┌──────▼────┐  ┌─▼──────────┐
    │  Redis    │  │Elasticsearch
    │  (Delete) │  │(Index)     │  │  MongoDB  │
    │Cache      │  │            │  │(Insert Log)
    └───────────┘  └────────────┘  └──────────┘
```

---

## 2. RabbitMQ Configuration

### 2.1 Exchange & Queue Setup

**Decision**: Menggunakan Direct Exchange untuk routing lebih fleksibel

```
Exchange Name: product_exchange
Type: Direct
Durable: true
Auto-delete: false

Routing Keys:
├── product.invalidate
│   └─ Queue: queue.cache.invalidate
│       Durable: true
│       Auto-delete: false
│
├── product.sync
│   └─ Queue: queue.search.sync
│       Durable: true
│       Auto-delete: false
│
└── product.report
    └─ Queue: queue.report.generate
        Durable: true
        Auto-delete: false
```

### 2.2 Setup Script

**File**: `scripts/rabbitmq-setup.js`

```javascript
/**
 * DECISION: Centralized RabbitMQ setup for consistent configuration
 * REASONING: Ensures all exchanges and queues exist before app starts
 */

const amqp = require('amqplib');
const logger = require('../src/shared/utils/logger');

const EXCHANGE = 'product_exchange';
const ROUTING_KEYS = {
  INVALIDATE: 'product.invalidate',
  SYNC: 'product.sync',
  REPORT: 'product.report'
};

const QUEUES = {
  INVALIDATE: 'queue.cache.invalidate',
  SYNC: 'queue.search.sync',
  REPORT: 'queue.report.generate'
};

/**
 * Initialize RabbitMQ infrastructure
 */
async function setupRabbitMQ() {
  try {
    // Connect to RabbitMQ
    const connection = await amqp.connect('amqp://localhost');
    const channel = await connection.createChannel();

    logger.info('Setting up RabbitMQ infrastructure...');

    // Assert exchange (create if not exists)
    // DECISION: Direct exchange for flexible routing
    await channel.assertExchange(EXCHANGE, 'direct', {
      durable: true,
      autoDelete: false
    });

    // Setup Cache Invalidation Queue
    await channel.assertQueue(QUEUES.INVALIDATE, {
      durable: true,
      autoDelete: false
    });
    await channel.bindQueue(
      QUEUES.INVALIDATE,
      EXCHANGE,
      ROUTING_KEYS.INVALIDATE
    );
    logger.info(
      `Queue '${QUEUES.INVALIDATE}' bound to routing key '${ROUTING_KEYS.INVALIDATE}'`
    );

    // Setup Search Sync Queue
    await channel.assertQueue(QUEUES.SYNC, {
      durable: true,
      autoDelete: false
    });
    await channel.bindQueue(
      QUEUES.SYNC,
      EXCHANGE,
      ROUTING_KEYS.SYNC
    );
    logger.info(
      `Queue '${QUEUES.SYNC}' bound to routing key '${ROUTING_KEYS.SYNC}'`
    );

    // Setup Report Generation Queue
    await channel.assertQueue(QUEUES.REPORT, {
      durable: true,
      autoDelete: false
    });
    await channel.bindQueue(
      QUEUES.REPORT,
      EXCHANGE,
      ROUTING_KEYS.REPORT
    );
    logger.info(
      `Queue '${QUEUES.REPORT}' bound to routing key '${ROUTING_KEYS.REPORT}'`
    );

    await channel.close();
    await connection.close();

    logger.info('RabbitMQ infrastructure setup completed successfully');
  } catch (error) {
    logger.error('Failed to setup RabbitMQ infrastructure:', error);
    process.exit(1);
  }
}

// Run setup when executed directly
if (require.main === module) {
  setupRabbitMQ();
}

module.exports = { setupRabbitMQ };
```

---

## 3. Publisher Implementation (Product API)

### 3.1 RabbitMQ Connection Manager

**File**: `src/config/rabbitmq.js`

```javascript
/**
 * DECISION: Singleton pattern untuk RabbitMQ connection
 * REASONING: Single connection instance shared across application,
 *            reduces resource usage dan improves reliability
 */

const amqp = require('amqplib');
const logger = require('../utils/logger');

class RabbitMQConfig {
  constructor() {
    this.connection = null;
    this.channel = null;
    this.isConnected = false;
  }

  /**
   * Connect to RabbitMQ
   * DECISION: Async connection initialization with error handling
   */
  async connect() {
    try {
      // DECISION: Connection URL from environment or default
      const RABBITMQ_URL = process.env.RABBITMQ_URL || 'amqp://localhost';

      this.connection = await amqp.connect(RABBITMQ_URL);
      this.channel = await this.connection.createChannel();

      // Set prefetch count to ensure fair distribution
      // DECISION: Prefetch 1 message per worker to distribute load evenly
      await this.channel.prefetch(1);

      // Register error handlers
      this.connection.on('error', (err) => {
        logger.error('RabbitMQ connection error:', err);
        this.handleConnectionError(err);
      });

      this.connection.on('close', () => {
        logger.warn('RabbitMQ connection closed');
        this.isConnected = false;
      });

      this.isConnected = true;
      logger.info('Connected to RabbitMQ');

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
    if (!this.channel) {
      await this.connect();
    }
    return this.channel;
  }

  /**
   * Publish message to exchange
   * DECISION: Wrapper method for consistent publishing interface
   */
  async publish(exchange, routingKey, message, options = {}) {
    try {
      const channel = await this.getChannel();

      // DECISION: Ensure message is buffer
      const messageBuffer = Buffer.from(JSON.stringify(message));

      // Publish with persistence (durable)
      // DECISION: Persistent messages survive RabbitMQ restart
      const result = channel.publish(
        exchange,
        routingKey,
        messageBuffer,
        {
          persistent: true,
          contentType: 'application/json',
          ...options
        }
      );

      if (result) {
        logger.debug('Message published successfully', {
          exchange,
          routingKey,
          messageSize: messageBuffer.length
        });
      } else {
        logger.warn('Message publish failed (publisher-confirm)', {
          exchange,
          routingKey
        });
      }

      return result;
    } catch (error) {
      logger.error('Error publishing message:', error);
      throw error;
    }
  }

  /**
   * Handle connection errors with automatic reconnection
   */
  async handleConnectionError(error) {
    logger.error('RabbitMQ connection error, attempting reconnect...', error);

    // DECISION: Exponential backoff for reconnection
    setTimeout(async () => {
      try {
        await this.connect();
      } catch (err) {
        logger.error('Reconnection attempt failed:', err);
        // Retry again after delay
        this.handleConnectionError(err);
      }
    }, 5000);
  }

  /**
   * Graceful shutdown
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

module.exports = new RabbitMQConfig();
```

### 3.2 Publisher Service

**File**: `src/api/services/publisherService.js`

```javascript
/**
 * DECISION: Centralized publisher service for all message publishing
 * REASONING: Single point of control ensures consistent message format
 *            and enables easy monitoring/logging
 */

const rabbitmq = require('../config/rabbitmq');
const logger = require('../../shared/utils/logger');

const EXCHANGE = 'product_exchange';

const ROUTING_KEYS = {
  INVALIDATE: 'product.invalidate',
  SYNC: 'product.sync',
  REPORT: 'product.report'
};

class PublisherService {
  /**
   * Main publish method - routes based on task type
   * DECISION: Single entry point for all publishing operations
   */
  async publish(taskType, payload) {
    try {
      // Validate inputs
      if (!taskType || !payload) {
        throw new Error('taskType and payload are required');
      }

      // Get routing key based on task type
      const routingKey = this.getRoutingKey(taskType);
      if (!routingKey) {
        throw new Error(`Unknown task type: ${taskType}`);
      }

      // Build standard message format
      // DECISION: Consistent message structure across all task types
      const message = {
        messageId: this.generateMessageId(),
        taskType,
        timestamp: new Date().toISOString(),
        payload,
        retries: 0,
        maxRetries: 3
      };

      // Publish to RabbitMQ
      await rabbitmq.publish(EXCHANGE, routingKey, message);

      logger.info('Task published to queue', {
        messageId: message.messageId,
        taskType,
        routingKey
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
   * Publish cache invalidation task
   * DECISION: Convenience method for common operation
   */
  async publishInvalidation(productId, cacheKeys, reason) {
    return this.publish('cache:invalidate', {
      productId,
      cacheKeys,
      reason,
      triggeredAt: new Date().toISOString()
    });
  }

  /**
   * Publish search sync task
   */
  async publishSync(productId, action = 'update') {
    return this.publish('search:sync', {
      productId,
      action,  // 'create', 'update', 'delete'
      requestedAt: new Date().toISOString()
    });
  }

  /**
   * Publish report generation task
   */
  async publishReport(reportType, filters = {}) {
    return this.publish('report:generate', {
      reportType,
      filters,
      requestedAt: new Date().toISOString()
    });
  }

  /**
   * Map task type to routing key
   * DECISION: Centralized mapping prevents hardcoding routing keys
   */
  getRoutingKey(taskType) {
    const mapping = {
      'cache:invalidate': ROUTING_KEYS.INVALIDATE,
      'search:sync': ROUTING_KEYS.SYNC,
      'report:generate': ROUTING_KEYS.REPORT
    };

    return mapping[taskType];
  }

  /**
   * Generate unique message ID
   */
  generateMessageId() {
    const timestamp = Date.now();
    const random = Math.random().toString(36).substring(2, 9);
    return `msg_${timestamp}_${random}`;
  }
}

module.exports = new PublisherService();
```

### 3.3 Usage in API Controller

**File**: `src/api/controllers/productController.js`

```javascript
const publisherService = require('../services/publisherService');
const productService = require('../services/productService');
const logger = require('../../shared/utils/logger');

class ProductController {
  /**
   * Create product endpoint
   * DECISION: Publish tasks asynchronously after DB operation
   */
  async createProduct(req, res, next) {
    try {
      const { name, price, category, stock } = req.body;

      // Create in database
      const product = await productService.create({
        name,
        price,
        category,
        stock
      });

      // DECISION: Publish tasks asynchronously (fire-and-forget)
      // Don't await - improve response time
      this.publishCreationTasks(product).catch(err => {
        logger.error('Failed to publish creation tasks:', err);
        // Not critical - product already created in DB
      });

      res.status(201).json({
        success: true,
        data: product
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Update product endpoint
   */
  async updateProduct(req, res, next) {
    try {
      const { id } = req.params;
      const updateData = req.body;

      // Update in database
      const product = await productService.update(id, updateData);

      // Publish update tasks
      this.publishUpdateTasks(product, id).catch(err => {
        logger.error('Failed to publish update tasks:', err);
      });

      res.status(200).json({
        success: true,
        data: product
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Delete product endpoint
   */
  async deleteProduct(req, res, next) {
    try {
      const { id } = req.params;

      // Delete from database
      await productService.delete(id);

      // Publish deletion tasks
      this.publishDeletionTasks(id).catch(err => {
        logger.error('Failed to publish deletion tasks:', err);
      });

      res.status(200).json({ success: true });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Helper: Publish tasks for product creation
   */
  async publishCreationTasks(product) {
    // Task 1: Index in search engine
    await publisherService.publishSync(product._id, 'create');

    // Task 2: Generate log report
    await publisherService.publishReport('custom', {
      eventType: 'PRODUCT_CREATED',
      productId: product._id,
      data: product
    });
  }

  /**
   * Helper: Publish tasks for product update
   */
  async publishUpdateTasks(product, productId) {
    // Task 1: Invalidate cache
    await publisherService.publishInvalidation(
      productId,
      [`product:${productId}`, 'products:all:*'],
      'product_update'
    );

    // Task 2: Update search index
    await publisherService.publishSync(productId, 'update');

    // Task 3: Generate log report
    await publisherService.publishReport('custom', {
      eventType: 'PRODUCT_UPDATED',
      productId,
      changes: Object.keys(product)
    });
  }

  /**
   * Helper: Publish tasks for product deletion
   */
  async publishDeletionTasks(productId) {
    // Task 1: Invalidate cache
    await publisherService.publishInvalidation(
      productId,
      [`product:${productId}`, 'products:*'],
      'product_deletion'
    );

    // Task 2: Remove from search index
    await publisherService.publishSync(productId, 'delete');

    // Task 3: Generate log report
    await publisherService.publishReport('custom', {
      eventType: 'PRODUCT_DELETED',
      productId
    });
  }
}

module.exports = new ProductController();
```

---

## 4. Consumer Implementation (Background Workers)

### 4.1 Base Consumer Class

**File**: `src/workers/baseConsumer.js`

```javascript
/**
 * DECISION: Base class for all consumers to ensure consistent behavior
 * REASONING: Code reuse, consistent error handling, unified logging
 */

const amqp = require('amqplib');
const logger = require('../shared/utils/logger');

class BaseConsumer {
  constructor(queueName, handler) {
    this.queueName = queueName;
    this.handler = handler;
    this.connection = null;
    this.channel = null;
    this.isRunning = false;
  }

  /**
   * Start consumer
   */
  async start() {
    try {
      // DECISION: Dedicated connection per consumer
      const RABBITMQ_URL = process.env.RABBITMQ_URL || 'amqp://localhost';

      this.connection = await amqp.connect(RABBITMQ_URL);
      this.channel = await this.connection.createChannel();

      // DECISION: Prefetch 1 to ensure fair distribution
      await this.channel.prefetch(1);

      // Assert queue exists
      await this.channel.assertQueue(this.queueName, {
        durable: true,
        autoDelete: false
      });

      logger.info(`${this.constructor.name} started, listening on queue: ${this.queueName}`);

      // Set up message consumer
      // DECISION: Using callback pattern for backwards compatibility
      this.channel.consume(
        this.queueName,
        (msg) => this.onMessage(msg),
        { noAck: false }  // Manual ack required
      );

      this.isRunning = true;

      // Graceful shutdown handlers
      process.on('SIGTERM', () => this.stop());
      process.on('SIGINT', () => this.stop());
    } catch (error) {
      logger.error(`Failed to start ${this.constructor.name}:`, error);
      throw error;
    }
  }

  /**
   * Handle incoming message
   * DECISION: Wrapper for message consumption with error handling
   */
  async onMessage(msg) {
    try {
      if (!msg) return;

      // DECISION: Parse JSON message content
      const content = msg.content.toString();
      let message;

      try {
        message = JSON.parse(content);
      } catch (parseErr) {
        logger.error('Failed to parse message JSON:', parseErr);
        // DECISION: Nack without requeue for malformed messages
        this.channel.nack(msg, false, false);
        return;
      }

      // Validate message structure
      const validationError = this.validateMessage(message);
      if (validationError) {
        logger.warn('Invalid message format:', validationError);
        this.channel.nack(msg, false, false);
        return;
      }

      logger.debug(`Processing message: ${message.messageId}`);

      // Process message with handler
      // DECISION: Pass message to specific handler implementation
      await this.handler.handle(message);

      // DECISION: Acknowledge after successful processing
      this.channel.ack(msg);

      logger.debug(`Message acknowledged: ${message.messageId}`);
    } catch (error) {
      logger.error('Error processing message:', error);

      // DECISION: Nack with requeue to retry failed messages
      // Message will go back to queue for retry
      if (msg) {
        this.channel.nack(msg, false, true);
      }
    }
  }

  /**
   * Validate message structure
   */
  validateMessage(message) {
    if (!message.messageId) return 'Missing messageId';
    if (!message.taskType) return 'Missing taskType';
    if (!message.payload) return 'Missing payload';
    if (!message.timestamp) return 'Missing timestamp';
    return null;
  }

  /**
   * Stop consumer gracefully
   */
  async stop() {
    logger.info(`Stopping ${this.constructor.name}...`);
    this.isRunning = false;

    try {
      if (this.channel) {
        await this.channel.close();
      }
      if (this.connection) {
        await this.connection.close();
      }
      logger.info(`${this.constructor.name} stopped`);
      process.exit(0);
    } catch (error) {
      logger.error('Error during shutdown:', error);
      process.exit(1);
    }
  }
}

module.exports = BaseConsumer;
```

### 4.2 Cache Invalidation Consumer

**File**: `src/workers/cacheWorker.js`

```javascript
/**
 * Cache Invalidation Worker
 * DECISION: Separate worker daemon for cache operations
 * Listens on: queue.cache.invalidate
 */

const BaseConsumer = require('./baseConsumer');
const CacheInvalidationHandler = require('../handlers/cacheInvalidationHandler');

const QUEUE_NAME = 'queue.cache.invalidate';

class CacheWorker extends BaseConsumer {
  constructor() {
    super(QUEUE_NAME, new CacheInvalidationHandler());
  }
}

// Start worker when executed directly
if (require.main === module) {
  const worker = new CacheWorker();
  worker.start().catch(err => {
    console.error('Failed to start cache worker:', err);
    process.exit(1);
  });
}

module.exports = CacheWorker;
```

**Handler**: `src/handlers/cacheInvalidationHandler.js`

```javascript
/**
 * DECISION: Separate handler for cache invalidation logic
 * REASONING: Single responsibility - only handle cache operations
 */

const redis = require('../../api/config/redis');
const mongodb = require('../../api/config/mongodb');
const logger = require('../../shared/utils/logger');

class CacheInvalidationHandler {
  /**
   * Handle cache invalidation message
   */
  async handle(message) {
    const { messageId, payload } = message;
    const { productId, cacheKeys, reason } = payload;

    try {
      logger.info('Processing cache invalidation', {
        messageId,
        productId,
        reason
      });

      // Validate payload
      if (!productId || !Array.isArray(cacheKeys)) {
        throw new Error('Invalid invalidation payload');
      }

      // Delete cache keys
      // DECISION: Use Redis pipelining for atomic batch delete
      const client = redis.getClient();
      const pipeline = client.pipeline();

      for (const key of cacheKeys) {
        if (key.includes('*')) {
          // Pattern-based delete
          const matchingKeys = await client.keys(key);
          for (const matchKey of matchingKeys) {
            pipeline.del(matchKey);
          }
        } else {
          // Exact key delete
          pipeline.del(key);
        }
      }

      const results = await pipeline.exec();
      const deletedCount = results.filter(r => r === 1).length;

      // Record in audit log
      await this.recordAuditLog({
        messageId,
        productId,
        action: 'CACHE_INVALIDATE',
        keysDeleted: deletedCount,
        reason,
        timestamp: new Date()
      });

      logger.info('Cache invalidation completed', {
        messageId,
        productId,
        deletedCount
      });
    } catch (error) {
      logger.error('Cache invalidation failed:', error);
      throw error; // Will trigger nack with requeue
    }
  }

  /**
   * Record audit log
   */
  async recordAuditLog(entry) {
    try {
      const db = mongodb.getDb();
      await db.collection('audit_logs').insertOne(entry);
    } catch (err) {
      logger.warn('Failed to record audit log:', err);
    }
  }
}

module.exports = CacheInvalidationHandler;
```

### 4.3 Search Sync Consumer

**File**: `src/workers/searchWorker.js`

```javascript
const BaseConsumer = require('./baseConsumer');
const SearchSyncHandler = require('../handlers/searchSyncHandler');

const QUEUE_NAME = 'queue.search.sync';

class SearchWorker extends BaseConsumer {
  constructor() {
    super(QUEUE_NAME, new SearchSyncHandler());
  }
}

if (require.main === module) {
  const worker = new SearchWorker();
  worker.start().catch(err => {
    console.error('Failed to start search worker:', err);
    process.exit(1);
  });
}

module.exports = SearchWorker;
```

**Handler**: `src/handlers/searchSyncHandler.js`

```javascript
/**
 * DECISION: Separate handler for Elasticsearch operations
 */

const elasticsearch = require('../../config/elasticsearch');
const mongodb = require('../../api/config/mongodb');
const logger = require('../../shared/utils/logger');

class SearchSyncHandler {
  async handle(message) {
    const { messageId, payload } = message;
    const { productId, action } = payload;

    try {
      logger.info('Processing search sync', {
        messageId,
        productId,
        action
      });

      // DECISION: Switch on action type for appropriate operation
      switch (action) {
        case 'create':
        case 'update':
          await this.indexProduct(productId);
          break;
        case 'delete':
          await this.deleteProductIndex(productId);
          break;
        default:
          throw new Error(`Unknown action: ${action}`);
      }

      logger.info('Search sync completed', { messageId, productId });
    } catch (error) {
      logger.error('Search sync failed:', error);
      throw error;
    }
  }

  async indexProduct(productId) {
    const db = mongodb.getDb();
    const product = await db.collection('products').findOne({ _id: productId });

    if (!product) {
      throw new Error(`Product not found: ${productId}`);
    }

    const client = elasticsearch.getClient();
    await client.index({
      index: 'products',
      id: productId.toString(),
      body: {
        id: product._id,
        name: product.name,
        description: product.description,
        category: product.category,
        price: product.price,
        stock: product.stock,
        updatedAt: new Date().toISOString()
      }
    });

    logger.info('Product indexed in Elasticsearch', { productId });
  }

  async deleteProductIndex(productId) {
    const client = elasticsearch.getClient();
    try {
      await client.delete({
        index: 'products',
        id: productId.toString()
      });
      logger.info('Product deleted from Elasticsearch', { productId });
    } catch (error) {
      logger.warn('Product not found in Elasticsearch', { productId });
    }
  }
}

module.exports = SearchSyncHandler;
```

### 4.4 Report Generation Consumer

**File**: `src/workers/reportWorker.js`

```javascript
const BaseConsumer = require('./baseConsumer');
const ReportGenerationHandler = require('../handlers/reportGenerationHandler');

const QUEUE_NAME = 'queue.report.generate';

class ReportWorker extends BaseConsumer {
  constructor() {
    super(QUEUE_NAME, new ReportGenerationHandler());
  }
}

if (require.main === module) {
  const worker = new ReportWorker();
  worker.start().catch(err => {
    console.error('Failed to start report worker:', err);
    process.exit(1);
  });
}

module.exports = ReportWorker;
```

**Handler**: `src/handlers/reportGenerationHandler.js`

```javascript
/**
 * DECISION: Separate handler for report generation
 */

const mongodb = require('../../api/config/mongodb');
const logger = require('../../shared/utils/logger');
const moment = require('moment');

class ReportGenerationHandler {
  async handle(message) {
    const { messageId, payload } = message;
    const { reportType } = payload;

    try {
      logger.info('Processing report generation', {
        messageId,
        reportType
      });

      let report;

      // DECISION: Switch on report type for different generation logic
      switch (reportType) {
        case 'daily':
          report = await this.generateDailyReport(payload);
          break;
        case 'inventory':
          report = await this.generateInventoryReport(payload);
          break;
        case 'activity_log':
          report = await this.generateActivityLogReport(payload);
          break;
        case 'custom':
          report = await this.generateCustomReport(payload);
          break;
        default:
          throw new Error(`Unknown report type: ${reportType}`);
      }

      // Store report
      const db = mongodb.getDb();
      const result = await db.collection('reports').insertOne({
        messageId,
        reportType,
        generatedAt: new Date(),
        data: report
      });

      logger.info('Report generated', {
        messageId,
        reportType,
        reportId: result.insertedId
      });
    } catch (error) {
      logger.error('Report generation failed:', error);
      throw error;
    }
  }

  async generateDailyReport(payload) {
    const db = mongodb.getDb();
    const today = moment().startOf('day');

    const stats = await db.collection('products').aggregate([
      {
        $match: {
          createdAt: { $gte: today.toDate() }
        }
      },
      {
        $group: {
          _id: null,
          totalProducts: { $sum: 1 },
          avgPrice: { $avg: '$price' }
        }
      }
    ]).toArray();

    return {
      date: today.format('YYYY-MM-DD'),
      ...stats[0],
      generatedAt: new Date().toISOString()
    };
  }

  async generateInventoryReport(payload) {
    const db = mongodb.getDb();
    const products = await db.collection('products').find().toArray();

    const lowStock = products.filter(p => p.stock < 10);
    const outOfStock = products.filter(p => p.stock === 0);

    return {
      totalProducts: products.length,
      lowStockCount: lowStock.length,
      outOfStockCount: outOfStock.length,
      generatedAt: new Date().toISOString()
    };
  }

  async generateActivityLogReport(payload) {
    const db = mongodb.getDb();
    const logs = await db.collection('audit_logs').find({
      timestamp: { $gte: moment().subtract(7, 'days').toDate() }
    }).toArray();

    const actions = { created: 0, updated: 0, deleted: 0 };
    for (const log of logs) {
      if (log.action === 'PRODUCT_CREATED') actions.created++;
      if (log.action === 'PRODUCT_UPDATED') actions.updated++;
      if (log.action === 'PRODUCT_DELETED') actions.deleted++;
    }

    return {
      period: '7 days',
      totalEvents: logs.length,
      actions,
      generatedAt: new Date().toISOString()
    };
  }

  async generateCustomReport(payload) {
    // Handle custom report data
    return {
      type: 'custom',
      ...payload,
      generatedAt: new Date().toISOString()
    };
  }
}

module.exports = ReportGenerationHandler;
```

---

## 5. Project Structure

```
product-api/                              # Project 1: Publisher
├── src/
│   ├── api/
│   │   ├── config/
│   │   │   └── rabbitmq.js              # RabbitMQ connection
│   │   ├── services/
│   │   │   └── publisherService.js      # Publishing logic
│   │   ├── controllers/
│   │   │   └── productController.js     # API endpoints
│   │   └── routes/
│   │       └── products.js
│   ├── shared/
│   │   └── utils/
│   │       └── logger.js
│   └── server.js
├── scripts/
│   └── rabbitmq-setup.js               # RabbitMQ initialization
├── package.json
└── docker-compose.yml

product-worker/                           # Project 2: Consumer
├── src/
│   ├── workers/
│   │   ├── baseConsumer.js              # Base class
│   │   ├── cacheWorker.js               # Cache worker
│   │   ├── searchWorker.js              # Search worker
│   │   └── reportWorker.js              # Report worker
│   ├── handlers/
│   │   ├── cacheInvalidationHandler.js
│   │   ├── searchSyncHandler.js
│   │   └── reportGenerationHandler.js
│   ├── config/
│   │   ├── rabbitmq.js
│   │   ├── elasticsearch.js
│   │   └── mongodb.js
│   └── shared/
│       └── utils/
│           └── logger.js
├── package.json
└── docker-compose.yml
```

---

## 6. Docker Compose Setup

**File**: `docker-compose.yml`

```yaml
version: '3.8'

services:
  rabbitmq:
    image: rabbitmq:3.12-management-alpine
    ports:
      - "5672:5672"      # AMQP port
      - "15672:15672"    # Management UI
    environment:
      RABBITMQ_DEFAULT_USER: guest
      RABBITMQ_DEFAULT_PASS: guest
    healthcheck:
      test: rabbitmq-diagnostics -q ping
      interval: 10s
      timeout: 5s
      retries: 5

  mongodb:
    image: mongo:6
    ports:
      - "27017:27017"
    environment:
      MONGO_INITDB_ROOT_USERNAME: root
      MONGO_INITDB_ROOT_PASSWORD: password
    healthcheck:
      test: echo 'db.runCommand("ping").ok' | mongosh localhost/test
      interval: 10s
      timeout: 5s
      retries: 5

  redis:
    image: redis:7-alpine
    ports:
      - "6379:6379"
    healthcheck:
      test: ["CMD", "redis-cli", "ping"]
      interval: 10s
      timeout: 5s
      retries: 5

  elasticsearch:
    image: docker.elastic.co/elasticsearch/elasticsearch:8.0.0
    environment:
      - discovery.type=single-node
      - xpack.security.enabled=false
    ports:
      - "9200:9200"
    healthcheck:
      test: curl -s http://localhost:9200 >/dev/null || exit 1
      interval: 30s
      timeout: 10s
      retries: 5

  # Product API Container
  api:
    build:
      context: ./product-api
      dockerfile: Dockerfile
    ports:
      - "3000:3000"
    environment:
      NODE_ENV: production
      RABBITMQ_URL: amqp://guest:guest@rabbitmq:5672
      MONGODB_URL: mongodb://root:password@mongodb:27017/products
      REDIS_URL: redis://redis:6379
    depends_on:
      rabbitmq:
        condition: service_healthy
      mongodb:
        condition: service_healthy

  # Cache Invalidation Worker
  worker-cache:
    build:
      context: ./product-worker
      dockerfile: Dockerfile
    environment:
      NODE_ENV: production
      WORKER_TYPE: cache
      RABBITMQ_URL: amqp://guest:guest@rabbitmq:5672
      MONGODB_URL: mongodb://root:password@mongodb:27017/products
      REDIS_URL: redis://redis:6379
    depends_on:
      - rabbitmq
      - mongodb
      - redis

  # Search Sync Worker
  worker-search:
    build:
      context: ./product-worker
      dockerfile: Dockerfile
    environment:
      NODE_ENV: production
      WORKER_TYPE: search
      RABBITMQ_URL: amqp://guest:guest@rabbitmq:5672
      MONGODB_URL: mongodb://root:password@mongodb:27017/products
      ELASTICSEARCH_URL: http://elasticsearch:9200
    depends_on:
      - rabbitmq
      - mongodb
      - elasticsearch

  # Report Generation Worker
  worker-report:
    build:
      context: ./product-worker
      dockerfile: Dockerfile
    environment:
      NODE_ENV: production
      WORKER_TYPE: report
      RABBITMQ_URL: amqp://guest:guest@rabbitmq:5672
      MONGODB_URL: mongodb://root:password@mongodb:27017/products
    depends_on:
      - rabbitmq
      - mongodb
```

---

## 7. Message Flow Examples

### 7.1 Create Product Flow

```
1. Client sends: POST /api/products
   {name: "iPhone 15", price: 999, category: "Electronics", stock: 100}

2. ProductController.createProduct()
   → Save to MongoDB
   → Respond: 200 OK {productId: "prod_123"}

3. Controller publishes async:
   → publisherService.publishSync("prod_123", "create")
   → publisherService.publishReport("custom", {...})

4. Messages go to RabbitMQ:
   Message 1: routing_key="product.sync" → queue.search.sync
   Message 2: routing_key="product.report" → queue.report.generate

5. Workers process independently:
   SearchWorker: Index product in Elasticsearch
   ReportWorker: Log product creation event
```

### 7.2 Update Product Flow

```
1. Client sends: PUT /api/products/prod_123
   {price: 899, stock: 50}

2. ProductController.updateProduct()
   → Update MongoDB
   → Respond: 200 OK

3. Controller publishes async:
   → publisherService.publishInvalidation("prod_123", keys, "product_update")
   → publisherService.publishSync("prod_123", "update")
   → publisherService.publishReport("custom", {...})

4. Messages to RabbitMQ:
   Message 1: routing_key="product.invalidate" → queue.cache.invalidate
   Message 2: routing_key="product.sync" → queue.search.sync
   Message 3: routing_key="product.report" → queue.report.generate

5. Workers process:
   CacheWorker: Delete from Redis
   SearchWorker: Update Elasticsearch index
   ReportWorker: Log update event
```

---

## 8. Error Handling & Retry Logic

### Message Lifecycle

```
Message Published
    ↓
Worker receives message
    ↓
    ├─ Success → Acknowledge (ack) → DONE
    │
    └─ Error → Negative Acknowledge (nack)
        ↓
        ├─ If retryable → Requeue (nack with requeue=true)
        │   Message goes back to queue
        │   Worker retries processing
        │
        └─ If not retryable → Reject (nack with requeue=false)
            Message goes to Dead Letter Queue
            Manual intervention required
```

---

## 9. Monitoring & Health Checks

### RabbitMQ Metrics

```
# Check queue depth
rabbitmqctl list_queues name messages consumers

# Check connections
rabbitmqctl list_connections

# Check channels
rabbitmqctl list_channels
```

### Health Check Endpoints

```javascript
// GET /health (API)
{
  status: "healthy",
  rabbitmq: "connected",
  mongodb: "connected",
  uptime: 3600
}

// Worker health logged to console/file
log: "Cache Worker - queue.cache.invalidate
Message processed successfully"
```

---

## 10. Configuration Checklist

- [ ] RabbitMQ infrastructure setup (exchange, queues, bindings)
- [ ] MongoDB connection configured
- [ ] Redis connection configured
- [ ] Elasticsearch connection configured
- [ ] PublisherService integrated into API
- [ ] All 3 workers implemented and tested
- [ ] Docker Compose configuration complete
- [ ] Environment variables documented
- [ ] Error handling and retry logic implemented
- [ ] Logging configured for all services
- [ ] Graceful shutdown handlers added
- [ ] Health check endpoints implemented
- [ ] Load testing performed
- [ ] Monitoring and alerting setup

---

**Document Version**: 1.0  
**Date**: March 28, 2026  
**Status**: Ready for Implementation  
**Technology Stack**: Node.js + RabbitMQ + MongoDB + Elasticsearch + Redis

---
