// ─── Event Envelope ──────────────────────────────────────
// Every message in RabbitMQ follows this structure.
// INTERVIEW: "correlationId lets us trace a single user request across
// all microservices — essential for debugging distributed systems."
export interface EventEnvelope<T = unknown> {
  id: string;
  type: string;
  timestamp: string;
  correlationId: string;
  payload: T;
}

// ─── User Types ──────────────────────────────────────────
export enum UserRole {
  USER = 'user',
  ADMIN = 'admin',
}

export interface IUser {
  _id?: string;
  email: string;
  password: string;
  name: string;
  role: UserRole;
  createdAt?: Date;
}

// ─── Order Types ─────────────────────────────────────────
export enum OrderStatus {
  PENDING = 'pending',
  INVENTORY_RESERVED = 'inventory_reserved',
  INVENTORY_FAILED = 'inventory_failed',
  PAYMENT_PROCESSING = 'payment_processing',
  PAYMENT_COMPLETED = 'payment_completed',
  PAYMENT_FAILED = 'payment_failed',
  COMPLETED = 'completed',
  CANCELLED = 'cancelled',
  FLAGGED = 'flagged',
}

export interface OrderItem {
  productId: string;
  name: string;
  quantity: number;
  price: number;
}

export interface IOrder {
  _id?: string;
  userId: string;
  items: OrderItem[];
  totalAmount: number;
  status: OrderStatus;
  correlationId: string;
  // Populated by the anomaly-service when the ML model flags an order.
  anomalyScore?: number;
  anomalyReasons?: string[];
  anomalyModelVersion?: string;
  createdAt?: Date;
  updatedAt?: Date;
}

// ─── Inventory Types ─────────────────────────────────────
export interface IProduct {
  _id?: string;
  name: string;
  sku: string;
  stock: number;
  price: number;
}

// ─── Payment Types ───────────────────────────────────────
export enum PaymentStatus {
  PENDING = 'pending',
  COMPLETED = 'completed',
  FAILED = 'failed',
}

export interface IPayment {
  _id?: string;
  orderId: string;
  amount: number;
  status: PaymentStatus;
  retryCount: number;
  createdAt?: Date;
}

// ─── Event Types (what flows through RabbitMQ) ───────────
export interface OrderCreatedPayload {
  order: IOrder;
}

export interface InventoryReservedPayload {
  orderId: string;
  items: OrderItem[];
}

export interface InventoryFailedPayload {
  orderId: string;
  reason: string;
}

export interface PaymentCompletedPayload {
  orderId: string;
  paymentId: string;
  amount: number;
}

export interface PaymentFailedPayload {
  orderId: string;
  reason: string;
}

// One explainable factor behind an anomaly flag (from the ML model's
// per-feature ablation analysis).
export interface AnomalyFactor {
  feature: string;
  label: string;
  value: number;
  contribution: number; // share of the flag attributable to this feature (0-1)
  description: string;   // human-readable, grounded in training stats
}

export interface AnomalyDetectedPayload {
  orderId: string;
  score: number;
  reasons: string[];
  topFactors?: AnomalyFactor[];
  modelVersion?: string;
  coldStart?: boolean;
}

// ─── JWT Payload ─────────────────────────────────────────
export interface JwtPayload {
  userId: string;
  email: string;
  role: UserRole;
}

// ─── Exchange & Queue Names (centralized constants) ──────
// INTERVIEW: "We centralize queue names so producers and consumers
// always reference the same constants — no typo-induced bugs."
export const EXCHANGES = {
  ORDERS: 'orders.exchange',
  INVENTORY: 'inventory.exchange',
  PAYMENTS: 'payments.exchange',
  NOTIFICATIONS: 'notifications.exchange',
} as const;

export const QUEUES = {
  ORDER_CREATED: 'order.created.queue',
  INVENTORY_RESERVE: 'inventory.reserve.queue',
  INVENTORY_RESULT: 'inventory.result.queue',
  PAYMENT_PROCESS: 'payment.process.queue',
  PAYMENT_RESULT: 'payment.result.queue',
  NOTIFICATION: 'notification.queue',
  ANOMALY_DETECTION: 'anomaly.detection.queue',
  // Dead Letter Queues
  PAYMENT_DLQ: 'payment.dlq',
  PAYMENT_PARKING: 'payment.parking.queue',
} as const;

export const ROUTING_KEYS = {
  ORDER_CREATED: 'order.created',
  ORDER_UPDATED: 'order.updated',
  INVENTORY_RESERVED: 'inventory.reserved',
  INVENTORY_FAILED: 'inventory.failed',
  PAYMENT_COMPLETED: 'payment.completed',
  PAYMENT_FAILED: 'payment.failed',
  ANOMALY_DETECTED: 'anomaly.detected',
} as const;
