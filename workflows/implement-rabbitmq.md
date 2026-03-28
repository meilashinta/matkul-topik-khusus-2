# Workflow: RabbitMQ Integration Implementation

**Version**: 1.0  
**Date**: March 28, 2026  
**Purpose**: Standard workflow untuk integrasikan RabbitMQ ke product-api & product-worker  
**Pattern**: Publisher-Consumer dengan Direct Exchange Routing

---

## 1. Architecture Overview

```
┌─────────────────────────────────────────────────────────────────┐
│                   PRODUCT API (Publisher)                       │
│                                                                  │
│  Endpoint: POST /api/products                                   │
│     │                                                           │
│     ├─→ ProductController                                       │
│     │        │                                                  │
│     ├─→ ProductService                                          │
│     │        │                                                  │
│     ├─→ MongoDB (Save Product)                                  │
│     │        │                                                  │
│     ├─→ PublisherService.publish(...)                           │
│            │                                                   │
│            ├─→ RabbitMQConfig.publish()                         │
│                   │                                            │
│                   └─→ AMQP Connection                           │
└────────────────────────────────────────────────────────────────┘
                         │
                         │ Message Publishing
                         ▼
┌─────────────────────────────────────────────────────────────────┐
│              RabbitMQ Message Broker                            │
│                                                                  │
│  Exchange: product_exchange  (Direct Routing)                  │
│     │                                                           │
│     ├─→ Routing Key: product.cache ──→ Queue: queue.cache      │
│     ├─→ Routing Key: product.search ─→ Queue: queue.search     │
│     └─→ Routing Key: product.report ─→ Queue: queue.report     │
└────────────────────────────────────────────────────────────────┘
        │            │            │
        │ Messages   │ Messages   │ Messages
        ▼            ▼            ▼
┌──────────────┐ ┌──────────────┐ ┌──────────────┐
│ Cache Worker │ │ Search Worker│ │ Report Worker│
│              │ │              │ │              │
│ BaseConsumer │ │ BaseConsumer │ │ BaseConsumer │
│     │        │ │     │        │ │     │        │
│ Handler:     │ │ Handler:     │ │ Handler:     │
│  CacheInval  │ │  SearchSync  │ │  ReportGen   │
└──────────────┘ └──────────────┘ └──────────────┘
     │                │                │
     ▼                ▼                ▼
   Redis          Elasticsearch      MongoDB
  (Delete        (Index/Delete)     (Logs/Reports)
   Keys)
```

---

## 2. Phase 1: RabbitMQ Setup & Configuration

### 2.1 Prerequisites

**Tools Required**:
```bash
# Node.js Version
node --version  # v18.0.0 or higher

# Package: amqplib
npm install amqplib

# Package: logger (winston or equivalent)
npm install winston

# Docker (optional, for local RabbitMQ)
docker run -d \
  --name rabbitmq \
  -p 5672:5672 \
  -p 15672:15672 \
  rabbitmq:3.12-management-alpine
```

### 2.2 Environment Configuration

**File**: `.env` (both projects)

```env
# RabbitMQ Configuration
RABBITMQ_URL=amqp://guest:guest@localhost:5672
RABBITMQ_EXCHANGE=product_exchange
RABBITMQ_EXCHANGE_TYPE=direct

# RabbitMQ Routing Keys
RABBITMQ_ROUTING_KEY_CACHE=product.cache
RABBITMQ_ROUTING_KEY_SEARCH=product.search
RABBITMQ_ROUTING_KEY_REPORT=product.report

# RabbitMQ Queues
RABBITMQ_QUEUE_CACHE=queue.cache.invalidate
RABBITMQ_QUEUE_SEARCH=queue.search.sync
RABBITMQ_QUEUE_REPORT=queue.report.generate

# Logging
LOG_LEVEL=info
LOG_FORMAT=json
```

### 2.3 Initialize RabbitMQ Infrastructure

**File**: `scripts/init-rabbitmq.js` (Run once before starting workers)

