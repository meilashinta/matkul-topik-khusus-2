# Agent Rules: Senior Node.js Developer

**Role**: Senior Node.js Developer  
**Architecture**: RabbitMQ Publisher-Consumer Pattern  
**Date**: March 28, 2026  
**Applies To**: product-api & product-worker projects

---

## 1. Core Principles

### 1.1 Code Organization
- **One Responsibility Per File**: Setiap file memiliki satu alasan untuk berubah
- **Controller-Service-Repository Pattern**: Wajib untuk semua modul Publisher
- **Modular Handlers**: Setiap task type memiliki handler/service terpisah
- **DRY (Don't Repeat Yourself)**: Ekstrak logika umum ke utility functions
- **KISS (Keep It Simple, Stupid)**: Jangan over-engineer, tapi future-proof

### 1.2 Code Style
- **Spacing**: 2 spaces for indentation
- **Semicolons**: Always use (explicit is better than implicit)
- **Naming**: camelCase for variables/functions, PascalCase for classes
- **Comments**: JSDoc untuk public methods, inline comments untuk decisions

---

## 2. Publisher Module Rules (product-api)

### 2.1 Controller Requirements

**Rule**: Controller hanya bertanggung jawab untuk:
1. Parse HTTP request
2. Call service
3. Return HTTP response
4. Error handling (basic)

**Pattern**:
```javascript
class ProductController {
  /**
   * Create product
   * DECISION: Fire-and-forget pattern for async tasks
   *           Ensures API response fast without waiting for queue processing
   */
  async createProduct(req, res, next) {
    try {
      // 1. Validate input
      const { name, price, category, stock } = req.body;

      // 2. Call service
      const product = await productService.create({
        name,
        price,
        category,
        stock
      });

      // 3. Publish tasks without awaiting (fire-and-forget)
      // DECISION: Use .catch() instead of await to prevent blocking response
      this.publishTasks(product).catch(err => {
        logger.error('Background tasks failed:', err);
        // Not critical to response
      });

      // 4. Return response
      res.status(201).json({
        success: true,
        data: product
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Helper: Publish background tasks
   * DECISION: Separate method for code organization
   */
  async publishTasks(product) {
    await publisherService.publishSync(product._id, 'create');
    await publisherService.publishReport('custom', {
      eventType: 'PRODUCT_CREATED',
      productId: product._id
    });
  }
}
```

**Strict Rules**:
- ❌ NO database queries directly in controller
- ❌ NO business logic in controller
- ❌ NO error transformations in controller
- ✅ MUST call service layer
- ✅ MUST use try-catch→next() pattern
- ✅ MUST be thin and readable

### 2.2 Service Layer Requirements

**Rule**: Service memiliki semua business logic

**Pattern**:
```javascript
class ProductService {
  /**
   * Create product with validation
   * DECISION: Centralize validation and business rules in service
   */
  async create(data) {
    // Validation
    this.validateProductData(data);

    // Business logic
    const product = {
      ...data,
      createdAt: new Date(),
      updatedAt: new Date()
    };

    // Delegate to repository
    const result = await this.repository.create(product);

    return result;
  }

  /**
   * Validation method
   * DECISION: Separate validation dari main logic untuk testability
   */
  validateProductData(data) {
    if (!data.name || data.name.trim() === '') {
      throw new Error('Product name is required');
    }
    if (data.price <= 0) {
      throw new Error('Price must be positive');
    }
    if (data.stock < 0) {
      throw new Error('Stock cannot be negative');
    }
  }
}
```

**Strict Rules**:
- ❌ NO HTTP-specific code (req, res)
- ❌ NO direct message publishing
- ✅ MUST contain all validation
- ✅ MUST contain all business logic
- ✅ MUST use repository layer
- ✅ MUST be testable

### 2.3 Publisher Service Requirements

**Rule**: PublisherService adalah single source of truth untuk publishing

**Pattern**:
```javascript
class PublisherService {
  /**
   * Main publish method
   * DECISION: Single entry point untuk consistent message format
   *           dan enables monitoring/logging di satu tempat
   */
  async publish(taskType, payload) {
    if (!taskType || !payload) {
      throw new Error('taskType and payload are required');
    }

    // Get routing key from task type
    const routingKey = this.getRoutingKey(taskType);
    if (!routingKey) {
      throw new Error(`Unknown task type: ${taskType}`);
    }

    // Build message with standard format
    // DECISION: Add metadata (messageId, timestamp, retries) untuk tracking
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

    logger.info('Task published', { messageId: message.messageId, taskType });

    return message.messageId;
  }

  /**
   * Convenience method for invalidation
   * DECISION: Semantic methods untuk common operations
   */
  async publishInvalidation(productId, cacheKeys) {
    return this.publish('cache:invalidate', {
      productId,
      cacheKeys,
      triggeredAt: new Date().toISOString()
    });
  }

  /**
   * Map task type to routing key
   * DECISION: Centralize mapping untuk avoid hardcoding di banyak tempat
   */
  getRoutingKey(taskType) {
    const mapping = {
      'cache:invalidate': 'product.invalidate',
      'search:sync': 'product.sync',
      'report:generate': 'product.report'
    };
    return mapping[taskType];
  }

  /**
   * Generate unique message ID
   * DECISION: Timestamp + random untuk uniqueness dan traceability
   */
  generateMessageId() {
    return `msg_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
  }
}
```

**Strict Rules**:
- ✅ MUST have single `publish()` method
- ✅ MUST build standard message format
- ✅ MUST include metadata (messageId, timestamp, retries)
- ✅ MUST have convenience methods per task type
- ✅ MUST centralize routing key mapping
- ❌ NO retry logic di sini (that's consumer's job)

---

## 3. Consumer Module Rules (product-worker)

### 3.1 Base Consumer Class

**Rule**: Semua consumer inherit dari BaseConsumer

**Pattern**:
```javascript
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
   * DECISION: Async initialization dengan error handling
   */
  async start() {
    try {
      await this.connect();
      this.setupGracefulShutdown();
      logger.info(`${this.constructor.name} started`);
    } catch (error) {
      logger.error('Failed to start:', error);
      throw error;
    }
  }

  /**
   * Connect dengan automatic reconnect
   * DECISION: Connection management di base class untuk DRY
   */
  async connect() {
    try {
      const RABBITMQ_URL = process.env.RABBITMQ_URL || 'amqp://localhost';

      // DECISION: Each consumer has dedicated connection
      //           (isolation dari consumer lain)
      this.connection = await amqp.connect(RABBITMQ_URL);

      // DECISION: Use 'error' event handler untuk detect connection loss
      this.connection.on('error', (err) => {
        logger.error('Connection error:', err);
        this.handleConnectionError(err);
      });

      this.channel = await this.connection.createChannel();

      // DECISION: Prefetch 1 untuk fair work distribution
      //           Jika worker slow, tidak akan dapat message baru
      await this.channel.prefetch(1);

      // Assert queue exists
      await this.channel.assertQueue(this.queueName, {
        durable: true,
        autoDelete: false
      });

      this.isRunning = true;
      this.reconnectAttempts = 0;

      // Start consuming messages
      await this.channel.consume(
        this.queueName,
        (msg) => this.onMessage(msg),
        { noAck: false }  // Manual ack required
      );
    } catch (error) {
      logger.error('Connection failed:', error);
      throw error;
    }
  }

  /**
   * Handle connection error dengan exponential backoff
   * DECISION: Auto-reconnect dengan delay untuk avoid connection storms
   */
  async handleConnectionError(error) {
    if (!this.isRunning) return;

    this.reconnectAttempts++;

    if (this.reconnectAttempts > this.maxReconnectAttempts) {
      logger.error('Max reconnect attempts exceeded. Shutting down...');
      process.exit(1);
    }

    // DECISION: Exponential backoff formula:
    //           base_delay * 2^attempt (capped at max)
    const delay = Math.min(
      this.reconnectDelay * Math.pow(2, this.reconnectAttempts - 1),
      60000  // Max 60 seconds
    );

    logger.warn(`Reconnecting in ${delay}ms (attempt ${this.reconnectAttempts})`);

    setTimeout(async () => {
      try {
        await this.connect();
      } catch (err) {
        this.handleConnectionError(err);
      }
    }, delay);
  }

  /**
   * Message handler dengan error handling
   * DECISION: Wrapper untuk consistent message processing
   */
  async onMessage(msg) {
    try {
      if (!msg) return;

      // Parse message
      const content = msg.content.toString();
      const message = JSON.parse(content);

      // Validate
      const validationError = this.validateMessage(message);
      if (validationError) {
        logger.warn('Invalid message:', validationError);
        // DECISION: Nack without requeue untuk malformed messages
        //           Prevents infinite loop dari corrupt data
        this.channel.nack(msg, false, false);
        return;
      }

      // Process dengan handler
      await this.handler.handle(message);

      // DECISION: Acknowledge hanya setelah processing berhasil
      this.channel.ack(msg);
    } catch (error) {
      logger.error('Message processing failed:', error);

      // DECISION: Nack dengan requeue untuk retry pada error
      //           Message kembali ke queue untuk dicoba lagi
      if (msg) {
        this.channel.nack(msg, false, true);
      }
    }
  }

  /**
   * Message validation
   */
  validateMessage(message) {
    if (!message.messageId) return 'Missing messageId';
    if (!message.taskType) return 'Missing taskType';
    if (!message.payload) return 'Missing payload';
    return null;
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
   *           untuk ensure all pending messages acknowledged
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
      logger.info('Shutdown complete');
      process.exit(0);
    } catch (error) {
      logger.error('Shutdown error:', error);
      process.exit(1);
    }
  }
}
```

**Strict Rules**:
- ✅ MUST handle connection errors with auto-reconnect
- ✅ MUST use exponential backoff for reconnection
- ✅ MUST set prefetch(1) untuk fair distribution
- ✅ MUST validate message format
- ✅ MUST ack only after successful processing
- ✅ MUST have graceful shutdown handlers
- ❌ NO blocking operations on main thread

### 3.2 Handler Requirements

**Rule**: Setiap task type WAJIB memiliki handler terpisah

**Pattern**:
```javascript
// File: src/handlers/cacheInvalidationHandler.js

