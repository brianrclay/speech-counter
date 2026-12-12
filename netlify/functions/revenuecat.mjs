import { createHash, timingSafeEqual } from 'node:crypto';
import posthogConfig from './lib/posthog.cjs';

export const config = { path: '/api/revenuecat' };

const platforms = new Map([['APP_STORE', 'ios'], ['RC_BILLING', 'web'], ['STRIPE', 'web']]);
const events = new Map([
    ['INITIAL_PURCHASE', 'purchase'],
    ['NON_RENEWING_PURCHASE', 'purchase'],
    ['RENEWAL', 'subscription_renewed'],
    ['UNCANCELLATION', 'subscription_uncancelled'],
    ['EXPIRATION', 'subscription_expired'],
    ['BILLING_ISSUE', 'subscription_billing_issue'],
    ['REFUND_REVERSED', 'refund_reversed'],
]);

function eventName(event) {
    if (event.type === 'CANCELLATION') {
        if (event.price < 0) return 'purchase_refunded';
        // RevenueCat also uses CANCELLATION for billing problems and support actions.
        return event.cancel_reason === 'UNSUBSCRIBE' ? 'subscription_cancelled' : 'billing_cancellation';
    }
    if (event.type === 'INITIAL_PURCHASE' && event.period_type === 'TRIAL') return 'trial_started';
    if (event.type === 'RENEWAL' && event.is_trial_conversion) return 'purchase';
    return events.get(event.type);
}

export default async function revenuecat(req) {
    const reply = status => new Response(null, { status });
    if (req.method !== 'POST') return reply(405);
    const secret = process.env.REVENUECAT_WEBHOOK_SECRET;
    if (!secret) return reply(503);
    const expected = Buffer.from('Bearer ' + secret);
    const actual = Buffer.from(req.headers.get('Authorization') || '');
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return reply(401);

    const { event } = await req.json().catch(() => null) || {};
    if (!event?.type) return reply(400);
    const name = eventName(event);
    const platform = platforms.get(event.store);
    if (event.environment !== 'PRODUCTION' || !platform || !name) return reply(204);
    if (typeof event.id !== 'string' || !event.id || !Number.isSafeInteger(event.event_timestamp_ms)
        || !Number.isFinite(new Date(event.event_timestamp_ms).getTime())) return reply(400);

    // One opaque identifier per notification, stable on retries. No customer,
    // transaction or device identity crosses from RevenueCat to PostHog.
    const hash = createHash('sha256').update('speech-count:rc:' + event.id).digest('hex');
    const uuid = [hash.slice(0, 8), hash.slice(8, 12), '5' + hash.slice(13, 16),
        '8' + hash.slice(17, 20), hash.slice(20, 32)].join('-');
    const properties = {
        distinct_id: 'billing-' + uuid, billing_event_id: uuid, platform,
        source: 'revenuecat', $process_person_profile: false, $geoip_disable: true,
    };
    if (Number.isFinite(event.price)) properties.amount_usd = event.price;
    if (event.type === 'NON_RENEWING_PURCHASE') properties.item_id = 'lifetime';
    if (['INITIAL_PURCHASE', 'RENEWAL'].includes(event.type)) properties.item_id = 'monthly';

    try {
        const target = posthogConfig(process.env);
        if (!target) return reply(503);
        const response = await fetch(target.url, {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(6000),
            body: JSON.stringify({
                api_key: target.token, uuid, event: name, properties,
                timestamp: new Date(event.event_timestamp_ms).toISOString(),
            }),
        });
        // Ask RevenueCat to retry unsuccessful deliveries.
        return reply(response.ok ? 204 : 502);
    } catch {
        return reply(502);
    }
}
