import test from 'node:test';
import assert from 'node:assert/strict';
import { formatDodoQuote, getDodoQuote, getPricingCountry, countryPricing } from '../server/api/_dodo-pricing.js';

const quote = (currency, renewal, today = renewal) => ({ currency,
  recurring_breakup: { total_amount: renewal }, current_breakup: { total_amount: today },
});

test('country prices use Dodo amounts, including trials and currency fractions', () => {
  assert.deepEqual(formatDodoQuote({ ...quote('INR', 14900, 0), trial_period_days: 7 }), {
    currency: 'INR', price: '₹149.00', dueToday: '₹0.00', trialDays: 7,
  });
  assert.equal(formatDodoQuote(quote('USD', 499)).price, '$4.99');
  assert.equal(formatDodoQuote(quote('JPY', 500)).price, '¥500');
  assert.equal(formatDodoQuote(quote('BHD', 1500)).price, 'BHD\u00a01.500');
  assert.throws(() => formatDodoQuote(quote('USD', -1)));
  assert.throws(() => formatDodoQuote({ currency: 'USD', current_breakup: { total_amount: 0 } }));
});

test('country detection has no invented US or USD fallback', () => {
  assert.equal(getPricingCountry({ headers: { 'x-vercel-ip-country': 'IN' } }), 'IN');
  assert.equal(getPricingCountry({ headers: { 'x-vercel-ip-country': 'XX' } }), null);
  assert.equal(getPricingCountry({ headers: {} }), null);
  assert.deepEqual(countryPricing(null), {});
  assert.deepEqual(countryPricing('IN'), { billing_address: { country: 'IN' } });
});

test('preview shares requests per product and country and isolates countries', async () => {
  const plan = { key: 'WEEKLY', id: 'pdt_country_test' };
  const calls = [];
  const client = { checkoutSessions: { preview: async (body) => {
    calls.push(body);
    return body.billing_address.country === 'IN' ? quote('INR', 14900) : quote('USD', 499);
  } } };
  const [a, b, c] = await Promise.all([
    getDodoQuote(client, plan, 'IN'), getDodoQuote(client, plan, 'IN'),
    getDodoQuote(client, plan, 'US'),
  ]);
  assert.equal(calls.length, 2);
  assert.equal(a.price, b.price);
  assert.notEqual(a.price, c.price);
  assert.equal(calls[0].billing_currency, undefined);
});

test('a failed preview can retry without retaining a fake price', async () => {
  const plan = { key: 'MONTHLY', id: 'pdt_retry_test' };
  let calls = 0;
  const client = { checkoutSessions: { preview: async () => {
    if (++calls === 1) throw new Error('Temporary failure');
    return quote('USD', 799);
  } } };
  await assert.rejects(getDodoQuote(client, plan, 'US'));
  assert.equal((await getDodoQuote(client, plan, 'US')).price, '$7.99');
});

test.before(() => {
  Object.assign(process.env, {
    SUPABASE_URL: 'https://billing-test.supabase.co', SUPABASE_ANON_KEY: 'test_anon',
    SUPABASE_SERVICE_ROLE_KEY: 'test_service', USE_CLOUDSQL_COMPAT: 'false',
    DODO_PAYMENTS_ENABLED: 'true', DODO_PAYMENTS_ENVIRONMENT: 'test_mode',
    DODO_PAYMENTS_API_KEY: 'test_key', DODO_PAYMENTS_WEBHOOK_KEY: 'test_webhook',
    DODO_PAYMENTS_WEEKLY_PRODUCT_ID: 'pdt_endpoint_weekly', DODO_PAYMENTS_MONTHLY_PRODUCT_ID: 'pdt_endpoint_monthly',
  });
});

