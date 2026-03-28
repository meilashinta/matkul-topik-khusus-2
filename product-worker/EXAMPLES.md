# Product Worker - Examples & Testing Guide

**Version**: 1.0.0  
**Date**: March 29, 2026  

---

## 🎯 Overview

Guide lengkap untuk testing Product Worker dengan berbagai skenario. Semua contoh menggunakan Product API sebagai publisher.

---

## 📚 Prerequisites

1. **Start Services**:
   ```bash
   docker-compose up -d
   ```

2. **Verify Services Running**:
   ```bash
   docker-compose ps
   ```

3. **Start Worker** (bingung terminal kedua):
   ```bash
   cd product-worker
   npm install
   npm run dev
   ```

4. **In another terminal, verify API ready**:
   ```bash
   curl http://localhost:3000/health
   ```

---

## 🧪 Test Scenarios

### Scenario 1: Cache Invalidation Task

**Objective**: Test cache invalidation handler

#### Example 1.1: Single Cache Key

```bash
curl -X POST http://localhost:3000/api/product-tasks \
  -H "Content-Type: application/json" \
  -d '{
    "taskType": "cache:invalidate",
    "payload": {
      "productId": "prod_001",
      "cacheKeys": ["product:prod_001"],
      "reason": "product_update"
    }
  }'
```

**Expected Response** (202 Accepted):
```json
{
  "success": true,
  "message": "Task accepted for processing",
  "data": {
    "messageId": "msg_1711587600000_abc123",
    "taskType": "cache:invalidate",
    "createdAt": "2026-03-29T10:30:00.000Z"
  }
}
```

**Expected Worker Log**:
```
[2026-03-29 10:30:45] info: 🗑️  [CACHE INVALIDATION] Processing cache invalidation task
  messageId: msg_1711587600000_abc123
  productId: prod_001
  cacheKeysCount: 1
  reason: product_update

[2026-03-29 10:30:45] info: ✅ [CACHE INVALIDATION] Successfully completed
  invalidatedKeysCount: 1
  durationMs: 12
```

---

#### Example 1.2: Multiple Cache Keys

```bash
curl -X POST http://localhost:3000/api/product-tasks \
  -H "Content-Type: application/json" \
  -d '{
    "taskType": "cache:invalidate",
    "payload": {
      "productId": "prod_002",
      "cacheKeys": [
        "product:prod_002",
        "inventory:prod_002",
        "related:prod_002"
      ],
      "reason": "inventory_update"
    }
  }'
```

**Expected Worker Output**:
```
✅ [CACHE INVALIDATION] Successfully completed
  invalidatedKeysCount: 3
  durationMs: 35
  reason: inventory_update
```

---

#### Example 1.3: Bulk Cache Invalidation

```bash
curl -X POST http://localhost:3000/api/product-tasks \
  -H "Content-Type: application/json" \
  -d '{
    "taskType": "cache:invalidate",
    "payload": {
      "productId": "prod_003",
      "cacheKeys": [
        "product:prod_003",
        "category:electronics",
        "trending:all",
        "search:results",
        "home:featured"
      ],
      "reason": "bulk_invalidation"
    }
  }'
```

---

### Scenario 2: Search Synchronization Task

**Objective**: Test search sync handler dengan berbagai action

#### Example 2.1: Create Document in Search Index

```bash
curl -X POST http://localhost:3000/api/product-tasks \
  -H "Content-Type: application/json" \
  -d '{
    "taskType": "search:sync",
    "payload": {
      "productId": "prod_004",
      "action": "create"
    }
  }'
```

**Expected Response** (202 Accepted):
```json
{
  "success": true,
  "message": "Task accepted for processing",
  "data": {
    "messageId": "msg_xxx",
    "taskType": "search:sync",
    "createdAt": "2026-03-29T10:30:00.000Z"
  }
}
```

**Expected Worker Log**:
```
[2026-03-29 10:30:46] info: 🔍 [SEARCH SYNC] Processing search synchronization task
  action: create
  productId: prod_004

[2026-03-29 10:30:46] info: ✅ [SEARCH SYNC] Successfully completed
  action: create
  durationMs: 58
  indexStatus: indexed
```

---

