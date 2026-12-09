export interface CreateCheckoutSessionResponse {
  sessionId: string;
  url: string;
}

export type PurchaseVerificationReason =
  | "paid"
  | "invalid_id"
  | "not_found"
  | "retry"
  | "test_mode"
  | "not_paid"
  | "other_user"
  | "already_tracked";

/** `POST /public/payments/verify-purchase` */
export interface PurchaseVerificationResponse {
  track: boolean;
  reason: PurchaseVerificationReason;
  transactionId: string | null;
  value: number | null;
  currency: string | null;
}
