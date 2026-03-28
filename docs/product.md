# High-Performance E-commerce Product API - Advanced Async Processing

**Version**: 2.0  
**Date**: March 28, 2026  
**Focus**: Asynchronous Task Processing & Scalability  
**Architecture**: Two Separate Project Structure

---

## 1. Executive Summary

Proyek ini merupakan pengembangan lanjutan sistem manajemen katalog produk e-commerce yang fokus pada **pemrosesan tugas asinkron** dan **skalabilitas tinggi**. Sistem dirancang dengan arsitektur Publisher-Consumer pattern untuk menangani beban kerja berat tanpa mengorbankan responsivitas API.

### Key Objectives
- ✅ **Async Processing**: Menangani tugas berat secara asinkron (cache invalidation, search sync, report generation)
- ✅ **Scalability**: Mendukung pertumbuhan traffic dan volume data tanpa redesign sistem
- ✅ **Decoupling**: Pemisahan API dan Worker menjadi dua proyek independen
- ✅ **Reliability**: Guaranteed message delivery with retry mechanisms
- ✅ **Performance**: Optimized response time dengan fire-and-forget pattern

---

## 2. Architecture Overview

### 2.1 Two-Tier Project Structure

```
Project Root/
│
├── product-api/                          # Project 1: API Server (Publisher)
│   ├── src/
│   │   ├── api/
│   │   │   ├── routes/
│   │   │   ├── controllers/
│   │   │   ├── services/
│   │   │   └── middleware/
│   │   ├── config/
│   │   │   ├── redis.js
│   │   │   ├── mongodb.js
│   │   │   └── messageQueue.js
│   │   └── shared/
│   ├── package.json
│   ├── docker-compose.yml
│   └── README.md
│
└── product-worker/                       # Project 2: Background Worker (Consumer)
    ├── src/
    │   ├── workers/
    │   │   ├── cacheWorker.js           # Cache Invalidation Consumer
    │   │   ├── searchWorker.js          # Search Engine Sync Consumer
    │   │   └── reportWorker.js          # Report Generation Consumer
    │   ├── handlers/
    │   │   ├── cacheInvalidationHandler.js
    │   │   ├── searchSyncHandler.js
    │   │   └── reportGenerationHandler.js
    │   ├── config/
    │   │   ├── redis.js
    │   │   ├── mongodb.js
    │   │   └── elasticsearch.js (for search indexing)
    │   └── shared/
    ├── package.json
    ├── docker-compose.yml
    └── README.md
```

### 2.2 System Architecture Diagram

```
┌─────────────────────────────────────────────────────────────────┐
│                       PRODUCT API PROJECT                       │
│              (High-Responsiveness, Fire-and-Forget)             │
├─────────────────────────────────────────────────────────────────┤
│                                                                  │
│  ┌─────────────────────────────────────────────────────────┐   │
│  │           Product API Server (Express.js)              │   │
│  │  GET/POST/PUT/DELETE /api/products                     │   │
│  │  - Request validation                                  │   │
│  │  - Database operations                                 │   │
│  │  - Instant response to client                          │   │
│  └──────────────────┬──────────────────────────────────────┘   │
│                     │                                           │
│                     ▼                                           │
│  ┌─────────────────────────────────────────────────────────┐   │
│  │  Message Queue (Redis Pub/Sub or LPUSH)                │   │
│  │                                                         │   │
│  │  ├─ Task Queue: cache:invalidate                       │   │
│  │  ├─ Task Queue: search:sync                            │   │
│  │  └─ Task Queue: report:generate                        │   │
│  └─────────────────────────────────────────────────────────┘   │
│                                                                  │
└─────────────────────────────────────────────────────────────────┘
                             │
                             │ (Asynchronous)
                             ▼
┌─────────────────────────────────────────────────────────────────┐
│                   PRODUCT WORKER PROJECT                        │
│         (Background Processing, Reliability, Durability)        │
├─────────────────────────────────────────────────────────────────┤
│                                                                  │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐          │
│  │   Worker 1   │  │   Worker 2   │  │   Worker 3   │          │
│  │ (Daemon)     │  │ (Daemon)     │  │ (Daemon)     │          │
│  │              │  │              │  │              │          │
│  │ Listen:      │  │ Listen:      │  │ Listen:      │          │
│  │ cache:       │  │ search:      │  │ report:      │          │
│  │ invalidate   │  │ sync         │  │ generate     │          │
│  └──────┬───────┘  └──────┬───────┘  └──────┬───────┘          │
│         │                 │                 │                  │
│         ▼                 ▼                 ▼                  │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐          │
│  │   Handler    │  │   Handler    │  │   Handler    │          │
│  │   (Cache)    │  │  (Search)    │  │  (Report)    │          │
│  └──────┬───────┘  └──────┬───────┘  └──────┬───────┘          │
│         │                 │                 │                  │
│         ▼                 ▼                 ▼                  │
│    Redis      Elasticsearch      MongoDB                       │
│    (Delete)   (Index Update)    (Insert Log)                   │
│                                                                  │
└─────────────────────────────────────────────────────────────────┘
```