#### Example 2.2: Update Document in Search Index

```bash
curl -X POST http://localhost:3000/api/product-tasks \
  -H "Content-Type: application/json" \
  -d '{
    "taskType": "search:sync",
    "payload": {
      "productId": "prod_005",
      "action": "update"
    }
  }'
```

**Expected Worker Output**:
```
✅ [SEARCH SYNC] Successfully completed
  action: update
  durationMs: 42
  indexStatus: updated
```

---

#### Example 2.3: Delete Document from Search Index

```bash
curl -X POST http://localhost:3000/api/product-tasks \
  -H "Content-Type: application/json" \
  -d '{
    "taskType": "search:sync",
    "payload": {
      "productId": "prod_006",
      "action": "delete"
    }
  }'
```

**Expected Worker Output**:
```
✅ [SEARCH SYNC] Successfully completed
  action: delete
  durationMs: 35
  indexStatus: deleted
```

---

#### Example 2.4: Bulk Search Synchronization

```bash
# Test dengan multiple requests
for i in {1..5}; do
  curl -X POST http://localhost:3000/api/product-tasks \
    -H "Content-Type: application/json" \
    -d "{
      \"taskType\": \"search:sync\",
      \"payload\": {
        \"productId\": \"prod_00$i\",
        \"action\": \"create\"
      }
    }"
  sleep 1
done
```

---

### Scenario 3: Report Generation Task

**Objective**: Test report generation handler dengan berbagai tipe laporan

#### Example 3.1: Daily Report

```bash
curl -X POST http://localhost:3000/api/product-tasks \
  -H "Content-Type: application/json" \
  -d '{
    "taskType": "report:generate",
    "payload": {
      "reportType": "daily",
      "filters": {
        "startDate": "2026-03-29",
        "endDate": "2026-03-29"
      }
    }
  }'
```

**Expected Response** (202 Accepted):
```json
{
  "success": true,
  "message": "Task accepted for processing",
  "data": {
    "messageId": "msg_yyy",
    "taskType": "report:generate",
    "createdAt": "2026-03-29T10:30:00.000Z"
  }
}
```

**Expected Worker Log**:
```
[2026-03-29 10:30:47] info: 📊 [REPORT GENERATION] Processing report generation task
  reportType: daily

[2026-03-29 10:30:47] info: ✅ [REPORT GENERATION] Successfully completed
  reportType: daily
  durationMs: 115
  recordsGenerated: 456
```

---

#### Example 3.2: Inventory Report

```bash
curl -X POST http://localhost:3000/api/product-tasks \
  -H "Content-Type: application/json" \
  -d '{
    "taskType": "report:generate",
    "payload": {
      "reportType": "inventory",
      "filters": {
        "category": "electronics",
        "stockLevel": "low"
      }
    }
  }'
```

**Expected Worker Output**:
```
✅ [REPORT GENERATION] Successfully completed
  reportType: inventory
  durationMs: 95
  recordsGenerated: 142
```

---

#### Example 3.3: Activity Log Report

```bash
curl -X POST http://localhost:3000/api/product-tasks \
  -H "Content-Type: application/json" \
  -d '{
    "taskType": "report:generate",
    "payload": {
      "reportType": "activity_log",
      "filters": {
        "userId": "user_123",
        "dateRange": "7d"
      }
    }
  }'
```

**Expected Worker Output**:
```
✅ [REPORT GENERATION] Successfully completed
  reportType: activity_log
  durationMs: 128
  recordsGenerated: 2845
```

---

#### Example 3.4: Custom Report

```bash
curl -X POST http://localhost:3000/api/product-tasks \
  -H "Content-Type: application/json" \
  -d '{
    "taskType": "report:generate",
    "payload": {
      "reportType": "custom",
      "filters": {
        "category": "electronics",
        "priceRange": [100, 5000],
        "inStock": true,
        "minRating": 4.0
      }
    }
  }'
```

**Expected Worker Output**:
```
✅ [REPORT GENERATION] Successfully completed
  reportType: custom
  durationMs: 156
  recordsGenerated: 892
```

---

## 🔴 Error Scenarios

### Error 1: Invalid Task Type