```javascript
/**
 * Initialize RabbitMQ Infrastructure
 * DECISION: Centralized setup script ensures all queues/exchanges exist
 * RUN: node scripts/init-rabbitmq.js
 */

const amqp = require('amqplib');
const logger = require('../src/shared/utils/logger');

const CONFIG = {
  RABBITMQ_URL: process.env.RABBITMQ_URL || 'amqp://localhost',
  EXCHANGE: 'product_exchange',
  EXCHANGE_TYPE: 'direct',
  QUEUES: {
    CACHE: 'queue.cache.invalidate',
    SEARCH: 'queue.search.sync',
    REPORT: 'queue.report.generate'
  },
  ROUTING_KEYS: {
    CACHE: 'product.cache',
    SEARCH: 'product.search',
    REPORT: 'product.report'
  }
};

async function initializeRabbitMQ() {
  let connection;
  let channel;

  try {
    logger.info('Connecting to RabbitMQ...');

    // Step 1: Connect to RabbitMQ
    connection = await amqp.connect(CONFIG.RABBITMQ_URL);
    logger.info('✓ Connected to RabbitMQ');

    // Step 2: Create channel
    channel = await connection.createChannel();
    logger.info('✓ Channel created');

    // Step 3: Assert Exchange
    // DECISION: durable=true ensures exchange survives broker restart
    await channel.assertExchange(
      CONFIG.EXCHANGE,
      CONFIG.EXCHANGE_TYPE,
      {
        durable: true,
        autoDelete: false
      }
    );
    logger.info(`✓ Exchange '${CONFIG.EXCHANGE}' created (type: ${CONFIG.EXCHANGE_TYPE})`);

    // Step 4: Assert Queues and Bind to Exchange
    for (const [name, queueName] of Object.entries(CONFIG.QUEUES)) {
      const routingKey = CONFIG.ROUTING_KEYS[name];

      // DECISION: durable=true ensures queue survives broker restart
      // DECISION: arguments.x-dead-letter-exchange enables retry logic
      await channel.assertQueue(queueName, {
        durable: true,
        autoDelete: false,
        arguments: {
          'x-dead-letter-exchange': `${CONFIG.EXCHANGE}.dlx`
        }
      });
      logger.info(`✓ Queue '${queueName}' created`);

      // Bind queue to exchange with routing key
      await channel.bindQueue(queueName, CONFIG.EXCHANGE, routingKey);
      logger.info(
        `✓ Queue '${queueName}' bound to exchange with routing key '${routingKey}'`
      );
    }

    // Step 5: Create Dead Letter Exchange (for failed messages)
    // DECISION: Dead Letter Exchange untuk handle pesan yang gagal diproses
    await channel.assertExchange(`${CONFIG.EXCHANGE}.dlx`, 'direct', {
      durable: true,
      autoDelete: false
    });
    logger.info('✓ Dead Letter Exchange created');

    // Step 6: Create Dead Letter Queues
    for (const queueName of Object.values(CONFIG.QUEUES)) {
      const dlqName = `${queueName}.dlq`;
      await channel.assertQueue(dlqName, {
        durable: true,
        autoDelete: false
      });
      await channel.bindQueue(dlqName, `${CONFIG.EXCHANGE}.dlx`, queueName);
      logger.info(`✓ Dead Letter Queue '${dlqName}' created`);
    }

    logger.info('✅ RabbitMQ infrastructure initialized successfully!');

    await channel.close();
    await connection.close();
  } catch (error) {
    logger.error('❌ Failed to initialize RabbitMQ:', error);
    process.exit(1);
  }
}

// Run initialization
initializeRabbitMQ();

module.exports = { initializeRabbitMQ };
```

**Run Command**:
```bash
node scripts/init-rabbitmq.js
```

---

## 3. Phase 2: Publisher Implementation (product-api)

### 3.1 RabbitMQ Connection Manager

**File**: `src/config/rabbitmq.js`

```javascript
/**
 * RabbitMQ Connection Manager
 * DECISION: Singleton pattern untuk single connection instance
 * PURPOSE: Centralized connection management dengan auto-recovery
 */

const amqp = require('amqplib');
const logger = require('../shared/utils/logger');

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
      // prefetch(1) = worker hanya dapat 1 message sekaligus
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
      // Attempt 1: 5s, Attempt 2: 10s, Attempt 3: 20s, etc.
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
   * DECISION: Close channel first, then connection untuk ensure cleanup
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
```

### 3.2 Publisher Service

**File**: `src/api/services/publisherService.js`

```javascript
/**
 * Publisher Service
 * DECISION: Centralized publisher untuk consistent message format
 * PURPOSE: Single entry point untuk semua message publishing operations
 */

const rabbitmq = require('../../config/rabbitmq');
const logger = require('../../shared/utils/logger');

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
   * @param {string} taskType - Type of task (cache:invalidate, search:sync, report:generate)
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
```