---

## 3. Project 1: Product API (Publisher)

### 3.1 Responsibilities

**Product API** adalah layanan HTTP yang:
- Menerima request produk dari client (web, mobile, admin panel)
- Melakukan operasi CRUD ke database
- **Instantly** merespons client dengan hasil operasi
- Memublikasikan events ke message queue untuk async processing
- Tidak menunggu hasil dari background tasks

### 3.2 Core Components

#### 3.2.1 REST Endpoints

```
GET     /api/products              # List semua produk (paginated)
GET     /api/products/:id          # Detail produk spesifik
GET     /api/products/search       # Search dengan filters
POST    /api/products              # Create produk baru (admin)
PUT     /api/products/:id          # Update produk (admin)
DELETE  /api/products/:id          # Delete produk (admin)
PATCH   /api/products/bulk-update  # Batch update produk
```

#### 3.2.2 Request-Response Flow

```
Client Request
    ↓
Express Middleware (auth, validation)
    ↓
Controller (request handling)
    ↓
Service (business logic)
    ↓
Database Operation (MongoDB)
    ↓
ASYNC: Publish to Message Queue (Fire-and-Forget)
    ↓
Instant Response to Client (HTTP 200)
← Background Worker processes task independently →
```

### 3.3 Message Publishing Examples

**Example 1: Create Product**

```json
// Request
POST /api/products
{
  "name": "iPhone 15 Pro",
  "price": 999.99,
  "category": "Electronics",
  "stock": 100
}

// Immediate Response
200 OK
{
  "success": true,
  "productId": "prod_12345",
  "data": {...}
}

// Asynchronously Published to Queue:
// Task 1: search:sync → Index new product in Elasticsearch
// Task 2: report:generate → Log product creation event
```

**Example 2: Update Product**

```json
// Request
PUT /api/products/prod_12345
{
  "price": 899.99,
  "stock": 50
}

// Immediate Response
200 OK
{
  "success": true,
  "data": {...}
}

// Asynchronously Published to Queue:
// Task 1: cache:invalidate → Remove product from cache
// Task 2: search:sync → Update product in Elasticsearch
// Task 3: report:generate → Log product update event
```

### 3.4 Publishing Service Implementation

**File**: `src/api/services/publisherService.js`

```javascript
const redis = require('../config/redis');
const logger = require('../utils/logger');

class PublisherService {
  /**
   * Publish cache invalidation task
   * DECISION: Fire-and-forget pattern untuk performance
   */
  async publishCacheInvalidation(productId, cacheKeys) {
    const task = {
      taskId: this.generateTaskId(),
      type: 'cache:invalidate',
      timestamp: new Date().toISOString(),
      payload: {
        productId,
        keysToDelete: cacheKeys
      },
      retries: 0,
      maxRetries: 3
    };

    try {
      // Push to queue (LPUSH for guaranteed delivery)
      await redis.lpush('queue:cache:invalidate', JSON.stringify(task));
      logger.info('Cache invalidation task published', {
        taskId: task.taskId,
        productId
      });
    } catch (error) {
      logger.error('Failed to publish cache task:', error);
      // Don't throw - API already succeeded
    }
  }

  /**
   * Publish search engine sync task
   */
  async publishSearchSync(productId, action = 'update') {
    const task = {
      taskId: this.generateTaskId(),
      type: 'search:sync',
      timestamp: new Date().toISOString(),
      payload: {
        productId,
        action  // 'create', 'update', 'delete'
      },
      retries: 0,
      maxRetries: 3
    };

    try {
      await redis.lpush('queue:search:sync', JSON.stringify(task));
      logger.info('Search sync task published', {
        taskId: task.taskId,
        productId,
        action
      });
    } catch (error) {
      logger.error('Failed to publish search task:', error);
    }
  }

  /**
   * Publish report generation task
   */
  async publishReportGeneration(reportType, payload) {
    const task = {
      taskId: this.generateTaskId(),
      type: 'report:generate',
      timestamp: new Date().toISOString(),
      payload: {
        reportType,  // 'daily', 'inventory', 'activity_log'
        ...payload
      },
      retries: 0,
      maxRetries: 3
    };

    try {
      await redis.lpush('queue:report:generate', JSON.stringify(task));
      logger.info('Report generation task published', {
        taskId: task.taskId,
        reportType
      });
    } catch (error) {
      logger.error('Failed to publish report task:', error);
    }
  }

  generateTaskId() {
    return `task_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }
}

