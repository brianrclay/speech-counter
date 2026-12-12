const { test } = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const fs = require('node:fs');
const path = require('node:path');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const analytics = read('analytics.js');
const sdk = read('node_modules/posthog-js/dist/array.no-external.js');
const config = { token: 'phc_test', host: 'https://us.i.posthog.com' };
const wait = () => new Promise(resolve => setImmediate(resolve));

async function app(t, { ios = false, page = 'students', preview = false, allowed = true,
    optOut = false, configured = true } = {}) {
    const origin = ios ? 'capacitor://localhost' : preview ? 'https://preview.netlify.app' : 'https://speechcount.com';
    const dom = new JSDOM(read(page + '.html'), {
        url: origin + '/' + page + '.html?email=private#student/private',
        runScripts: 'outside-only', pretendToBeVisual: true,
    });
    const w = dom.window;
    t.after(() => w.close());
    const d = w.document;
    const events = [];
    const policyRequests = [];
    const key = 'speech-counter:analytics';
    if (ios) {
        // JSDOM treats custom protocols as opaque. Capacitor provides web storage.
        const storage = new JSDOM('', { url: 'https://localhost' }).window;
        t.after(() => storage.close());
        for (const name of ['localStorage', 'sessionStorage']) {
            Object.defineProperty(w, name, { value: storage[name] });
        }
        w.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'ios' };
    }
    if (optOut) w.localStorage.setItem(key, 'off');
    w.fetch = async url => {
        policyRequests.push(url);
        return { ok: true, json: async () => ({ enabled: allowed }) };
    };
    w.XMLHttpRequest.prototype.send = () => {};
    w.navigator.sendBeacon = () => true;
    w.scrollTo = w.HTMLElement.prototype.scrollIntoView = () => {};
    w.matchMedia = () => ({ matches: true, addEventListener() {} });
    w.ResizeObserver = w.IntersectionObserver = class { observe() {} };
    w.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    w.HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new w.Event('close')); };
    w.HTMLMediaElement.prototype.play = async () => {};
    w.HTMLMediaElement.prototype.pause = () => {};
    const append = d.head.appendChild.bind(d.head);
    d.head.appendChild = node => {
        if (node.src?.endsWith('/vendor/posthog.js')) {
            w.eval(sdk);
            const init = w.posthog.init.bind(w.posthog);
            w.posthog.init = (token, options) => {
                const sanitize = options.before_send;
                options.before_send = event => {
                    const safe = sanitize(event);
                    if (safe) events.push(safe);
                    return safe;
                };
                return init(token, options);
            };
            node.onload();
        }
        return append(node);
    };
    for (const tag of d.querySelectorAll('script[src]')) {
        const file = tag.getAttribute('src').split('?')[0];
        if (file === 'analytics.js') {
            w.eval(analytics.replace('/* POSTHOG_CONFIG */ null', JSON.stringify(configured ? config : null)));
        } else {
            w.eval(read(file));
            if (file.endsWith('billing.js')) Object.assign(w.SpeechBilling, {
                refresh: async () => {}, refreshIfPremium() {}, offerings: async () => [{ id: 'monthly', price: '$2' }, { id: 'lifetime', price: '$20' }],
            });
        }
    }
    await wait();
    return { w, events, policyRequests, click: selector => d.querySelector(selector).click(),
        count: name => events.filter(e => e.event === name).length };
}