```bash
curl -X POST http://localhost:3000/api/product-tasks \
  -H "Content-Type: application/json" \
  -d '{
    "taskType": "invalid:type",
    "payload": {}
  }'
```

**Expected Response** (400 Bad Request):
```json
{
  "success": false,
  "message": "Validation failed",
  "errors": [
    {
      "field": "taskType",
      "message": "Invalid task type: invalid:type"
    }
  ]
}
```

---

### Error 2: Missing Required Fields (Cache)

```bash
curl -X POST http://localhost:3000/api/product-tasks \
  -H "Content-Type: application/json" \
  -d '{
    "taskType": "cache:invalidate",
    "payload": {
      "productId": "prod_123"
      // Missing: cacheKeys
    }
  }'
```

**Expected Response** (400 Bad Request):
```json
{
  "success": false,
  "message": "Validation failed",
  "errors": [
    {
      "field": "cacheKeys",
      "message": "cacheKeys is required and must be a non-empty array"
    }
  ]
}
```

---

### Error 3: Invalid Search Action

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

**Expected Response** (400 Bad Request):
```json
{
  "success": false,
  "message": "Validation failed",
  "errors": [
    {
      "field": "action",
      "message": "action must be one of: create, update, delete"
    }
  ]
}
```

---

### Error 4: Invalid Report Type

```bash
curl -X POST http://localhost:3000/api/product-tasks \
  -H "Content-Type: application/json" \
  -d '{
    "taskType": "report:generate",
    "payload": {
      "reportType": "invalid_report"
    }
  }'
```

**Expected Response** (400 Bad Request):
```json
{
  "success": false,
  "message": "Validation failed",
  "errors": [
    {
      "field": "reportType",
      "message": "reportType must be one of: daily, inventory, activity_log, custom"
    }
  ]
}
```

---

### Error 5: Empty Cache Keys Array

```bash
curl -X POST http://localhost:3000/api/product-tasks \
  -H "Content-Type: application/json" \
  -d '{
    "taskType": "cache:invalidate",
    "payload": {
      "productId": "prod_123",
      "cacheKeys": []
    }
  }'
```

**Expected Response** (400 Bad Request):
```json
{
  "success": false,
  "message": "Validation failed",
  "errors": [
    {
      "field": "cacheKeys",
      "message": "cacheKeys must contain at least one item"
    }
  ]
}
```

---

## 🔧 JavaScript Testing

### Using Node.js http module

```javascript
const http = require('http');

function sendTask(taskType, payload) {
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

  return new Promise((resolve, reject) => {
    const req = http.request(options, (res) => {
      let responseData = '';
      res.on('data', chunk => responseData += chunk);
      res.on('end', () => {
        resolve({
          status: res.statusCode,
          data: JSON.parse(responseData)
        });
      });
    });

    req.on('error', reject);
    req.write(data);
    req.end();
  });
}

// Test cache invalidation
(async () => {
  const result = await sendTask('cache:invalidate', {
    productId: 'prod_001',
    cacheKeys: ['product:prod_001'],
    reason: 'test'
  });

  console.log('Status:', result.status);
  console.log('Response:', JSON.stringify(result.data, null, 2));
})();
```

---

### Using fetch API

```javascript
async function sendTask(taskType, payload) {
  const response = await fetch('http://localhost:3000/api/product-tasks', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ taskType, payload })
  });

  return {
    status: response.status,
    data: await response.json()
  };
}

// Test report generation
(async () => {
  const result = await sendTask('report:generate', {
    reportType: 'daily',
    filters: { startDate: '2026-03-29' }
  });

  console.log('Status:', result.status);
  console.log('Response:', JSON.stringify(result.data, null, 2));
})();
```

---

## 📮 Postman Setup

### 1. Create Collection

1. Open Postman
2. Click "Create" → "Collection"
3. Name: "Product Queue API"

### 2. Create Environment

1. Click "Environments"
2. Click "+"
3. Name: "Local"
4. Add variable:
   ```
   Name: base_url
   Initial Value: http://localhost:3000
   ```

### 3. Create Requests

#### Request: Cache Invalidation