module.exports = new PublisherService();
```

---

## 4. Project 2: Product Worker (Consumer)

### 4.1 Responsibilities

**Product Worker** adalah daemon process yang:
- Mendengarkan message queue secara kontinyu
- Memproses tugas asinkron sesuai tipenya
- Menangani retry logic untuk failed tasks
- Menyimpan log dan metrics untuk monitoring
- Scalable: Multiple worker instances dapat berjalan parallel

### 4.2 Three Worker Types

#### 4.2.1 Worker 1: Cache Invalidation

**Purpose**: Menghapus produk dari cache saat ada perubahan

**Flow**:
```
Listen queue:cache:invalidate
    ↓
Parse task message
    ↓
Extract productId & keysToDelete
    ↓
Delete from Redis
    → product:prod_12345
    → products:all:*
    → products:search:*
    ↓
Record audit log
    ↓
Mark task complete
```

**Implementation**:

```javascript
// src/workers/cacheWorker.js

const redis = require('../config/redis');
const logger = require('../utils/logger');
const cacheHandler = require('../handlers/cacheInvalidationHandler');

class CacheWorker {
  async start() {
    // DECISION: Dedicated Redis connection for queue processing
    const client = redis.createClient();
    
    logger.info('Cache Worker started, listening to queue:cache:invalidate');

    // DECISION: BLPOP (blocking) untuk efficient queue listening
    while (true) {
      try {
        // Wait for task (blocks until available, max 30s timeout)
        const result = await client.blpop('queue:cache:invalidate', 30);
        
        if (!result) {
          // Timeout - no task available
          continue;
        }

        const [queueName, taskStr] = result;
        const task = JSON.parse(taskStr);

        // Process task
        await cacheHandler.handle(task);
      } catch (error) {
        logger.error('Cache worker error:', error);
        // DECISION: Don't crash, continue listening
      }
    }
  }
}

module.exports = new CacheWorker();
```

**Handler Implementation**:

```javascript
// src/handlers/cacheInvalidationHandler.js

const redis = require('../config/redis');
const db = require('../config/mongodb');
const logger = require('../utils/logger');

class CacheInvalidationHandler {
  async handle(task) {
    const { taskId, payload } = task;
    const { productId, keysToDelete } = payload;

    try {
      logger.info('Processing cache invalidation task', {
        taskId,
        productId,
        keyCount: keysToDelete.length
      });

      // Delete cache keys
      const client = redis.getClient();
      const deleteCount = await this.deleteKeys(client, keysToDelete);

      // Record in audit log
      await db.collection('audit_logs').insertOne({
        taskId,
        action: 'CACHE_INVALIDATE',
        productId,
        keysDeleted: deleteCount,
        timestamp: new Date()
      });

      logger.info('Cache invalidation completed', {
        taskId,
        keysDeleted: deleteCount
      });
    } catch (error) {
      logger.error('Cache invalidation failed:', error);
      
      // DECISION: Retry mechanism
      if (task.retries < task.maxRetries) {
        task.retries++;
        // Push back to queue for retry
        await redis.lpush('queue:cache:invalidate', JSON.stringify(task));
        logger.info('Task queued for retry', { taskId, attempt: task.retries });
      } else {
        // Max retries exceeded - move to dead letter queue
        await redis.lpush('queue:cache:invalidate:dlq', JSON.stringify(task));
        logger.error('Task moved to DLQ after max retries', { taskId });
      }
    }
  }

