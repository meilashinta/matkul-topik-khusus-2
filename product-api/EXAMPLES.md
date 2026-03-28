# API Usage Examples

## 1. Cache Invalidation Task

### Request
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

### Response (202 Accepted)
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

---

## 2. Search Sync Task

### Request - Create
```bash
curl -X POST http://localhost:3000/api/product-tasks \
  -H "Content-Type: application/json" \
  -d '{
    "taskType": "search:sync",
    "payload": {
      "productId": "prod_456",
      "action": "create"
    }
  }'
```

### Request - Update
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

### Request - Delete
```bash
curl -X POST http://localhost:3000/api/product-tasks \
  -H "Content-Type: application/json" \
  -d '{
    "taskType": "search:sync",
    "payload": {
      "productId": "prod_456",
      "action": "delete"
    }
  }'
```

---

## 3. Report Generation Task

### Request - Daily Report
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

### Request - Inventory Report
```bash
curl -X POST http://localhost:3000/api/product-tasks \
  -H "Content-Type: application/json" \
  -d '{
    "taskType": "report:generate",
    "payload": {
      "reportType": "inventory",
      "filters": {}
    }
  }'
```

### Request - Activity Log Report
```bash
curl -X POST http://localhost:3000/api/product-tasks \
  -H "Content-Type: application/json" \
  -d '{
    "taskType": "report:generate",
    "payload": {
      "reportType": "activity_log",
      "filters": {}
    }
  }'
```

### Request - Custom Report
```bash
curl -X POST http://localhost:3000/api/product-tasks \
  -H "Content-Type: application/json" \
  -d '{
    "taskType": "report:generate",
    "payload": {
      "reportType": "custom",
      "filters": {
        "eventType": "PRODUCT_CREATED",
        "productId": "prod_123"
      }
    }
  }'
```

---

## 4. Get Supported Task Types

### Request
```bash
curl http://localhost:3000/api/product-tasks/types
```

### Response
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

---

## 5. Health Check

### Request
```bash
curl http://localhost:3000/health
```

### Response
```json
{
  "success": true,
  "message": "API is healthy",
  "service": "product-api",
  "timestamp": "2026-03-28T10:30:00.000Z",
  "version": "1.0.0"
}
```

### Task Service Health
```bash
curl http://localhost:3000/api/product-tasks/health
```

---

## Error Examples

### 1. Missing Required Field

#### Request
```bash
curl -X POST http://localhost:3000/api/product-tasks \
  -H "Content-Type: application/json" \
  -d '{
    "taskType": "cache:invalidate",
    "payload": {
      "cacheKeys": ["key1"]
    }
  }'
```

#### Response (400 Bad Request)
```json
{
  "success": false,
  "message": "Cache task requires: productId"
}
```

### 2. Invalid Task Type

#### Request
```bash
curl -X POST http://localhost:3000/api/product-tasks \
  -H "Content-Type: application/json" \
  -d '{
    "taskType": "invalid:type",
    "payload": {
      "productId": "prod_123"
    }
  }'
```

#### Response (400 Bad Request)
```json
{
  "success": false,
  "message": "Invalid task type: invalid:type. Valid types: cache:invalidate, search:sync, report:generate"
}
```

### 3. Invalid Action for Search Sync

#### Request
```bash
curl -X POST http://localhost:3000/api/product-tasks \
  -H "Content-Type: application/json" \
  -d '{
    "taskType": "search:sync",
    "payload": {
      "productId": "prod_123",
      "action": "invalid_action"
    }
  }'
```

#### Response (400 Bad Request)
```json
{
  "success": false,
  "message": "Search task action must be one of: create, update, delete"
}
```

### 4. RabbitMQ Connection Error

#### Response (500 Internal Server Error)
```json
{
  "success": false,
  "message": "Failed to publish task: connect ECONNREFUSED"
}
```

---

## Testing with JavaScript

### Node.js Script
```javascript
const http = require('http');

async function createTask(taskType, payload) {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify({ taskType, payload });

    const options = {
      hostname: 'localhost',
      port: 3000,
      path: '/api/product-tasks',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': data.length
      }
    };

    const req = http.request(options, (res) => {
      let responseData = '';

      res.on('data', (chunk) => {
        responseData += chunk;
      });

      res.on('end', () => {
        resolve({
          statusCode: res.statusCode,
          body: JSON.parse(responseData)
        });
      });
    });

    req.on('error', reject);
    req.write(data);
    req.end();
  });
}

// Test cache invalidation
createTask('cache:invalidate', {
  productId: 'prod_123',
  cacheKeys: ['product:prod_123'],
  reason: 'test'
}).then(result => {
  console.log(JSON.stringify(result, null, 2));
});
```

---

## Testing with Postman

1. **Import to Postman**:
   - Create new request
   - Method: POST
   - URL: http://localhost:3000/api/product-tasks
   - Headers: Content-Type: application/json

2. **Body (JSON)**:
```json
{
  "taskType": "cache:invalidate",
  "payload": {
    "productId": "prod_123",
    "cacheKeys": ["product:prod_123"],
    "reason": "test"
  }
}
```

3. **Send and check response**

---

## Testing with Docker

```bash
# Start services
docker-compose up -d

# Initialize RabbitMQ
docker-compose exec api npm run init:rabbitmq

# Test API
curl http://localhost:3000/health

# View logs
docker-compose logs -f api

# Stop services
docker-compose down
```
