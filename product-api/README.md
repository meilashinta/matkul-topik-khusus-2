# Product API - Publisher Service

**Version**: 1.0.0  
**Role**: Message Publisher untuk RabbitMQ  
**Pattern**: Fire-and-Forget Async Processing

---

## 📋 Overview

Product API adalah service HTTP yang menerima product task requests dan mempublikasikannya ke RabbitMQ untuk async processing. Service ini dirancang untuk responsiveness tinggi dengan menggunakan fire-and-forget pattern.

### Key Features
- ✅ **Async Task Publishing**: Publish tasks tanpa menunggu processing
- ✅ **Multiple Task Types**: Cache, Search, Report
- ✅ **Auto Reconnection**: RabbitMQ reconnect dengan exponential backoff
- ✅ **Validation**: Payload validation per task type
- ✅ **Structured Logging**: Winston logger untuk production-ready logging
- ✅ **Health Checks**: Built-in health check endpoints

---

## 🚀 Quick Start

### Installation

```bash
# Clone repository
cd product-api

# Install dependencies
npm install

# Setup environment
cp .env.example .env
# Edit .env with your configuration
```

### Initialize RabbitMQ

```bash
# Run setup script (one-time)
npm run init:rabbitmq
```

### Start Server

```bash
# Development mode (dengan auto-reload)
npm run dev

# Production mode
NODE_ENV=production npm start
```

Server akan berjalan di `http://localhost:3000`

---

## 🔌 API Endpoints

### 1. Create Product Task

```http
POST /api/product-tasks
Content-Type: application/json

{
  "taskType": "cache:invalidate",
  "payload": {
    "productId": "prod_123",
    "cacheKeys": ["product:prod_123", "products:all:*"],
    "reason": "product_update"
  }
}
```

**Response** (202 Accepted):
```json
{
  "success": true,
  "message": "Task published successfully",
  "data": {
    "messageId": "msg_1711587600000_abc123xyz",
    "taskType": "cache:invalidate",
    "createdAt": "2026-03-28T10:30:00.000Z"
  }
}
```

### 2. Get Supported Task Types

```http
GET /api/product-tasks/types
```

**Response** (200 OK):
```json
{
  "success": true,
  "data": {
    "taskTypes": [
      "cache:invalidate",
      "search:sync",
      "report:generate"
    ],
    "description": {
      "cache:invalidate": "Invalidate cached keys",
      "search:sync": "Synchronize with search engine",
      "report:generate": "Generate reports"
    }
  }
}
```

### 3. Health Check

```http
GET /api/product-tasks/health
```

**Response** (200 OK):
```json
{
  "success": true,
  "message": "Task service is healthy",
  "timestamp": "2026-03-28T10:30:00.000Z"
}
```

---

## 📝 Task Types & Payloads

### Cache Invalidation Task

```json
{
  "taskType": "cache:invalidate",
  "payload": {
    "productId": "prod_123",
    "cacheKeys": ["product:prod_123", "products:*"],
    "reason": "product_update"
  }
}
```

**Validation**: productId (required), cacheKeys (non-empty array)

### Search Sync Task

```json
{
  "taskType": "search:sync",
  "payload": {
    "productId": "prod_123",
    "action": "update"
  }
}
```

**Validation**: productId (required), action (create|update|delete)

### Report Generation Task

```json
{
  "taskType": "report:generate",
  "payload": {
    "reportType": "daily",
    "filters": {
      "dateFrom": "2026-03-28",
      "dateTo": "2026-03-29"
    }
  }
}
```

**Validation**: reportType (daily|inventory|activity_log|custom)

---

## 🔧 Configuration

### Environment Variables

```env
# Node Environment
NODE_ENV=development
PORT=3000
LOG_LEVEL=info

# RabbitMQ
RABBITMQ_URL=amqp://guest:guest@localhost:5672
RABBITMQ_EXCHANGE=product_exchange
RABBITMQ_ROUTING_KEY_CACHE=product.cache
RABBITMQ_ROUTING_KEY_SEARCH=product.search
RABBITMQ_ROUTING_KEY_REPORT=product.report
```

---

## 📂 Project Structure

```
product-api/
├── src/
│   ├── config/
│   │   ├── logger.js              # Winston logger setup
│   │   └── rabbitmq.js            # RabbitMQ connection manager
│   ├── services/
│   │   ├── publisherService.js    # Publishing logic
│   │   └── productTaskService.js  # Task validation & creation
│   ├── controllers/
│   │   └── productTaskController.js  # Request handlers
│   ├── routes/
│   │   └── productTask.js         # API routes
│   ├── middleware/
│   │   ├── errorHandler.js        # Global error handling
│   │   └── logger.js              # Request logging
│   ├── app.js                     # Express app setup
│   └── index.js                   # Server entry point
├── scripts/
│   └── init-rabbitmq.js           # RabbitMQ initialization
├── logs/                          # Application logs
├── package.json
├── .env                           # Environment configuration
└── README.md
```