  async deleteKeys(client, keysToDelete) {
    let deletedCount = 0;

    // DECISION: Use pipeline for atomic batch delete
    const pipeline = client.pipeline();

    for (const key of keysToDelete) {
      if (key.includes('*')) {
        // Pattern-based delete
        const matchingKeys = await client.keys(key);
        for (const matchKey of matchingKeys) {
          pipeline.del(matchKey);
          deletedCount++;
        }
      } else {
        // Exact key delete
        pipeline.del(key);
        deletedCount++;
      }
    }

    await pipeline.exec();
    return deletedCount;
  }
}

module.exports = new CacheInvalidationHandler();
```

---

#### 4.2.2 Worker 2: Search Engine Synchronization

**Purpose**: Mengirim/update data produk ke Elasticsearch untuk search indexing

**Flow**:
```
Listen queue:search:sync
    ↓
Parse task message
    ↓
Extract productId & action (create/update/delete)
    ↓
Fetch product data from MongoDB
    ↓
Send to Elasticsearch
    → Create/update/delete index
    ↓
Record sync log
    ↓
Mark task complete
```

**Implementation**:

```javascript
// src/workers/searchWorker.js

const redis = require('../config/redis');
const logger = require('../utils/logger');
const searchHandler = require('../handlers/searchSyncHandler');

class SearchWorker {
  async start() {
    const client = redis.createClient();
    
    logger.info('Search Worker started, listening to queue:search:sync');

    while (true) {
      try {
        const result = await client.blpop('queue:search:sync', 30);
        
        if (!result) continue;

        const [queueName, taskStr] = result;
        const task = JSON.parse(taskStr);

        // Process task
        await searchHandler.handle(task);
      } catch (error) {
        logger.error('Search worker error:', error);
      }
    }
  }
}

module.exports = new SearchWorker();
```

**Handler Implementation**:

```javascript
// src/handlers/searchSyncHandler.js

const elasticsearch = require('../config/elasticsearch');
const mongodb = require('../config/mongodb');
const logger = require('../utils/logger');

class SearchSyncHandler {
  async handle(task) {
    const { taskId, payload } = task;
    const { productId, action } = payload;

    try {
      logger.info('Processing search sync task', {
        taskId,
        productId,
        action
      });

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

      logger.info('Search sync completed', { taskId, productId });
    } catch (error) {
      logger.error('Search sync failed:', error);

      // Retry logic
      if (task.retries < task.maxRetries) {
        task.retries++;
        await redis.lpush('queue:search:sync', JSON.stringify(task));
      } else {
        await redis.lpush('queue:search:sync:dlq', JSON.stringify(task));
      }
    }
  }

  async indexProduct(productId) {
    // Fetch from MongoDB
    const db = mongodb.getDb();
    const product = await db.collection('products').findOne({ _id: productId });

    if (!product) {
      throw new Error(`Product not found: ${productId}`);
    }

    // Index to Elasticsearch
    const client = elasticsearch.getClient();
    await client.index({
      index: 'products',
      id: productId,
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
        id: productId
      });
      logger.info('Product deleted from Elasticsearch', { productId });
    } catch (error) {
      // Index might not exist - that's okay
      logger.warn('Product not found in Elasticsearch', { productId });
    }
  }
}

module.exports = new SearchSyncHandler();
```

---

#### 4.2.3 Worker 3: Report Generation

**Purpose**: Membuat laporan inventaris atau log aktivitas produk secara asinkron

**Flow**:
```
Listen queue:report:generate
    ↓
Parse task message
    ↓
Extract reportType (daily/inventory/activity_log)
    ↓
Query relevant data from MongoDB
    ↓
Process & aggregate data
    ↓
Generate report (PDF/CSV/JSON)
    ↓
Store in database or file system
    ↓
Mark task complete
```

**Implementation**:

```javascript
// src/workers/reportWorker.js

const redis = require('../config/redis');
const logger = require('../utils/logger');
const reportHandler = require('../handlers/reportGenerationHandler');

