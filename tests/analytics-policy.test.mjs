import { test } from 'node:test';
import assert from 'node:assert/strict';
import policy from '../netlify/functions/analytics-policy.mjs';

test('exclude developer traffic by hosting IP or Support ID', async t => {
    const owner = 'u_' + 'a'.repeat(32);
    const original = process.env;
    process.env = { ...original, ANALYTICS_EXCLUDED_IPS: '192.0.2.10, 192.0.2.11', ANALYTICS_EXCLUDED_USER_IDS: owner };
    t.after(() => { process.env = original; });
    const request = async (ip, userId) => {
        const response = await policy(new Request('https://speechcount.com/api/analytics-policy', {
            method: 'POST', headers: { Origin: 'capacitor://localhost' },
            body: JSON.stringify({ userId, ip: '192.0.2.100' }),
        }), { ip });
        assert.equal(response.headers.get('Access-Control-Allow-Origin'), 'capacitor://localhost');
        return (await response.json()).enabled;
    };
    assert.equal(await request('192.0.2.11', null), false);
    assert.equal(await request('192.0.2.12', owner), false);
    assert.equal(await request('192.0.2.12', null), true);
    assert.equal(await request('192.0.2.12', 'invalid'), false);
});
