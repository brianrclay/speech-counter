import { test } from 'node:test';
import assert from 'node:assert/strict';
import webhook from '../netlify/functions/revenuecat.mjs';

const event = { id: 'private-event', app_user_id: 'private-account', store: 'APP_STORE',
    environment: 'PRODUCTION', type: 'INITIAL_PURCHASE', price: 2.99, event_timestamp_ms: 1797000000000 };
function post(fields = {}, auth = 'Bearer test') {
    return webhook(new Request('https://example.com/api/revenuecat', {
        method: 'POST', headers: { Authorization: auth }, body: JSON.stringify({ event: { ...event, ...fields } }),
    }));
}

test('authenticated production billing only, stable retries, no identifiers', async t => {
    Object.assign(process.env, { REVENUECAT_WEBHOOK_SECRET: 'test', POSTHOG_PUBLIC_TOKEN: 'phc_test', POSTHOG_REGION: 'us' });
    const sent = [];
    t.mock.method(globalThis, 'fetch', async (url, options) => {
        sent.push(JSON.parse(options.body));
        return new Response(null, { status: url.includes('us.i.posthog.com') ? 200 : 400 });
    });
    assert.equal((await post({}, 'Bearer nope')).status, 401);
    for (const fields of [{ environment: 'SANDBOX' }, { store: 'PROMOTIONAL' }, { type: 'TEST' }]) {
        assert.equal((await post(fields)).status, 204);
    }
    assert.equal(sent.length, 0);
    assert.equal((await post()).status, 204);
    await post();
    assert.deepEqual(sent[0], sent[1]);
    assert.doesNotMatch(JSON.stringify(sent), /private/);
    assert.equal(sent[0].event, 'purchase');
    assert.equal(sent[0].properties.platform, 'ios');
    for (const [type, extra, name] of [
        ['NON_RENEWING_PURCHASE', {}, 'purchase'],
        ['RENEWAL', {}, 'subscription_renewed'],
        ['INITIAL_PURCHASE', { period_type: 'TRIAL' }, 'trial_started'],
        ['RENEWAL', { is_trial_conversion: true }, 'purchase'],
        ['CANCELLATION', { cancel_reason: 'UNSUBSCRIBE' }, 'subscription_cancelled'],
        ['CANCELLATION', { cancel_reason: 'BILLING_ERROR' }, 'billing_cancellation'],
        ['CANCELLATION', { price: -2.99 }, 'purchase_refunded'],
        ['UNCANCELLATION', {}, 'subscription_uncancelled'],
        ['EXPIRATION', {}, 'subscription_expired'],
    ]) {
        await post({ type, ...extra, store: 'RC_BILLING', id: name });
        assert.equal(sent.at(-1).event, name);
        assert.equal(sent.at(-1).properties.platform, 'web');
        assert.notEqual(sent.at(-1).uuid, sent[0].uuid);
    }
    globalThis.fetch.mock.mockImplementation(async () => new Response(null, { status: 429 }));
    assert.equal((await post()).status, 502);
});