class ReportWorker {
  async start() {
    const client = redis.createClient();
    
    logger.info('Report Worker started, listening to queue:report:generate');

    while (true) {
      try {
        const result = await client.blpop('queue:report:generate', 30);
        
        if (!result) continue;

        const [queueName, taskStr] = result;
        const task = JSON.parse(taskStr);

        // Process task
        await reportHandler.handle(task);
      } catch (error) {
        logger.error('Report worker error:', error);
      }
    }
  }
}

module.exports = new ReportWorker();
```

**Handler Implementation**:

```javascript
// src/handlers/reportGenerationHandler.js

const mongodb = require('../config/mongodb');
const logger = require('../utils/logger');
const moment = require('moment');

class ReportGenerationHandler {
  async handle(task) {
    const { taskId, payload } = task;
    const { reportType } = payload;

    try {
      logger.info('Processing report generation task', {
        taskId,
        reportType
      });

      let report;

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
        default:
          throw new Error(`Unknown report type: ${reportType}`);
      }

      // Store report in database
      const db = mongodb.getDb();
      const result = await db.collection('reports').insertOne({
        taskId,
        reportType,
        generatedAt: new Date(),
        data: report
      });

      logger.info('Report generated successfully', {
        taskId,
        reportType,
        reportId: result.insertedId
      });
    } catch (error) {
      logger.error('Report generation failed:', error);

      // Retry logic
      if (task.retries < task.maxRetries) {
        task.retries++;
        await redis.lpush('queue:report:generate', JSON.stringify(task));
      } else {
        await redis.lpush('queue:report:generate:dlq', JSON.stringify(task));
      }
    }
  }

  async generateDailyReport(payload) {
    const db = mongodb.getDb();
    const today = moment().startOf('day');

    // Get today's statistics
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
          totalValue: { $sum: '$price' },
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

    // Inventory status
    const inventory = await db.collection('products').find().toArray();

    const lowStock = inventory.filter(p => p.stock < 10);
    const outOfStock = inventory.filter(p => p.stock === 0);

    return {
      totalProducts: inventory.length,
      totalValue: inventory.reduce((sum, p) => sum + (p.price * p.stock), 0),
      lowStockCount: lowStock.length,
      outOfStockCount: outOfStock.length,
      lowStockItems: lowStock.map(p => ({
        id: p._id,
        name: p.name,
        stock: p.stock
      })),
      generatedAt: new Date().toISOString()
    };
  }

  async generateActivityLogReport(payload) {
    const db = mongodb.getDb();

    // Activity statistics
    const logs = await db.collection('audit_logs').find({
      timestamp: {
        $gte: moment().subtract(7, 'days').toDate()
      }
    }).toArray();

    const actionCounts = {
      created: 0,
      updated: 0,
      deleted: 0,
      cacheInvalidated: 0
    };

    for (const log of logs) {
      if (log.action === 'CREATE') actionCounts.created++;
      if (log.action === 'UPDATE') actionCounts.updated++;
      if (log.action === 'DELETE') actionCounts.deleted++;
      if (log.action === 'CACHE_INVALIDATE') actionCounts.cacheInvalidated++;
    }

    return {
      period: '7 days',
      totalEvents: logs.length,
      actions: actionCounts,
      generatedAt: new Date().toISOString()
    };
  }
}

module.exports = new ReportGenerationHandler();
```

---

## 5. Queue Architecture & Message Format

### 5.1 Redis Queue Design

**Decision**: Use Redis LPUSH/BLPOP pattern untuk reliable queue dengan persistence

```
Queue Names:
├── queue:cache:invalidate         # Primary queue
├── queue:cache:invalidate:dlq     # Dead Letter Queue (failed tasks)
│
├── queue:search:sync              # Primary queue
├── queue:search:sync:dlq          # Dead Letter Queue
│
└── queue:report:generate          # Primary queue
    └── queue:report:generate:dlq # Dead Letter Queue
```

### 5.2 Standard Message Format

```json
{
  "taskId": "task_1703843200000_abc123xyz",
  "type": "cache:invalidate | search:sync | report:generate",
  "timestamp": "2026-03-28T10:30:00.000Z",
  "payload": {
    // Task-specific data
    "productId": "prod_12345",
    // ... other fields
  },
  "retries": 0,
  "maxRetries": 3
}
```

---

## 6. Scalability & Deployment

### 6.1 Horizontal Scaling

```
Multiple API Servers:
├── API Instance 1 → Publish tasks
├── API Instance 2 → Publish tasks
└── API Instance N → Publish tasks
                  ↓
           Redis Queue (shared)
                  ↓
