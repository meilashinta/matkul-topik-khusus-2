/**
 * Initialize RabbitMQ Infrastructure
 * DECISION: Centralized setup script ensures all queues/exchanges exist
 * RUN: npm run init:rabbitmq
 */

require('dotenv').config();
const amqp = require('amqplib');
const logger = require('../src/config/logger');

const CONFIG = {
  RABBITMQ_URL: process.env.RABBITMQ_URL || 'amqp://localhost',
  EXCHANGE: process.env.RABBITMQ_EXCHANGE || 'product_exchange',
  EXCHANGE_TYPE: process.env.RABBITMQ_EXCHANGE_TYPE || 'direct',
  QUEUES: {
    CACHE: process.env.RABBITMQ_QUEUE_CACHE || 'queue.cache.invalidate',
    SEARCH: process.env.RABBITMQ_QUEUE_SEARCH || 'queue.search.sync',
    REPORT: process.env.RABBITMQ_QUEUE_REPORT || 'queue.report.generate'
  },
  ROUTING_KEYS: {
    CACHE: process.env.RABBITMQ_ROUTING_KEY_CACHE || 'product.cache',
    SEARCH: process.env.RABBITMQ_ROUTING_KEY_SEARCH || 'product.search',
    REPORT: process.env.RABBITMQ_ROUTING_KEY_REPORT || 'product.report'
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
    logger.info(
      `✓ Exchange '${CONFIG.EXCHANGE}' created (type: ${CONFIG.EXCHANGE_TYPE})`
    );

    // Step 4: Assert Queues and Bind to Exchange
    for (const [name, queueName] of Object.entries(CONFIG.QUEUES)) {
      const routingKey = CONFIG.ROUTING_KEYS[name];

      // DECISION: durable=true ensures queue survives broker restart
      await channel.assertQueue(queueName, {
        durable: true,
        autoDelete: false
      });
      logger.info(`✓ Queue '${queueName}' created`);

      // Bind queue to exchange with routing key
      await channel.bindQueue(queueName, CONFIG.EXCHANGE, routingKey);
      logger.info(
        `✓ Queue '${queueName}' bound to exchange with routing key '${routingKey}'`
      );
    }

    logger.info('✅ RabbitMQ infrastructure initialized successfully!');

    logger.info('\nConfiguration Summary:');
    logger.info(`Exchange: ${CONFIG.EXCHANGE} (${CONFIG.EXCHANGE_TYPE})`);
    logger.info('Queues & Routing Keys:');
    for (const [name, queueName] of Object.entries(CONFIG.QUEUES)) {
      logger.info(
        `  - ${queueName} → ${CONFIG.ROUTING_KEYS[name]}`
      );
    }

    await channel.close();
    await connection.close();
  } catch (error) {
    logger.error('❌ Failed to initialize RabbitMQ:', error);
    process.exit(1);
  }
}

// Run initialization
initializeRabbitMQ();
