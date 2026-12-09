import { ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Stripe from 'stripe';
import {
  CheckoutSessionLike,
  checkPaidSessionForUser,
  isLiveCheckoutSessionId,
  isMissingCheckoutSession,
} from '../../src/modules/payments/purchase-verification';
import { PaymentsService } from '../../src/modules/payments/services/payments.service';

const LIVE_ID = 'cs_live_a1B2c3D4e5F6g7H8';

function session(overrides: Partial<CheckoutSessionLike> = {}): CheckoutSessionLike {
  return {
    id: LIVE_ID,
    status: 'complete',
    payment_status: 'paid',
    mode: 'payment',
    livemode: true,
    metadata: { userId: '42', planId: '2', planCode: 'pro_lifetime' },
    amount_total: 699,
    currency: 'usd',
    ...overrides,
  };
}

describe('checkPaidSessionForUser', () => {
  it('accepts a live, complete, paid session owned by the user', () => {
    expect(checkPaidSessionForUser(session(), 42)).toEqual({
      track: true,
      reason: 'paid',
      transactionId: LIVE_ID,
      value: 6.99,
      currency: 'USD',
    });
  });

  it.each([
    ['open (abandoned or expired) session', { status: 'open', payment_status: 'unpaid' }, 'not_paid'],
    ['expired session', { status: 'expired', payment_status: 'unpaid' }, 'not_paid'],
    ['complete but unpaid (async payment pending)', { payment_status: 'unpaid' }, 'not_paid'],
    ['no payment required', { payment_status: 'no_payment_required' }, 'not_paid'],
    ['subscription/setup mode', { mode: 'setup' }, 'not_paid'],
    ['test mode', { livemode: false }, 'test_mode'],
    ['another user', { metadata: { userId: '7' } }, 'other_user'],
    ['missing metadata', { metadata: null }, 'other_user'],
  ])('rejects %s', (_label, overrides, reason) => {
    const verdict = checkPaidSessionForUser(session(overrides as Partial<CheckoutSessionLike>), 42);
    expect(verdict.track).toBe(false);
    expect(verdict.reason).toBe(reason);
    expect(verdict.transactionId).toBeNull();
  });

  it('accepts only cs_live_ session ids', () => {
    expect(isLiveCheckoutSessionId(LIVE_ID)).toBe(true);
    for (const bad of ['cs_test_a1B2c3D4e5F6', 'hello', '{CHECKOUT_SESSION_ID}', 'cs_live_', 'cs_live_abc?x=1', 'cs_live_a1b2c3d4/..', 42, null]) {
      expect(isLiveCheckoutSessionId(bad)).toBe(false);
    }
  });
});

describe('PaymentsService.verifyCheckoutPurchase', () => {
  function build(stripeSession: CheckoutSessionLike | Error) {
    const claims = new Set<string>();
    const repo = {
      claimGaPurchase: jest.fn(async (sessionId: string) => {
        if (claims.has(sessionId)) return false;
        claims.add(sessionId);
        return true;
      }),
    };
    const config = { get: (key: string) => (key === 'STRIPE_SECRET_KEY' ? 'sk_test_unit' : undefined) } as unknown as ConfigService;
    const service = new PaymentsService(repo as never, config, {} as never);
    const retrieve = jest.fn(async () => {
      if (stripeSession instanceof Error) throw stripeSession;
      return stripeSession;
    });
    (service as unknown as { stripe: unknown }).stripe = { checkout: { sessions: { retrieve } } };
    return { service, repo, retrieve };
  }

  it('reports a paid session once, then already_tracked on any later return (other device, cleared storage)', async () => {
    const { service, repo } = build(session());
    const first = await service.verifyCheckoutPurchase(42, LIVE_ID);
    expect(first.track).toBe(true);
    expect(first.transactionId).toBe(LIVE_ID);
    const second = await service.verifyCheckoutPurchase(42, LIVE_ID);
    expect(second).toMatchObject({ track: false, reason: 'already_tracked' });
    expect(repo.claimGaPurchase).toHaveBeenCalledTimes(2);
  });

  it('never calls Stripe or claims for an invalid or test id', async () => {
    const { service, repo, retrieve } = build(session());
    for (const id of ['hello', 'cs_test_a1B2c3D4e5F6g7H8', '', '...`', '...', 'cs_live_', 'cs_live_a1b2?', ' cs_live_a1b2', '{CHECKOUT_SESSION_ID}']) {
      expect(await service.verifyCheckoutPurchase(42, id)).toMatchObject({ track: false, reason: 'invalid_id' });
    }
    expect(retrieve).not.toHaveBeenCalled();
    expect(repo.claimGaPurchase).not.toHaveBeenCalled();
  });

  it('does not claim an unpaid or foreign session', async () => {
    for (const [s, reason] of [
      [session({ status: 'open', payment_status: 'unpaid' }), 'not_paid'],
      [session({ metadata: { userId: '7' } }), 'other_user'],
    ] as const) {
      const { service, repo } = build(s);
      expect(await service.verifyCheckoutPurchase(42, LIVE_ID)).toMatchObject({ track: false, reason });
      expect(repo.claimGaPurchase).not.toHaveBeenCalled();
    }
  });

  it('treats a session Stripe cannot find as not_found', async () => {
    for (const missing of [
      new Stripe.errors.StripeInvalidRequestError({
        message: 'No such checkout.session',
        type: 'invalid_request_error',
        code: 'resource_missing',
        statusCode: 404,
      }),
      new Stripe.errors.StripeInvalidRequestError({
        message: 'No such checkout.session',
        type: 'invalid_request_error',
        code: 'resource_missing',
      }),
      new Stripe.errors.StripeInvalidRequestError({
        message: 'No such checkout.session',
        type: 'invalid_request_error',
        statusCode: 404,
      }),
    ]) {
      expect(isMissingCheckoutSession(missing)).toBe(true);
      const { service, repo } = build(missing);
      expect(await service.verifyCheckoutPurchase(42, LIVE_ID)).toMatchObject({
        track: false,
        reason: 'not_found',
      });
      expect(repo.claimGaPurchase).not.toHaveBeenCalled();
    }
  });

  it.each([
    [
      'a timeout',
      new Stripe.errors.StripeConnectionError({
        message: 'Request aborted due to timeout being reached (80000ms)',
      } as Stripe.StripeRawError),
    ],
    [
      'a rate limit',
      new Stripe.errors.StripeRateLimitError({
        message: 'Too many requests',
        type: 'rate_limit_error',
        code: 'rate_limit',
        statusCode: 429,
      }),
    ],
    [
      'an API error',
      new Stripe.errors.StripeAPIError({
        message: 'Stripe is unavailable',
        type: 'api_error',
        statusCode: 500,
      }),
    ],
    [
      'an auth error',
      new Stripe.errors.StripeAuthenticationError({
        message: 'Invalid API Key',
        type: 'authentication_error',
        statusCode: 401,
      }),
    ],
    [
      'a non-missing invalid request',
      new Stripe.errors.StripeInvalidRequestError({
        message: 'Invalid request',
        type: 'invalid_request_error',
        code: 'parameter_missing',
        statusCode: 400,
      }),
    ],
    ['an unknown failure', new Error('No such checkout.session')],
  ])('returns a retryable error for %s and does not claim the session', async (_label, err) => {
    expect(isMissingCheckoutSession(err)).toBe(false);
    const { service, repo } = build(err);
    const failure = await service.verifyCheckoutPurchase(42, LIVE_ID).then(
      () => {
        throw new Error('expected a retryable failure');
      },
      (caught: unknown) => caught,
    );
    expect(failure).toBeInstanceOf(ServiceUnavailableException);
    const http = failure as ServiceUnavailableException;
    expect(http.getStatus()).toBe(503);
    expect(http.getResponse()).toEqual({
      track: false,
      reason: 'retry',
      transactionId: null,
      value: null,
      currency: null,
    });
    expect(repo.claimGaPurchase).not.toHaveBeenCalled();
  });
});