Multiple Worker Instances:
├── Cache Worker 1
├── Cache Worker 2
├── Search Worker 1
├── Search Worker 2
├── Report Worker 1
└── Report Worker N

BENEFIT: Each worker type can scale independently based on load
```

### 6.2 Docker Composition

```yaml
# docker-compose.yml

services:
  # Infrastructure
  redis:
    image: redis:7-alpine
    ports:
      - "6379:6379"

  mongodb:
    image: mongo:6
    ports:
      - "27017:27017"

  elasticsearch:
    image: docker.elastic.co/elasticsearch/elasticsearch:8.0.0
    ports:
      - "9200:9200"

  # Product API (can scale)
  api_1:
    build: ./product-api
    environment:
      NODE_ENV: production
    ports:
      - "3000:3000"

  api_2:
    build: ./product-api
    environment:
      NODE_ENV: production
    ports:
      - "3001:3000"

  # Workers (can scale independently)
  cache-worker:
    build: ./product-worker
    environment:
      WORKER_TYPE: cache
      WORKER_ID: cache-1

  search-worker-1:
    build: ./product-worker
    environment:
      WORKER_TYPE: search
      WORKER_ID: search-1

  search-worker-2:
    build: ./product-worker
    environment:
      WORKER_TYPE: search
      WORKER_ID: search-2

  report-worker:
    build: ./product-worker
    environment:
      WORKER_TYPE: report
      WORKER_ID: report-1
```

---

## 7. Monitoring & Observability

### 7.1 Key Metrics

```
Queue Metrics:
- Queue depth (tasks pending)
- Processing rate (tasks/sec)
- Error rate
- Retry attempts
- DLQ size

Worker Health:
- Uptime
- Memory usage
- Task completion time
- Error logs

API Performance:
- Response time
- Throughput
- Error rate
```

### 7.2 Health Check Endpoints

```javascript
// API Health Check
GET /health
→ {status: 'healthy', uptime: 3600, version: '2.0'}

// Worker Health Check
GET /health
→ {
    status: 'healthy',
    workerType: 'cache',
    tasksProcessed: 1250,
    errors: 3,
    queueDepth: 42
  }
```

---

## 8. Development Roadmap

### Phase 1: Foundation (Week 1-2)
- [ ] Setup two separate projects (API & Worker)
- [ ] Configure Redis, MongoDB, Elasticsearch
- [ ] Implement basic API endpoints
- [ ] Setup message publishing service

### Phase 2: Workers Implementation (Week 3-4)
- [ ] Implement Cache Invalidation Worker
- [ ] Implement Search Sync Worker
- [ ] Implement Report Generation Worker
- [ ] Setup retry & DLQ mechanisms

### Phase 3: Testing & Optimization (Week 5-6)
- [ ] Unit tests for publishers & handlers
- [ ] Integration tests for workers
- [ ] Load testing for scalability
- [ ] Performance optimization

### Phase 4: Deployment & Monitoring (Week 7-8)
- [ ] Docker containerization
- [ ] Docker Compose setup
- [ ] Monitoring & alerting
- [ ] Production deployment

---

## 9. Best Practices & Rules

### Keep in mind when implementing:

1. **Fire-and-Forget**: API don't wait for worker response
2. **Atomic Operations**: Use Redis pipelines for batch operations
3. **Retry Logic**: Implement exponential backoff
4. **Dead Letter Queue**: Store failed tasks for manual review
5. **Logging**: Comprehensive logging for debugging
6. **Monitoring**: Health checks & metrics collection
7. **Graceful Shutdown**: Workers cleanup resources properly
8. **Idempotency**: Tasks should be safe to retry

---

## 10. References & Related Documents

- `docs/architecture.md` - Detailed technical architecture
- `agent/agent-rules.md` - Senior Node.js Developer guidelines
- `workflows/implement-redis.md` - Redis integration patterns

---

**Document Version**: 2.0  
**Last Updated**: March 28, 2026  
**Architecture Pattern**: Publisher-Consumer with Two Separate Projects  
**Status**: Ready for Implementation

---