for (const ios of [false, true]) test((ios ? 'iOS' : 'web') + ' sends safe events and respects opt-out', async t => {
    const { w, events, count } = await app(t, { ios });
    assert.equal(count('$pageview'), 1);
    assert.equal(count('app_open'), 1);
    assert.equal(Boolean(w.gtag), !ios);
    w.SpeechAnalytics.track('purchase');
    w.SpeechAnalytics.track('begin_checkout', { item_id: 'monthly', email: 'private', variant_id: 'private' });
    assert.equal(count('purchase'), 0);
    const last = events.at(-1).properties;
    assert.equal(last.platform, ios ? 'ios' : 'web');
    assert.equal(last.item_id, 'monthly');
    assert.equal(last.instrumentation_version, 'posthog_v1');
    assert.ok(last.$session_id);
    assert.equal(last.$session_id, events[0].properties.$session_id);
    assert.doesNotMatch(JSON.stringify(events), /private|student\//);
    w.SpeechAnalytics.setEnabled(false);
    const n = events.length;
    w.SpeechAnalytics.track('board_add');
    assert.equal(events.length, n);
    w.SpeechAnalytics.setEnabled(true);
    await wait();
    w.SpeechAnalytics.track('board_add');
    assert.equal(count('board_add'), 1);
});

test('previews, blocked traffic, opt-outs and missing configuration do not load PostHog', async t => {
    for (const options of [{ preview: true }, { allowed: false }, { optOut: true }, { configured: false }]) {
        const { w, events, policyRequests } = await app(t, options);
        assert.equal(w.posthog, undefined);
        assert.equal(events.length, 0);
        assert.equal(policyRequests.length, options.allowed === false ? 1 : 0);
    }
});

for (const ios of [false, true]) {
    for (const page of ['index', 'students']) test((ios ? 'iOS ' : 'web ') + page + ' records each purchase click once', async t => {
        const { w, events, click, count } = await app(t, { page, ios });
        assert.equal(count('select_plan'), 0, 'loading prices should not count as a selection');
        if (page === 'index') {
            assert.equal(count('paywall_view'), 0);
            click('.row:not(.template) .correct');
            click('.row:not(.template) .incorrect');
            assert.equal(count('board_count'), 1);
        } else {
            w.document.querySelector('.plan[data-package="monthly"]').dispatchEvent(
                new w.KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
            assert.equal(count('select_plan'), 1);
            click('.plan[data-package="monthly"]');
            click('#buy');
            click('#sheet-close');
            assert.equal(count('sign_in_cancel'), 1);
            click('#sticky-buy');
            click('#sheet-close');
        }
        click('[data-feature-video]');
        await wait();
        click('dialog .plan[data-package="monthly"]');
        click('dialog .btn-primary');
        assert.equal(count('paywall_view'), 1);
        assert.equal(count('video_cta_click'), 1);
        assert.equal(count('video_plan_select'), 1);
        assert.equal(count('select_plan'), page === 'index' ? 1 : 3);
        assert.equal(count('begin_checkout'), 0, 'signed-out clicks should stop at authentication');
        assert.deepEqual(events.filter(e => e.event === 'paywall_cta_click').map(e => e.properties.placement),
            page === 'index' ? ['video'] : ['inline', 'sticky', 'video']);
        w.dispatchEvent(new w.Event('pagehide'));
        assert.equal(count('$pageleave'), 1);
    });

    test((ios ? 'iOS' : 'web') + ' demo events contain no sample content', async t => {
        const { w, events, click, count } = await app(t, { page: 'demo', ios });
        assert.equal(count('demo_view'), 1);
        click('#demo-export');
        click('#demo-export');
        assert.equal(count('demo_export'), 1);
        w.document.querySelector('.demo-cta').addEventListener('click', event => event.preventDefault());
        click('.demo-cta');
        assert.equal(count('demo_cta_click'), 1);
        assert.doesNotMatch(JSON.stringify(events), /Maya|private|csv,/i);
    });
}

test('hidden time is excluded and engagement is recorded once', async t => {
    const { w, count } = await app(t);
    const d = w.document;
    let hidden = true;
    Object.defineProperty(d, 'hidden', { get: () => hidden });
    d.dispatchEvent(new w.Event('visibilitychange'));
    const timers = new Map();
    w.setTimeout = (callback, delay) => { timers.set(callback, delay); return callback; };
    w.clearTimeout = callback => timers.delete(callback);
    hidden = false;
    d.dispatchEvent(new w.Event('visibilitychange'));
    const [fn, delay] = [...timers][0];
    assert.ok(delay > 0 && delay <= 10000);
    hidden = true;
    d.dispatchEvent(new w.Event('visibilitychange'));
    assert.equal(timers.size, 0);
    fn();
    assert.equal(count('visit_engaged'), 0);
    hidden = false;
    d.dispatchEvent(new w.Event('visibilitychange'));
    fn();
    fn();
    assert.equal(count('visit_engaged'), 1);
    assert.equal(count('app_open'), 1);
});

test('the SDK uses only the Support ID and drops it on sign-out', async t => {
    const { w, events } = await app(t, { ios: true });
    const userId = 'u_' + 'f'.repeat(32);
    let session = { userId, email: 'private@email.test', token: 'private-token' };
    w.SpeechStore = { session: { get: () => session } };
    w.dispatchEvent(new w.Event('speech:session'));
    w.SpeechAnalytics.track('sign_in');
    await wait();
    assert.equal(events.at(-1).properties.distinct_id, userId);
    session = null;
    w.dispatchEvent(new w.Event('speech:session'));
    await wait();
    w.SpeechAnalytics.track('sign_out');
    assert.notEqual(events.at(-1).properties.distinct_id, userId);
    assert.doesNotMatch(JSON.stringify(events), /private|email.test/);
});
