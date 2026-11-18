import { ConfigService } from '@nestjs/config';
import {
  CheckoutSessionLike,
  checkPaidSessionForUser,
  isLiveCheckoutSessionId,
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
    const { service, repo } = build(new Error('No such checkout.session'));
    expect(await service.verifyCheckoutPurchase(42, LIVE_ID)).toMatchObject({ track: false, reason: 'not_found' });
    expect(repo.claimGaPurchase).not.toHaveBeenCalled();
  });
});
