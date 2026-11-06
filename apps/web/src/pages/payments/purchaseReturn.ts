/**
 * Session id from the Stripe success_url query.
 * The API builds `/payments/plans?session_id={CHECKOUT_SESSION_ID}`.
 * An unsubstituted template is not a real Checkout session.
 */
export function checkoutSessionIdFromSearch(search: string): string | null {
  const raw = search.startsWith("?") ? search.slice(1) : search;
  const hashAt = raw.indexOf("#");
  const query = hashAt >= 0 ? raw.slice(0, hashAt) : raw;
  const id = new URLSearchParams(query).get("session_id")?.trim() ?? "";
  if (!id || id.includes("{") || id.includes("}")) return null;
  return id;
}
