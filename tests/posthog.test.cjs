const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const { webcrypto } = require('node:crypto');
const config = require('../netlify/functions/lib/posthog.cjs');
const source = fs.readFileSync(require.resolve('../analytics.js'), 'utf8');
const target = config({ POSTHOG_PUBLIC_TOKEN: 'phc_test', POSTHOG_REGION: 'eu' });
const key = 'speech-counter:analytics';

function app({ ios = false, hostname = ios ? 'localhost' : 'speechcount.com', off = false,
    settings = target, blocked = false } = {}) {
    const events = [], scripts = [], listeners = {};
    const data = new Map(off ? [[key, 'off']] : []);
    const storage = {
        getItem(k) { if (blocked) throw Error(); return data.get(k) ?? null; },
        setItem(k, v) { data.set(k, v); }, removeItem(k) { data.delete(k); },
    };
    function addEventListener(name, fn) { listeners[name] = fn; }
    const document = { addEventListener, createElement: () => ({}), head: { appendChild: s => scripts.push(s) } };
    const window = { addEventListener, Capacitor: { isNativePlatform: () => ios, getPlatform: () => 'ios' } };
    let timer;
    vm.runInNewContext(source.replace('/* POSTHOG_CONFIG */ null', JSON.stringify(settings)), {
        window, document, localStorage: storage, sessionStorage: storage,
        crypto: ios ? { getRandomValues: bytes => webcrypto.getRandomValues(bytes) } : webcrypto, URLSearchParams,
        location: { protocol: ios ? 'capacitor:' : 'https:', hostname, pathname: '/students.html',
            search: '?email=private', hash: '#private', origin: 'https://' + hostname },
        setTimeout(fn, delay) { timer = { fn, delay }; }, clearTimeout() { timer = null; },
        async fetch(url, options) { events.push({ url, ...options, ...JSON.parse(options.body) }); },
    });
    return { api: window.SpeechAnalytics, events, scripts, data, listeners, document, timer: () => timer };
}

test('public project configuration fails closed', () => {
    assert.equal(config({}), null);
    assert.throws(() => config({ POSTHOG_PUBLIC_TOKEN: 'phx_secret', POSTHOG_REGION: 'us' }));
    assert.throws(() => config({ POSTHOG_PUBLIC_TOKEN: 'phc_project', POSTHOG_REGION: 'other' }));
    for (const setup of [{ hostname: 'preview.netlify.app' }, { ios: true, hostname: 'elsewhere' },
        { blocked: true }, { settings: null }, { off: true }]) {
        const b = app(setup);
        b.api.track('begin_checkout');
        assert.equal(b.events.length, 0);
        assert.equal(b.timer(), undefined);
    }
});

for (const ios of [false, true]) test((ios ? 'iOS' : 'web') + ' uses safe fields, keeps one session and honors opt-out', () => {
    const b = app({ ios });
    assert.equal(b.scripts.length, ios ? 0 : 1);
    b.api.track('purchase');
    b.api.track('paywall_cta_click', { platform: 'android', email: 'private', item_id: 'monthly',
        variant_id: 'private', placement: 'sticky' });
    assert.deepEqual(b.events.map(e => e.event), ['$pageview', 'paywall_cta_click']);
    const [view, click] = b.events;
    assert.equal(click.url, 'https://eu.i.posthog.com/i/v0/e/');
    assert.equal(click.credentials, 'omit');
    assert.equal(click.referrerPolicy, 'no-referrer');
    assert.equal(click.properties.platform, ios ? 'ios' : 'web');
    assert.equal(click.properties.page, 'students');
    assert.equal(click.properties.item_id, 'monthly');
    assert.equal(click.properties.placement, 'sticky');
    assert.equal(click.properties.$session_id, view.properties.$session_id);
    assert.doesNotMatch(JSON.stringify(b.events), /private|@|#|\?/);
    assert.equal(click.properties.$current_url, ios ? undefined : 'https://speechcount.com/students.html');
    b.api.setEnabled(false);
    assert.equal(b.data.has(key + ':visitor'), false);
    assert.equal(b.timer(), null);
    b.api.track('sign_in');
    assert.equal(b.events.length, 2);
    b.api.setEnabled(true);
    assert.notEqual(b.events.at(-1).properties.distinct_id, view.properties.distinct_id);
    b.data.set(key, 'off');
    b.listeners.storage({ key });
    assert.equal(b.timer(), null);
});

test('bounce signals use visible time, trusted clicks, and idle session boundaries', () => {
    const b = app();
    assert.equal(b.timer().delay, 10000);
    b.document.hidden = true;
    b.listeners.visibilitychange();
    assert.equal(b.timer(), null);
    b.document.hidden = false;
    b.listeners.visibilitychange();
    b.timer().fn();
    const target = { closest: s => s === 'label' ? null : target,
        matches: s => s === '.tab', getAttribute: () => './account.html' };
    b.listeners.click({ target, isTrusted: false });
    b.listeners.click({ target, isTrusted: true });
    assert.deepEqual(b.events.map(e => e.event), ['$pageview', 'visit_engaged', 'navigation_click']);
    assert.equal(b.events.at(-1).properties.destination, 'account');
    b.data.set(key + ':visit', b.events[0].properties.$session_id + ':1');
    b.listeners.visibilitychange();
    assert.equal(b.events.at(-1).event, '$pageview');
    assert.notEqual(b.events.at(-1).properties.$session_id, b.events[0].properties.$session_id);
});