/**
 * Cache Invalidation Handler
 * DECISION: Separate file untuk single responsibility
 *           Makes testing easier, changes isolated
 */
class CacheInvalidationHandler {
  /**
   * Main handler method
   * DECISION: Async/await untuk cleaner error handling
   *           dibanding promises dengan .then()
   */
  async handle(message) {
    const { messageId, payload } = message;
    const { productId, cacheKeys } = payload;

    try {
      logger.info('Processing cache invalidation', { messageId, productId });

      // Validate
      if (!productId || !Array.isArray(cacheKeys)) {
        throw new Error('Invalid cache invalidation payload');
      }

      // Delete cache keys
      // DECISION: Use Redis pipelining untuk atomic batch operations
      //           Lebih efficient than individual DEL commands
      const client = redis.getClient();
      const pipeline = client.pipeline();

      for (const key of cacheKeys) {
        if (key.includes('*')) {
          // Pattern-based delete
          const matching = await client.keys(key);
          matching.forEach(k => pipeline.del(k));
        } else {
          pipeline.del(key);
        }
      }

      const results = await pipeline.exec();
      const deletedCount = results.filter(r => r === 1).length;

      // Record audit log
      // DECISION: Async logging (with catch) to not block main task
      await this.recordAuditLog({
        messageId,
        productId,
        action: 'CACHE_INVALIDATE',
        keysDeleted: deletedCount,
        timestamp: new Date()
      }).catch(err => {
        logger.warn('Audit log failed:', err);
        // Not critical - continue anyway
      });

      logger.info('Cache invalidation completed', {
        messageId,
        deletedCount
      });
    } catch (error) {
      logger.error('Cache invalidation failed:', error);
      // DECISION: Throw error untuk trigger requeue di BaseConsumer
      throw error;
    }
  }

