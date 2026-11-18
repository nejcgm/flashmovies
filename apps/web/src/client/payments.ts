import type {
  CreateCheckoutSessionResponse,
  PurchaseVerificationResponse,
} from "../interfaces/payments/index.ts";
import { authAxios } from "./auth";

export const createCheckoutSession = async (
  planCode: string
): Promise<CreateCheckoutSessionResponse> => {
  const response = await authAxios.post<CreateCheckoutSessionResponse>(
    "/public/payments/create-checkout-session",
    { planCode }
  );
  return response.data;
};

/** Asks the API whether a returned Checkout session is a paid, unreported purchase. */
export const verifyCheckoutPurchase = async (
  sessionId: string
): Promise<PurchaseVerificationResponse> => {
  const response = await authAxios.post<PurchaseVerificationResponse>(
    "/public/payments/verify-purchase",
    { sessionId }
  );
  return response.data;
};
