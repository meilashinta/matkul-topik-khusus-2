const logger = require('../config/logger');
const rabbitmqConnection = require('../config/rabbitmq');

/**
 * BaseConsumer: Abstract base class for all RabbitMQ consumers
 * DECISION: Inheritance pattern to share common logic across consumers
 *           Subclasses implement handleMessage() for specific task types
 */

class BaseConsumer {
  constructor(queueName, routingKey) {
    this.queueName = queueName;
    this.routingKey = routingKey;
    this.channel = null;
    this.isRunning = false;
  }

  /**
   * Start consuming messages from queue
   * DECISION: Separate initialization logic from constructor for better testability
   */
  async start() {
    try {
      this.channel = rabbitmqConnection.getChannel();
      
      /**
       * Assert queue existence (idempotent)
       * DECISION: Durable queue survives broker restarts
       *           autoAck=false ensures message is only acked after successful processing
       */
      await this.channel.assertQueue(this.queueName, {
        durable: true,
        autoDelete: false
      });

      logger.info(`Consumer starting for queue: ${this.queueName}`, {
        consumerName: this.constructor.name,
        routingKey: this.routingKey
      });

      /**
       * Setup message consumer
       * DECISION: noAck=false for manual acknowledgement
       *           Ensures message redelivery on failure
       */
      await this.channel.consume(this.queueName, async (msg) => {
        await this.processMessage(msg);
      }, { noAck: false });

      this.isRunning = true;
      
      logger.info(`Consumer ready and listening on queue: ${this.queueName}`, {
        consumerName: this.constructor.name
      });
    } catch (error) {
      logger.error(`Failed to start consumer for queue: ${this.queueName}`, {
        error: error.message,
        consumerName: this.constructor.name
      });
      throw error;
    }
  }

  /**
   * Process incoming message
   * DECISION: Centralized message processing logic
   *           Handles deserialization, error handling, and acknowledgment
   */
  async processMessage(msg) {
    let messageContent = null;
    let content = null;

    try {
      /**
       * Parse message content
       * DECISION: Support both JSON and plain text messages
       */
      content = msg.content.toString();
      messageContent = this.parseMessage(content);

      logger.info(`Received message from queue: ${this.queueName}`, {
        messageId: messageContent.messageId,
        taskType: messageContent.taskType,
        routingKey: msg.fields.routingKey,
        consumerName: this.constructor.name
      });

      /**
       * Call handler method (implemented by subclass)
       * DECISION: Template method pattern - subclasses implement handleMessage()
       */
      const result = await this.handleMessage(messageContent);

      /**
       * Acknowledge message on successful processing
       * DECISION: Manual ack ensures no data loss
       *           Only acks after successful processing
       */
      this.channel.ack(msg);

      logger.info(`Message processed successfully`, {
        messageId: messageContent.messageId,
        taskType: messageContent.taskType,
        consumerName: this.constructor.name,
        result: result?.summary || 'completed'
      });
    } catch (error) {
      logger.error(`Error processing message from queue: ${this.queueName}`, {
        messageId: messageContent?.messageId || 'unknown',
        taskType: messageContent?.taskType || 'unknown',
        error: error.message,
        stack: error.stack,
        consumerName: this.constructor.name
      });

      /**
       * Check retry count
       * DECISION: Negative ACK and requeue if under max retries
       *           After max retries, discard message (nack with false)
       */
      const retries = messageContent?.retries || 0;
      const maxRetries = messageContent?.maxRetries || 3;

      if (retries < maxRetries) {
        logger.warn(`Requeuing message for retry`, {
          messageId: messageContent?.messageId,
          currentRetry: retries + 1,
          maxRetries: maxRetries
        });
        this.channel.nack(msg, false, true); // nack and requeue
      } else {
        logger.error(`Max retries exceeded, discarding message`, {
          messageId: messageContent?.messageId,
          maxRetries: maxRetries
        });
        this.channel.nack(msg, false, false); // nack without requeue (discard)
      }
    }
  }

  /**
   * Parse message content
   * DECISION: Centralized parsing logic to handle format variations
   */
  parseMessage(content) {
    try {
      return JSON.parse(content);
    } catch (error) {
      // Fallback for non-JSON messages
      logger.warn('Failed to parse message as JSON, treating as plain text');
      return {
        messageId: 'unknown',
        taskType: 'unknown',
        timestamp: new Date().toISOString(),
        payload: { content }
      };
    }
  }

  /**
   * Handle message (to be implemented by subclass)
   * DECISION: Template method pattern - subclasses override this method
   *
   * @param {Object} message - Parsed message object
   * @returns {Object} Handler result
   */
  async handleMessage(message) {
    throw new Error(
      `handleMessage() must be implemented by subclass: ${this.constructor.name}`
    );
  }

  /**
   * Stop consuming messages
   */
  async stop() {
    try {
      if (this.channel) {
        // Cancel consumer
        const consumerTag = `${this.constructor.name}-${this.queueName}`;
        await this.channel.cancel(consumerTag).catch(() => {
          // Consumer might not have a tag, ignore error
        });
      }
      this.isRunning = false;
      logger.info(`Consumer stopped for queue: ${this.queueName}`, {
        consumerName: this.constructor.name
      });
    } catch (error) {
      logger.error(`Error stopping consumer`, {
        queueName: this.queueName,
        error: error.message
      });
    }
  }

  /**
   * Get consumer status
   */
  getStatus() {
    return {
      consumerName: this.constructor.name,
      queueName: this.queueName,
      routingKey: this.routingKey,
      isRunning: this.isRunning,
      timestamp: new Date().toISOString()
    };
  }
}

module.exports = BaseConsumer;