  /**
   * Record audit log
   * DECISION: Separate method untuk reusability dan testability
   */
  async recordAuditLog(entry) {
    const db = mongodb.getDb();
    await db.collection('audit_logs').insertOne(entry);
  }
}
```

**Strict Rules per Handler**:

**Cache Invalidation Handler**:
- ✅ MUST use Redis pipelining for batch operations
- ✅ MUST record audit logs
- ✅ MUST validate productId and cacheKeys
- ❌ NO direct MongoDB writes (cache only)

**Search Sync Handler**:
- ✅ MUST support create/update/delete actions
- ✅ MUST fetch product từ MongoDB before indexing
- ✅ MUST handle index not found gracefully
- ❌ NO cache operations

**Report Generation Handler**:
- ✅ MUST support multiple report types
- ✅ MUST persist report to MongoDB
- ✅ MUST include generated timestamp
- ❌ NO direct index/cache operations

### 3.3 File Organization

```
product-worker/
└── src/
    ├── workers/
    │   ├── baseConsumer.js              # Must inherit
    │   ├── cacheWorker.js               # Separate file
    │   ├── searchWorker.js              # Separate file
    │   └── reportWorker.js              # Separate file
    │
    ├── handlers/
    │   ├── cacheInvalidationHandler.js   # One file per type
    │   ├── searchSyncHandler.js          # One file per type
    │   └── reportGenerationHandler.js    # One file per type
    │
    ├── config/
    │   ├── rabbitmq.js                  # Connection singleton
    │   ├── mongodb.js
    │   ├── redis.js
    │   └── elasticsearch.js
    │
    └── shared/
        └── utils/
            └── logger.js