### 3.3 Usage in API Controller

**File**: `src/api/controllers/productController.js`

```javascript
/**
 * Product Controller
 * DECISION: Thin controller yang delegate ke service layer
 */

const publisherService = require('../services/publisherService');
const productService = require('../services/productService');
const logger = require('../../shared/utils/logger');

class ProductController {
  /**
   * Create product
   * DECISION: Publish tasks asynchronously (fire-and-forget)
   *           Don't await - improves response time
   */
  async createProduct(req, res, next) {
    try {
      const { name, price, category, stock } = req.body;

      // Step 1: Create product in database
      const product = await productService.create({
        name,
        price,
        category,
        stock
      });

      // Step 2: Publish background tasks (non-blocking)
      // DECISION: Use .catch() untuk handle publishing errors without blocking
      this.publishCreationTasks(product).catch((err) => {
        logger.error('Failed to publish creation tasks:', err);
        // Not critical to API response
      });

      // Step 3: Return response
      res.status(201).json({
        success: true,
        message: 'Product created successfully',
        data: product
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Update product
   */
  async updateProduct(req, res, next) {
    try {
      const { id } = req.params;

      const product = await productService.update(id, req.body);

      // Publish update tasks
      this.publishUpdateTasks(product, id).catch((err) => {
        logger.error('Failed to publish update tasks:', err);
      });

      res.status(200).json({
        success: true,
        message: 'Product updated successfully',
        data: product
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Delete product
   */
  async deleteProduct(req, res, next) {
    try {
      const { id } = req.params;

      await productService.delete(id);

      // Publish deletion tasks
      this.publishDeletionTasks(id).catch((err) => {
        logger.error('Failed to publish deletion tasks:', err);
      });

      res.status(200).json({
        success: true,
        message: 'Product deleted successfully'
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Helper: Publish tasks for creation
   * DECISION: Separate method untuk code organization
   */
  async publishCreationTasks(product) {
    // Task 1: Index in search engine
    await publisherService.publishSync(product._id, 'create');

    // Task 2: Generate log report
    await publisherService.publishReport('custom', {
      eventType: 'PRODUCT_CREATED',
      productId: product._id
    });
  }

  /**
   * Helper: Publish tasks for update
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
      productId
    });
  }

  /**
   * Helper: Publish tasks for deletion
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

## 4. Phase 3: Consumer Implementation (product-worker)

### 4.1 Base Consumer Class

**File**: `src/workers/baseConsumer.js`

```javascript
/**
 * Base Consumer Class
 * DECISION: Abstract base class untuk semua consumer types
 * REASONING: Code reuse, consistent behavior, unified error handling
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
    this.reconnectAttempts = 0;
    this.maxReconnectAttempts = 5;
    this.reconnectDelay = 5000;
  }

  /**
   * Start consumer daemon
   * DECISION: Async/await untuk cleaner error handling
   */
  async start() {
    try {
      await this.connect();
      this.setupGracefulShutdown();
      logger.info(`✓ ${this.constructor.name} started, listening on: ${this.queueName}`);
    } catch (error) {
      logger.error(`Failed to start ${this.constructor.name}:`, error);
      throw error;
    }
  }

  /**
   * Connect to RabbitMQ
   * DECISION: Dedicated connection per consumer untuk isolation
   */
  async connect() {
    try {
      const RABBITMQ_URL = process.env.RABBITMQ_URL || 'amqp://localhost';

      logger.info(`Connecting to RabbitMQ: ${RABBITMQ_URL}`);
      this.connection = await amqp.connect(RABBITMQ_URL);

      // DECISION: Handle connection errors untuk auto-recovery
      this.connection.on('error', (err) => {
        logger.error('Connection error:', err);
        this.handleConnectionError(err);
      });

      this.connection.on('close', () => {
        logger.warn('Connection closed unexpectedly');
        this.isRunning = false;
      });

      this.channel = await this.connection.createChannel();

      // DECISION: Set prefetch(1) untuk fair work distribution
      // Worker akan hanya dapat 1 message sekaligus
      await this.channel.prefetch(1);

      // Assert queue exists
      await this.channel.assertQueue(this.queueName, {
        durable: true,
        autoDelete: false
      });

      this.isRunning = true;
      this.reconnectAttempts = 0;

      logger.info(`✓ Connected to RabbitMQ, channel created`);

      // Start consuming messages
      // DECISION: noAck=false untuk manual acknowledgment
      this.channel.consume(
        this.queueName,
        (msg) => this.onMessage(msg),
        { noAck: false }
      );
    } catch (error) {
      logger.error('Failed to connect:', error);
      throw error;
    }
  }

  /**
   * Message handler dengan error handling
   * DECISION: Wrapper untuk consistent message processing flow
   */
  async onMessage(msg) {
    try {
      if (!msg) return;

      // Step 1: Parse message
      const content = msg.content.toString();
      let message;

      try {
        message = JSON.parse(content);
      } catch (parseErr) {
        logger.error('Failed to parse message JSON:', parseErr);
        // DECISION: Nack without requeue untuk malformed messages
        // Prevents infinite retry loop dari corrupt data
        this.channel.nack(msg, false, false);
        return;
      }

      // Step 2: Validate message structure
      const validationError = this.validateMessage(message);
      if (validationError) {
        logger.warn('Invalid message format:', validationError);
        this.channel.nack(msg, false, false);
        return;
      }

      logger.debug(`Processing message: ${message.messageId}`);

      // Step 3: Process message dengan handler
      // DECISION: Pass message ke specific handler implementation
      await this.handler.handle(message);

      // Step 4: Acknowledge hanya setelah successful processing
      this.channel.ack(msg);

      logger.debug(`✓ Message acknowledged: ${message.messageId}`);
    } catch (error) {
      logger.error('Message processing error:', error);

      // DECISION: Nack dengan requeue=true untuk retry
      // Message kembali ke queue untuk dicoba lagi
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
   * Handle connection errors dengan exponential backoff
   */
  async handleConnectionError(error) {
    if (!this.isRunning) return;

    this.reconnectAttempts++;

    if (this.reconnectAttempts > this.maxReconnectAttempts) {
      logger.error('Max reconnect attempts exceeded. Exiting...');
      process.exit(1);
    }

    // DECISION: Exponential backoff untuk avoid connection storms
    const delay = Math.min(
      this.reconnectDelay * Math.pow(2, this.reconnectAttempts - 1),
      60000
    );

    logger.warn(
      `Reconnecting in ${delay}ms (attempt ${this.reconnectAttempts}/${this.maxReconnectAttempts})`
    );

    setTimeout(async () => {
      try {
        await this.connect();
      } catch (err) {
        this.handleConnectionError(err);
      }
    }, delay);
  }

  /**
   * Setup graceful shutdown handlers
   */
  setupGracefulShutdown() {
    process.on('SIGTERM', () => this.stop());
    process.on('SIGINT', () => this.stop());
  }

  /**
   * Graceful shutdown
   * DECISION: Close channel first, then connection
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
      logger.info('✓ Shutdown complete');
      process.exit(0);
    } catch (error) {
      logger.error('Shutdown error:', error);
      process.exit(1);
    }
  }
}

module.exports = BaseConsumer;
```

### 4.2 Cache Worker & Handler

**File**: `src/workers/cacheWorker.js`

```javascript
/**
 * Cache Invalidation Worker
 * DECISION: Separate worker daemon untuk cache operations
 * Listens: queue.cache.invalidate
 */

const BaseConsumer = require('./baseConsumer');
const CacheInvalidationHandler = require('../handlers/cacheInvalidationHandler');

const QUEUE_NAME = process.env.RABBITMQ_QUEUE_CACHE || 'queue.cache.invalidate';

class CacheWorker extends BaseConsumer {
  constructor() {
    super(QUEUE_NAME, new CacheInvalidationHandler());
  }
}

// Start worker
if (require.main === module) {
  const worker = new CacheWorker();
  worker.start().catch((err) => {
    console.error('Failed to start cache worker:', err);
    process.exit(1);
  });
}

module.exports = CacheWorker;
```

**File**: `src/handlers/cacheInvalidationHandler.js`

```javascript
/**
 * Cache Invalidation Handler
 * DECISION: Separate handler untuk cache-specific logic
 * Responsibility: Delete cache keys dari Redis
 */

const redis = require('../../config/redis');
const mongodb = require('../../config/mongodb');
const logger = require('../../shared/utils/logger');

class CacheInvalidationHandler {
  /**
   * Handle cache invalidation message
   * DECISION: Async/await untuk cleaner error handling
   */
  async handle(message) {
    const { messageId, payload } = message;
    const { productId, cacheKeys } = payload;

    try {
      logger.info('Processing cache invalidation', {
        messageId,
        productId,
        keyCount: cacheKeys.length
      });

      // Validate
      if (!productId || !Array.isArray(cacheKeys)) {
        throw new Error('Invalid cache invalidation payload');
      }

      // Step 1: Delete cache keys
      // DECISION: Use Redis pipelining untuk atomic batch operations
      const client = redis.getClient();
      const pipeline = client.pipeline();

      for (const key of cacheKeys) {
        if (key.includes('*')) {
          // Pattern-based delete
          const matchingKeys = await client.keys(key);
          logger.debug(`Pattern '${key}' matched ${matchingKeys.length} keys`);
          matchingKeys.forEach((k) => pipeline.del(k));
        } else {
          // Exact key delete
          pipeline.del(key);
        }
      }

      const results = await pipeline.exec();
      const deletedCount = results.filter((r) => r === 1).length;

      // Step 2: Record audit log
      // DECISION: Async logging dengan catch() to not block processing
      await this.recordAuditLog({
        messageId,
        productId,
        action: 'CACHE_INVALIDATE',
        keysDeleted: deletedCount,
        timestamp: new Date()
      }).catch((err) => {
        logger.warn('Failed to record audit log:', err);
      });

      logger.info('✓ Cache invalidation completed', {
        messageId,
        productId,
        deletedCount
      });
    } catch (error) {
      logger.error('✗ Cache invalidation failed:', error);
      // DECISION: Throw error untuk trigger requeue di BaseConsumer
      throw error;
    }
  }

  /**
   * Record audit log
   */
  async recordAuditLog(entry) {
    const db = mongodb.getDb();
    await db.collection('audit_logs').insertOne(entry);
  }
}

module.exports = CacheInvalidationHandler;
```

### 4.3 Search Worker & Handler

**File**: `src/workers/searchWorker.js`

```javascript
/**
 * Search Sync Worker
 * Listens: queue.search.sync
 */

const BaseConsumer = require('./baseConsumer');
const SearchSyncHandler = require('../handlers/searchSyncHandler');

const QUEUE_NAME = process.env.RABBITMQ_QUEUE_SEARCH || 'queue.search.sync';

class SearchWorker extends BaseConsumer {
  constructor() {
    super(QUEUE_NAME, new SearchSyncHandler());
  }
}

if (require.main === module) {
  const worker = new SearchWorker();
  worker.start().catch((err) => {
    console.error('Failed to start search worker:', err);
    process.exit(1);
  });
}

module.exports = SearchWorker;
```

**File**: `src/handlers/searchSyncHandler.js`

```javascript
/**
 * Search Sync Handler
 * DECISION: Separate handler untuk Elasticsearch operations
 */

const elasticsearch = require('../../config/elasticsearch');
const mongodb = require('../../config/mongodb');
const logger = require('../../shared/utils/logger');

class SearchSyncHandler {
  /**
   * Handle search sync message
   * DECISION: Switch/case untuk route ke method berdasarkan action
   */
  async handle(message) {
    const { messageId, payload } = message;
    const { productId, action } = payload;

    try {
      logger.info('Processing search sync', {
        messageId,
        productId,
        action
      });

      // DECISION: Switch pada action type untuk optimal operation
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

      logger.info('✓ Search sync completed', { messageId, productId, action });
    } catch (error) {
      logger.error('✗ Search sync failed:', error);
      throw error;
    }
  }

  /**
   * Index product in Elasticsearch
   */
  async indexProduct(productId) {
    // Step 1: Fetch product from MongoDB
    const db = mongodb.getDb();
    const product = await db.collection('products').findOne({ _id: productId });

    if (!product) {
      throw new Error(`Product not found: ${productId}`);
    }

    // Step 2: Index in Elasticsearch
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

  /**
   * Delete product from Elasticsearch
   */
  async deleteProductIndex(productId) {
    const client = elasticsearch.getClient();
    try {
      await client.delete({
        index: 'products',
        id: productId.toString()
      });
      logger.info('Product deleted from Elasticsearch', { productId });
    } catch (error) {
      // DECISION: Don't fail jika product tidak ada di index
      if (error.statusCode === 404) {
        logger.warn('Product not found in Elasticsearch', { productId });
      } else {
        throw error;
      }
    }
  }
}

module.exports = SearchSyncHandler;
```

### 4.4 Report Worker & Handler

**File**: `src/workers/reportWorker.js`

```javascript
/**
 * Report Generation Worker
 * Listens: queue.report.generate
 */

const BaseConsumer = require('./baseConsumer');
const ReportGenerationHandler = require('../handlers/reportGenerationHandler');

const QUEUE_NAME = process.env.RABBITMQ_QUEUE_REPORT || 'queue.report.generate';

class ReportWorker extends BaseConsumer {
  constructor() {
    super(QUEUE_NAME, new ReportGenerationHandler());
  }
}

if (require.main === module) {
  const worker = new ReportWorker();
  worker.start().catch((err) => {
    console.error('Failed to start report worker:', err);
    process.exit(1);
  });
}

module.exports = ReportWorker;
```

**File**: `src/handlers/reportGenerationHandler.js`

```javascript
/**
 * Report Generation Handler
 * DECISION: Separate handler untuk report-specific logic
 */

const mongodb = require('../../config/mongodb');
const logger = require('../../shared/utils/logger');
const moment = require('moment');

class ReportGenerationHandler {
  /**
   * Handle report generation message
   * DECISION: Switch/case untuk route ke method berdasarkan reportType
   */
  async handle(message) {
    const { messageId, payload } = message;
    const { reportType } = payload;

    try {
      logger.info('Processing report generation', {
        messageId,
        reportType
      });

      let report;

      // DECISION: Switch pada report type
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

      // Step 2: Store report
      const db = mongodb.getDb();
      const result = await db.collection('reports').insertOne({
        messageId,
        reportType,
        generatedAt: new Date(),
        data: report
      });

      logger.info('✓ Report generated', {
        messageId,
        reportType,
        reportId: result.insertedId
      });
    } catch (error) {
      logger.error('✗ Report generation failed:', error);
      throw error;
    }
  }

  async generateDailyReport(payload) {
    const db = mongodb.getDb();
    const today = moment().startOf('day');

    const stats = await db
      .collection('products')
      .aggregate([
        { $match: { createdAt: { $gte: today.toDate() } } },
        {
          $group: {
            _id: null,
            totalProducts: { $sum: 1 },
            avgPrice: { $avg: '$price' }
          }
        }
      ])
      .toArray();

    return {
      date: today.format('YYYY-MM-DD'),
      ...stats[0],
      generatedAt: new Date().toISOString()
    };
  }

  async generateInventoryReport(payload) {
    const db = mongodb.getDb();
    const products = await db.collection('products').find().toArray();

    const lowStock = products.filter((p) => p.stock < 10);
    const outOfStock = products.filter((p) => p.stock === 0);

    return {
      totalProducts: products.length,
      lowStockCount: lowStock.length,
      outOfStockCount: outOfStock.length,
      generatedAt: new Date().toISOString()
    };
  }

  async generateActivityLogReport(payload) {
    const db = mongodb.getDb();
    const logs = await db
      .collection('audit_logs')
      .find({
        timestamp: { $gte: moment().subtract(7, 'days').toDate() }
      })
      .toArray();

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
    // Handle custom report data from payload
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

## 5. Running the System

### 5.1 Startup Sequence

```bash
# Step 1: Initialize RabbitMQ infrastructure (run once)
cd product-api
node scripts/init-rabbitmq.js

# Step 2: Start API server (in Terminal 1)
npm start

# Step 3: Start workers (in Terminal 2, 3, 4 respectively)
cd product-worker

# Terminal 2: Cache Worker
WORKER_TYPE=cache npm run worker

# Terminal 3: Search Worker
WORKER_TYPE=search npm run worker

# Terminal 4: Report Worker
WORKER_TYPE=report npm run worker
```

### 5.2 Package.json Configuration

**File**: `package.json` (product-worker)

```json
{
  "name": "product-worker",
  "version": "1.0.0",
  "scripts": {
    "start": "npm run worker",
    "worker": "node src/index.js",
    "worker:cache": "node src/workers/cacheWorker.js",
    "worker:search": "node src/workers/searchWorker.js",
    "worker:report": "node src/workers/reportWorker.js",
    "init:rabbitmq": "node scripts/init-rabbitmq.js"
  }
}
```

---

## 6. Testing Message Flow

### 6.1 Manual Test: Create Product

```bash
curl -X POST http://localhost:3000/api/products \
  -H "Content-Type: application/json" \
  -d '{
    "name": "iPhone 15",
    "price": 999,
    "category": "Electronics",
    "stock": 100
  }'
```

**Expected Flow**:
```
1. API receives request
   ↓
2. ProductController.createProduct()
   - Save to MongoDB ✓
   - publishTasks() fires (non-blocking)
   ↓
3. PublisherService publishes 2 messages:
   - Task 1: search:sync → product.search routing key
   - Task 2: report:generate → product.report routing key
   ↓
4. Messages routed to queues:
   - queue.search.sync (SearchWorker listening)
   - queue.report.generate (ReportWorker listening)
   ↓
5. Workers process messages:
   - SearchWorker: Index product in Elasticsearch
   - ReportWorker: Generate and store log
   ↓
6. API responds: 200 OK {productId: "..."}
```

### 6.2 Monitor Queue Status

**RabbitMQ Management Console**:
```
http://localhost:15672
username: guest
password: guest
```

**Check Queue Depth**:
```bash
rabbitmqctl list_queues name messages consumers
```

---

## 7. Error Handling & Retry Logic

### 7.1 Message Lifecycle

```
Message Published
    │
    ├─→ Consumer receives message
    │
    ├─→ Message processing
    │       │
    │       ├─ Success → ack → DONE
    │       │
    │       └─ Error → nack (requeue=true)
    │           │
    │           ├─→ Message goes back to queue
    │           ├─→ Worker retries processing
    │           └─→ If still fails, goes to Dead Letter Queue
    │
    └─→ Manual inspection in DLQ for troubleshooting
```

### 7.2 Recovery Strategy

```javascript
// DECISION: Exponential backoff dalam reconnection
// Jika koneksi RabbitMQ hilang:
// 1. Attempt 1 after 5s
// 2. Attempt 2 after 10s
// 3. Attempt 3 after 20s
// 4. Attempt 4 after 40s
// 5. Attempt 5 after 60s
// If still fails after 5 attempts → EXIT

// DECISION: Nack dengan requeue=true untuk processing failures
// Message akan dikembalikan ke queue untuk dicoba lagi
// Jika terus fail → konsultasi Dead Letter Queue
```

---

## 8. Monitoring & Troubleshooting

### 8.1 Health Checks

```bash
# Check RabbitMQ status
rabbitmqctl status

# List all connections
rabbitmqctl list_connections

# List all channels
rabbitmqctl list_channels

# List consumers
rabbitmqctl list_consumers
```

### 8.2 Log Analysis

```bash
# Check API logs
tail -f product-api/logs/app.log

# Check worker logs
tail -f product-worker/logs/cache-worker.log
tail -f product-worker/logs/search-worker.log
tail -f product-worker/logs/report-worker.log

# Search for error
grep "ERROR" product-worker/logs/*.log
grep "messageId_xxx" product-worker/logs/*.log  # Trace specific message
```

---

## 9. Performance Tuning

### 9.1 Prefetch Strategy

```javascript
// DECISION: prefetch(1) ensures fair distribution
// - If worker is slow, won't receive new messages
// - Ideal untuk long-running tasks

// Alternative: prefetch(10) untuk fast tasks
// - Worker receives up to 10 messages at once
// - Faster throughput but less fair
```

### 9.2 Throughput Optimization

```javascript
// Use Promise.all untuk parallel operations:
const results = await Promise.all([
  cacheService.invalidate(keys),
  logService.record(event),
  otherService.process(data)
]);

// Don't use:
await cacheService.invalidate(keys);
await logService.record(event);
await otherService.process(data);
```

---

## Summary Checklist

- [ ] Initialize RabbitMQ infrastructure
- [ ] Implement RabbitMQConnection singleton
- [ ] Implement PublisherService dengan convenience methods
- [ ] Implement Publisher routes dalam Controller
- [ ] Implement BaseConsumer dengan auto-reconnect
- [ ] Implement 3 Worker classes (Cache, Search, Report)
- [ ] Implement 3 Handler classes dengan switch/case routing
- [ ] Test message publishing
- [ ] Test message consumption
- [ ] Monitor queue depth dan performance
- [ ] Setup logging dan error tracking
- [ ] Deploy with proper error handling

---

**Document Version**: 1.0  
**Date**: March 28, 2026  
**Status**: Production Ready

---
