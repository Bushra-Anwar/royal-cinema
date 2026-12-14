/**
 * Royal Cinema ERP — Incremental TypeScript Domain Interfaces
 * Compatible with existing Node.js CommonJS services via JSDoc @type imports.
 */

export type AccountCategory =
  | 'SAAS_OWNER'
  | 'NEW_CINEMA_OWNER'
  | 'SUBSCRIBED_CINEMA_OWNER'
  | 'BRANCH_MANAGER'
  | 'CASHIER'
  | 'FOOD_STAFF'
  | 'CUSTOMER';

export type SubscriptionStatus =
  | 'Trial'
  | 'Active'
  | 'Expired'
  | 'Cancelled'
  | 'Suspended'
  | 'Payment Failed'
  | 'UNSUBSCRIBED';

export interface SubscriptionInfo {
  planName: 'Starter' | 'Professional' | 'Enterprise' | string;
  billingCycle?: 'Monthly' | 'Yearly' | string;
  amountPaid?: string | number;
  paidDate?: string;
  validTill?: string;
  status: SubscriptionStatus;
  devicesLimit?: number;
}

export interface Branch {
  id: string;
  branchId?: string;
  name: string;
  branchName?: string;
  city?: string;
  state?: string;
  screensCount?: number;
  screens?: number;
  status?: 'active' | 'inactive' | string;
  subscription?: SubscriptionInfo;
}

export interface TenantCompany {
  id: string;
  name: string;
  adminEmail?: string;
  gstin?: string;
  status: 'active' | 'suspended' | string;
  subscription?: SubscriptionInfo;
  branches: Branch[];
  createdAt?: string;
}

export interface UserAccount {
  id: string;
  companyId: string | null;
  branchId?: string | null;
  name: string;
  username: string;
  email: string;
  phone?: string;
  role: string;
  station?: string;
  emailVerified?: boolean;
  status: 'active' | 'inactive' | string;
  createdAt?: string;
}

export interface TicketBooking {
  id: string;
  bookingRef: string;
  companyId: string;
  branchId: string;
  branchName?: string;
  screenId: string;
  screenName?: string;
  showId?: string;
  movieName: string;
  showDate: string;
  showTime: string;
  seats: string[];
  customerId?: string | null;
  customerName?: string;
  customerEmail?: string;
  customerMobile?: string;
  totalAmount: number;
  status: 'CONFIRMED' | 'PENDING' | 'CANCELLED' | 'REFUNDED' | string;
  paymentStatus: 'PAID' | 'PENDING' | 'FAILED' | 'REFUNDED' | string;
  createdAt: string;
}

export type KdsStatus =
  | 'PENDING_PAYMENT'
  | 'NEW'
  | 'ACCEPTED'
  | 'PREPARING'
  | 'READY'
  | 'DISPATCHED'
  | 'DELIVERED'
  | 'CANCELLED';

export interface FoodOrder {
  id: string;
  kotId: string;
  source: 'SEAT_DELIVERY' | 'COUNTER_POS' | string;
  companyId: string;
  branchId: string;
  branchName?: string;
  screenId?: string;
  screenName?: string;
  seatLabel?: string;
  bookingId?: string | null;
  customerId?: string | null;
  customerEmail?: string | null;
  customerName?: string;
  items: Array<{ id?: string; name: string; qty: number; unitPrice: number; lineTotal: number }>;
  subtotal: number;
  cgst: number;
  sgst: number;
  taxAmount: number;
  totalAmt: number;
  paymentMethod?: string;
  paymentStatus: 'PAID' | 'PENDING' | 'PENDING_COLLECTION' | 'FAILED' | 'CANCELLED' | string;
  kdsStatus: KdsStatus;
  idempotencyKey?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface ApiResponse<T = unknown> {
  ok: boolean;
  code?: string;
  error?: string;
  message?: string;
  data?: T;
}