```

**Rule**: Jangan pernah campurkan handler logic:
- ❌ Cache logic in search handler
- ❌ Report logic in cache handler
- ✅ Separate files, separate concerns

---

## 4. RabbitMQ Connection Management

### 4.1 Connection Pooling Strategy

**Rule**: Gunakan connection singleton dengan automatic recovery

**Pattern**:
```javascript
// src/config/rabbitmq.js

/**
 * RabbitMQ Connection Manager
 * DECISION: Singleton pattern untuk single connection instance
 *           Reduces resource usage dan improves reliability
 */
class RabbitMQConfig {
  constructor() {
    this.connection = null;
    this.channel = null;
    this.isConnected = false;
  }

  /**
   * Get or create channel
   * DECISION: Lazy initialization dengan caching
   *           Channel created on first use, reused after
   */
  async getChannel() {
    if (!this.channel) {
      await this.connect();
    }
    return this.channel;
  }

  /**
   * Publish message
   * DECISION: Wrapper method untuk consistent error handling
   *           dan enables future enhancements (metrics, tracing)
   */
  async publish(exchange, routingKey, message, options = {}) {
    try {
      const channel = await this.getChannel();

      // DECISION: Convert to Buffer + JSON stringify
      //           Ensures data integrity in transit
      const messageBuffer = Buffer.from(JSON.stringify(message));

      // DECISION: persistent=true ensures message survives RabbitMQ restart
      //           Important untuk critical tasks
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

      if (!result) {
        logger.warn('Publisher-confirm returned false', {
          exchange,
          routingKey
        });
      }

      return result;
    } catch (error) {
      logger.error('Publish failed:', error);
      throw error;
    }
  }

  /**
   * Cleanup resources
   * DECISION: Called on shutdown untuk release memory dan connections
   */
  async disconnect() {
    try {
      if (this.channel) await this.channel.close();
      if (this.connection) await this.connection.close();
      this.isConnected = false;
      logger.info('RabbitMQ disconnected');
    } catch (error) {
      logger.error('Disconnect error:', error);
    }
  }
}

module.exports = new RabbitMQConfig();
```

**Strict Rules**:
- ✅ MUST be singleton (one instance per process)
- ✅ MUST have disconnect() method untuk cleanup
- ✅ MUST use persistent=true untuk messages
- ✅ MUST handle connection errors gracefully
- ❌ NO connection pooling (single connection per consumer)
- ❌ NO memory leaks (always cleanup on exit)

### 4.2 Memory Leak Prevention

**Checklist**:
- [ ] Call `channel.close()` before `connection.close()`
- [ ] Implement graceful shutdown on SIGTERM/SIGINT
- [ ] Use `try-finally` blocks untuk cleanup
- [ ] Monitor connection count dengan `rabbitmqctl list_connections`
- [ ] Test shutdown scenario dengan `npm run test:shutdown`

### 4.3 Reconnection Strategy

**Rule**: Exponential backoff dengan max 5 attempts

```javascript
// DECISION: Exponential backoff pattern
// Attempt 1: 5 seconds
// Attempt 2: 10 seconds
// Attempt 3: 20 seconds
// Attempt 4: 40 seconds
// Attempt 5: 60 seconds (capped)