```
Method: POST
URL: {{base_url}}/api/product-tasks

Body (JSON):
{
  "taskType": "cache:invalidate",
  "payload": {
    "productId": "{{$randomUUID}}",
    "cacheKeys": ["key1", "key2"],
    "reason": "test"
  }
}
```

#### Request: Search Sync

```
Method: POST
URL: {{base_url}}/api/product-tasks

Body (JSON):
{
  "taskType": "search:sync",
  "payload": {
    "productId": "{{$randomUUID}}",
    "action": "create"
  }
}
```

#### Request: Report Generate

```
Method: POST
URL: {{base_url}}/api/product-tasks

Body (JSON):
{
  "taskType": "report:generate",
  "payload": {
    "reportType": "daily",
    "filters": {}
  }
}
```

### 4. Run Requests

- Select environment: "Local"
- Send requests individually
- Check "Body" tab for responses

---

## 🐳 Docker Testing

### Using Docker Compose

```bash
# 1. Start all services
docker-compose up -d

# 2. Verify services running
docker-compose ps

# 3. View worker logs
docker-compose logs -f worker

# 4. Run tests (in new terminal)
cd product-api
npm install

# 5. Test cache invalidation
curl -X POST http://localhost:3000/api/product-tasks \
  -H "Content-Type: application/json" \
  -d '{
    "taskType": "cache:invalidate",
    "payload": {
      "productId": "prod_001",
      "cacheKeys": ["key1"]
    }
  }'

# 6. Check worker responses
docker-compose logs worker | grep "CACHE INVALIDATION"

# 7. Cleanup
docker-compose down
```

---

## 📊 Load Testing

### Simple Load Test with Loop

```bash
#!/bin/bash

echo "Starting load test..."
start_time=$(date +%s)

for i in {1..100}; do
  curl -X POST http://localhost:3000/api/product-tasks \
    -H "Content-Type: application/json" \
    -d "{
      \"taskType\": \"cache:invalidate\",
      \"payload\": {
        \"productId\": \"prod_$i\",
        \"cacheKeys\": [\"key_$i\"]
      }
    }" &
  
  # Limit concurrent requests
  if (( i % 10 == 0 )); then
    wait
  fi
done

wait
end_time=$(date +%s)
duration=$((end_time - start_time))

echo "Completed 100 requests in $duration seconds"
echo "Average: $((100 / duration)) req/sec"
```

---

## ✅ Verification Checklist

After running tests:

- [ ] All 202 responses received (async tasks)
- [ ] Worker logs show message processing
- [ ] Cache handler logs show invalidation
- [ ] Search handler logs show sync operation
- [ ] Report handler logs show generation
- [ ] No errors in error.log
- [ ] All messages acknowledged by worker
- [ ] No messages in dead letter queue
- [ ] Memory usage stable
- [ ] Performance within expected ranges

---

## 🎯 Testing Workflow

```
1. Start Services
   └─ docker-compose up -d

2. Verify Connectivity
   └─ Check all services healthy

3. Test Individual Task Types
   ├─ Cache invalidation (1.1, 1.2, 1.3)
   ├─ Search sync (2.1, 2.2, 2.3)
   └─ Report generation (3.1, 3.2, 3.3)

4. Test Error Scenarios
   ├─ Invalid task type (Error 1)
   ├─ Missing fields (Error 2)
   ├─ Invalid actions (Error 3, 4, 5)
   └─ Verify error messages

5. Monitor Logs
   ├─ Check combined.log
   ├─ Check error.log
   └─ Search for specific messages

6. Load Testing (Optional)
   └─ Run simple load test

7. Cleanup
   └─ docker-compose down
```

---

## 📈 Performance Metrics

**Typical Results**:
- Response time: < 200ms
- Worker processing: 10-150ms (depends on task type)
- Throughput: 100+ messages/second
- Memory: ~40MB baseline

---

## 🆘 Debugging

### Check RabbitMQ

```bash
# Access management UI
curl http://localhost:15672
# Username: guest
# Password: guest
```

### View Queue Depth

```bash
docker exec rabbitmq_container rabbitmqctl list_queues
```

### View Worker Processes

```bash
ps aux | grep node
```

### Check Connections

```bash
docker logs rabbitmq_container | tail -50
```

---

**Version**: 1.0.0  
**Date**: March 29, 2026  

---