---

## 🧪 Testing

### Manual Test - Cache Invalidation

```bash
curl -X POST http://localhost:3000/api/product-tasks \
  -H "Content-Type: application/json" \
  -d '{
    "taskType": "cache:invalidate",
    "payload": {
      "productId": "prod_123",
      "cacheKeys": ["product:prod_123", "products:all:*"],
      "reason": "product_update"
    }
  }'
```

### Manual Test - Search Sync

```bash
curl -X POST http://localhost:3000/api/product-tasks \
  -H "Content-Type: application/json" \
  -d '{
    "taskType": "search:sync",
    "payload": {
      "productId": "prod_456",
      "action": "update"
    }
  }'
```

### Manual Test - Report Generation

```bash
curl -X POST http://localhost:3000/api/product-tasks \
  -H "Content-Type: application/json" \
  -d '{
    "taskType": "report:generate",
    "payload": {
      "reportType": "daily",
      "filters": {}
    }
  }'
```

---

## 📊 Architecture

### Request Flow

```
POST /api/product-tasks
  ↓
ProductTaskController.createTask()
  ↓
ProductTaskService.createTask()
  ├─ Validate taskType
  ├─ Validate payload per type
  └─ PublisherService.publish()
      └─ RabbitMQConnection.publish()
          └─ RabbitMQ Exchange
              └─ Queue (based on routing key)
  ↓
202 Accepted Response
(Task continues processing in background)
```

### Message Flow

```
Message Published
  ↓
RabbitMQ Exchange (product_exchange)
  ├─ Routing Key: product.cache → queue.cache.invalidate
  ├─ Routing Key: product.search → queue.search.sync
  └─ Routing Key: product.report → queue.report.generate
  ↓
Workers Consume Messages
(in product-worker service)
```

---

## 🔍 Monitoring

### Health Endpoint

```bash
curl http://localhost:3000/health
```

### Check Logs

```bash
# All logs
tail -f logs/combined.log

# Error logs only
tail -f logs/error.log
```

### RabbitMQ Metrics

```bash
# Check queue status
rabbitmqctl list_queues name messages consumers

# Check connections
rabbitmqctl list_connections

# Check exchange
rabbitmqctl list_exchanges
```

---

## 🚨 Error Handling

### Validation Errors (400)

```json
{
  "success": false,
  "message": "Validation failed",
  "errors": [
    {
      "param": "taskType",
      "msg": "taskType is required"
    }
  ]
}
```

### Unknown Task Type (400)

```json
{
  "success": false,
  "message": "Invalid task type: unknown_type"
}
```

### Server Errors (500)

```json
{
  "success": false,
  "message": "Internal Server Error"
}
```

---

## 🔐 Security Features

- ✅ **Helmet.js**: Security headers
- ✅ **CORS**: Configurable origin restriction
- ✅ **Input Validation**: express-validator
- ✅ **Error Handling**: No sensitive data exposure
- ✅ **Logging**: Audit trail untuk semua requests

---

## 📈 Performance Tuning

### Connection Pooling

RabbitMQ menggunakan single connection dengan automatic reconnect:

```javascript
// Exponential backoff: 5s → 10s → 20s → 40s → 60s
```

### Message Persistence

Semua messages dipersist ke disk:
```javascript
persistent: true  // Survives broker restart
```

### Request Body Limit

Default: 10MB (configurable via `REQUEST_BODY_LIMIT`)

---

## 🛠️ Development

### Code Standards

- **Style**: 2-space indentation, camelCase
- **Comments**: DECISION: comments untuk technical decisions
- **Data Format**: JSON untuk logs dan messages
- **Error Handling**: Try-catch dengan proper logging

### Adding New Task Type

1. Add to `TASK_TYPES` enum in `productTaskService.js`
2. Add validation method: `validateXxxPayload()`
3. Add routing key to `.env`
4. Update controller if needed

---

## 🐛 Troubleshooting

### RabbitMQ Connection Failed

```bash
# Check RabbitMQ is running
docker ps | grep rabbitmq

# Check connection URL
echo $RABBITMQ_URL

# Test connection
telnet localhost 5672
```

### Queue Messages Stuck

```bash
# Check queue depth
rabbitmqctl list_queues name messages consumers

# Purge queue
rabbitmqctl purge_queue queue.cache.invalidate
```

### High Memory Usage

Check if messages are being processed by workers:
```bash
# Monitor worker logs
tail -f ../product-worker/logs/*.log
```

---

## 📚 References

- [RabbitMQ Documentation](https://www.rabbitmq.com/documentation.html)
- [Express.js Guide](https://expressjs.com/)
- [amqplib Documentation](https://amqp-node.github.io/amqplib/)
- [Winston Logger](https://github.com/winstonjs/winston)

---

**Last Updated**: March 28, 2026  
**Status**: Production Ready