const delay = Math.min(
  BASE_DELAY * Math.pow(2, attemptNumber - 1),
  MAX_DELAY
);
```

---

## 5. Code Comments & Documentation

### 5.1 When to Comment

**MUST comment**:
- ✅ Non-obvious business logic
- ✅ Performance decisions
- ✅ Security considerations
- ✅ "Why" not "what" (what is obvious from code)
- ✅ Trade-offs and alternatives considered

**Example**:
```javascript
// DECISION: Use Promise.all instead of Promise.allSettled
// REASONING: If any task fails, entire operation should fail
//            We prefer fast-fail over partial success
const results = await Promise.all([
  cache.invalidate(keys),
  log.record(event)
]);
```

**DON'T comment**:
- ❌ Obvious code: `// Increment counter` for `counter++`
- ❌ Redundant: Comments repeating code
- ❌ Outdated: Comments not synced with code

### 5.2 JSDoc Standards

**Rule**: Semua public methods HARUS punya JSDoc

```javascript
/**
 * Create new product
 *
 * @param {Object} data - Product data
 * @param {string} data.name - Product name
 * @param {number} data.price - Product price
 * @param {number} data.stock - Stock quantity
 * @returns {Promise<Object>} Created product
 * @throws {Error} If validation fails
 *
 * DECISION: Async operation untuk database persistence
 *           Returns promise for composability
 */
async createProduct(data) {
  // Implementation
}
```

---

## 6. Async/Await vs Promises

### 6.1 When to Use

**Async/Await** (PREFERRED):
```javascript
// DECISION: Use async/await untuk cleaner error handling
//           try-catch lebih natural than .catch() chains

async function processMessage(message) {
  try {
    const data = await database.fetch(message.id);
    const result = await service.process(data);
    return result;
  } catch (error) {
    logger.error('Processing failed:', error);
    throw error;
  }
}
```

**Promises** (Only when necessary):
```javascript
// DECISION: Promise.all untuk parallel operations
//           More efficient than sequential awaits

const [cache, search, logs] = await Promise.all([
  cacheService.delete(key),
  searchService.update(id),
  logService.record(event)
]);
```

**Fire-and-Forget** (Explicitly):
```javascript
// DECISION: Use .catch() untuk async operations
//           that don't need to block response
// Without await - returns immediately
publisherService.publishTasks(data).catch(err => {
  logger.error('Background tasks failed:', err);
  // Not critical to main operation
});
```

### 6.2 Error Handling

**Rule**: Setiap async operation HARUS ditangani

```javascript
// ✅ CORRECT: Explicit error handling
async handler() {
  try {
    await risky_operation();
  } catch (error) {
    logger.error('Operation failed:', error);
    throw error;  // Or handle appropriately
  }
}

// ❌ WRONG: Unhandled promise rejection
async handler() {
  await risky_operation();  // What if it fails?
}

// ❌ WRONG: Missing await
async handler() {
  risky_operation();  // Silent failure
}
```

---

## 7. Testing Requirements

### 7.1 Unit Tests

**Rule**: Setiap handler HARUS testable

**Test Pattern**:
```javascript
describe('CacheInvalidationHandler', () => {
  let handler;
  let redisMock;

  beforeEach(() => {
    redisMock = createMockRedis();
    handler = new CacheInvalidationHandler(redisMock);
  });

  // DECISION: Test both happy path and error cases
  it('should invalidate cache keys', async () => {
    const message = {
      messageId: 'msg_123',
      payload: { productId: 'prod_1', cacheKeys: ['key1', 'key2'] }
    };

    await handler.handle(message);

    expect(redisMock.del).toHaveBeenCalledWith('key1');
    expect(redisMock.del).toHaveBeenCalledWith('key2');
  });

  it('should throw on invalid payload', async () => {
    const message = {
      messageId: 'msg_123',
      payload: { cacheKeys: null }  // Missing productId
    };

    await expect(handler.handle(message)).rejects.toThrow();
  });
});
```

**Rules**:
- ✅ MUST test error cases
- ✅ MUST mock external dependencies
- ✅ MUST test validation logic
- ✅ Target 80%+ code coverage

### 7.2 Integration Tests

**Rule**: Test publisher-consumer flow