test('public plans serve country quotes without requiring login and fall back gracefully', async () => {
  const originalFetch = globalThis.fetch;
  const requests = [];
  globalThis.fetch = async (url, init) => {
    const body = JSON.parse(init.body);
    requests.push(body);
    return new Response(JSON.stringify(quote('INR', body.product_cart[0].product_id.endsWith('weekly') ? 14900 : 49900)), {
      headers: { 'Content-Type': 'application/json' },
    });
  };
  try {
    const { default: handler } = await import('../server/api/dodo-plans.js');
    const run = async (headers) => {
      let result;
      const res = { setHeader() {}, status(code) { assert.equal(code, 200); return this; }, send(value) { result = JSON.parse(value); } };
      await handler({ method: 'GET', headers }, res);
      return result;
    };
    const result = await run({ 'x-vercel-ip-country': 'IN' });
    assert.equal(result.enabled, true);
    assert.deepEqual(result.plans.map(plan => plan.price), ['₹149.00', '₹499.00']);
    const weeklyMethods = requests.find(r => r.product_cart[0].product_id.endsWith('weekly')).allowed_payment_method_types;
    assert.ok(weeklyMethods.includes('upi_intent'));
    assert.ok(!weeklyMethods.includes('pix'));
    assert.ok(!('allowed_payment_method_types' in requests.find(r => r.product_cart[0].product_id.endsWith('monthly'))));
    assert.equal(requests.length, 2);
    const unknown = await run({});
    assert.equal(unknown.plans[0].price, null);
    assert.equal(unknown.plans[0].available, true);
    assert.equal(requests.length, 2);
  } finally { globalThis.fetch = originalFetch; }
});

test('checkout replaces legacy weekly links, excludes Pix and leaves monthly methods to Dodo', async (t) => {
  const user = { id: 'user', email: 'test@example.com' };
  const sessions = [];
  let open = { id: 'old', status: 'redirected', plan: 'WEEKLY', checkout_url: 'https://checkout.dodopayments.com/old' };
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const { pathname } = new URL(url);
    const body = init.body && JSON.parse(init.body);
    if (pathname === '/auth/v1/user') return Response.json(user);
    if (pathname === '/rest/v1/profiles') return Response.json([user]);
    if (pathname === '/rest/v1/rpc/admin_recompute_premium') return Response.json({ is_premium: false });
    if (['/rest/v1/premium_subscriptions', '/rest/v1/dodo_subscriptions'].includes(pathname)) return Response.json([]);
    if (pathname === '/rest/v1/dodo_checkout_sessions') {
      if (init.method === 'GET') return Response.json(open ? [open] : []);
      if (init.method === 'POST') {
        if (open) return Response.json({ code: '23505' }, { status: 409 });
        open = { ...body, id: 'new' };
      } else if (new URL(url).searchParams.has('id')) {
        open = body.status === 'expired' ? null : { ...open, ...body };
      }
      return Response.json(open);
    }
    if (pathname === '/checkouts') {
      sessions.push(body);
      return Response.json({ session_id: 'cks_test', checkout_url: 'https://checkout.dodopayments.com/' + body.metadata.plan });
    }
    throw new Error('Unexpected test request ' + pathname);
  });
  const { default: handler } = await import('../server/api/dodo-checkout.js');
  const checkout = async (plan, country) => {
    let result;
    const res = { setHeader() {}, status(code) { assert.equal(code, 200); return this; }, send(value) { result = JSON.parse(value); } };
    await handler({ method: 'POST', headers: { authorization: 'Bearer test', 'x-vercel-ip-country': country },
      body: { plan, allowed_payment_method_types: ['pix'] } }, res);
    return result;
  };
  const first = await checkout('weekly', 'BR');
  assert.equal(first.checkoutUrl, 'https://checkout.dodopayments.com/WEEKLY');
  assert.deepEqual(await checkout('WEEKLY', 'BR'), { ...first, resumed: true });
  assert.equal(sessions.length, 1);
  assert.deepEqual(sessions[0].billing_address, { country: 'BR' });
  assert.deepEqual(sessions[0].product_cart, [{ product_id: 'pdt_endpoint_weekly', quantity: 1 }]);
  assert.ok(sessions[0].allowed_payment_method_types.includes('credit'));
  assert.ok(sessions[0].allowed_payment_method_types.includes('debit'));
  assert.ok(!sessions[0].allowed_payment_method_types.includes('pix'));
  await checkout('MONTHLY', 'BR');
  assert.equal(sessions[1].metadata.plan, 'MONTHLY');
  assert.ok(!('allowed_payment_method_types' in sessions[1]));
  await checkout('WEEKLY', undefined);
  assert.ok(!('billing_address' in sessions[2]));
  assert.deepEqual(sessions[2].allowed_payment_method_types, sessions[0].allowed_payment_method_types);
});