```javascript
describe('Publisher-Consumer Flow', () => {
  it('should process message end-to-end', async () => {
    // 1. Publish message
    const messageId = await publisherService.publishInvalidation(
      'prod_1',
      ['cache:prod_1']
    );

    // 2. Let consumer process
    await sleep(1000);

    // 3. Verify result
    const logs = await mongodb.collection('audit_logs').find({
      messageId
    }).toArray();

    expect(logs).toHaveLength(1);
    expect(logs[0].action).toBe('CACHE_INVALIDATE');
  });
});
```

---

## 8. Performance Guidelines

### 8.1 Message Processing

- ✅ Target: Process message dalam < 1 second
- ✅ Use pipelining untuk batch operations
- ✅ Set prefetch(1) untuk fair distribution
- ❌ DON'T: Block event loop dengan sync operations

### 8.2 Connection Management

- ✅ Single connection per consumer
- ✅ Close connections on graceful shutdown
- ❌ DON'T: Create new connections per message
- ❌ DON'T: Leave zombie connections

### 8.3 Logging

- ✅ Use structured logging (JSON format)
- ✅ Include: messageId, operation, timestamp
- ✅ Log errors dengan stack trace
- ❌ DON'T: Log sensitive data (passwords, tokens)

---

## 9. Security Rules

### 9.1 Credentials Management

```javascript
// ❌ WRONG: Hardcoded credentials
const url = 'amqp://guest:guest@localhost';

// ✅ CORRECT: Environment variables
const url = process.env.RABBITMQ_URL;
```

### 9.2 Message Validation

```javascript
// ✅ ALWAYS validate incoming messages
function validateMessage(message) {
  if (!message.messageId) throw new Error('Missing messageId');
  if (!message.payload) throw new Error('Missing payload');
  // Additional validation...
}
```

### 9.3 Error Messages

```javascript
// ❌ WRONG: Expose internal details
throw new Error(`Query failed: ${dbError.message}`);

// ✅ CORRECT: Generic error message
throw new Error('Database operation failed');
logger.error('Database error:', dbError);  // Log details separately
```

---

## 10. Checklist untuk Setiap PR

- [ ] Semua methods punya JSDoc
- [ ] Error handling di semua async operations
- [ ] No console.log (use logger instead)
- [ ] RabbitMQ connections cleaned up (no memory leaks)
- [ ] Unit tests passing (>80% coverage)
- [ ] Integration tests passing
- [ ] Comments untuk technical decisions
- [ ] No hardcoded credentials
- [ ] Code follows camelCase/PascalCase conventions
- [ ] Try-catch blocks have proper error handling
- [ ] Handlers are separated by responsibility
- [ ] Controller → Service → Repository pattern (for API)
- [ ] Fire-and-forget tasks use .catch()
- [ ] Graceful shutdown handlers in place

---

## 11. Example: Complete Flow

### 11.1 Creating Product (Publisher)

```javascript
// File: src/api/controllers/productController.js

class ProductController {
  /**
   * Create product endpoint
   * DECISION: Thin controller, delegate to service
   */
  async createProduct(req, res, next) {
    try {
      // Call service
      const product = await productService.create(req.body);

      // Publish tasks (non-blocking)
      // DECISION: Use .catch() to prevent blocking response
      this.publishTasks(product).catch(err => {
        logger.error('Background tasks failed:', err);
      });

      res.status(201).json({ success: true, data: product });
    } catch (error) {
      next(error);
    }
  }

  async publishTasks(product) {
    // Fire-and-forget pattern
    await publisherService.publishSync(product._id, 'create');
    await publisherService.publishReport('custom', {
      eventType: 'PRODUCT_CREATED'
    });
  }
}
```

### 11.2 Processing Message (Consumer)

```javascript
// File: src/workers/searchWorker.js

class SearchWorker extends BaseConsumer {
  constructor() {
    // DECISION: Pass handler instance to base class
    super('queue.search.sync', new SearchSyncHandler());
  }
}

// When message arrives:
// 1. BaseConsumer.onMessage() called
// 2. Message validated
// 3. handler.handle() called
// 4. If success → message ack
// 5. If error → message nack with requeue
```

---

**Version**: 1.0  
**Last Updated**: March 28, 2026  
**Status**: Active Guidelines

---
