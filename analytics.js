// Never pass roster data, free text, or account IDs to analytics.
(() => {
    'use strict';
    const ID = 'G-QPE28RCTSV';
    const KEY = 'speech-counter:analytics';
    const production = location.protocol === 'https:' && ['speechcount.com', 'www.speechcount.com'].includes(location.hostname);
    const ios = location.protocol === 'capacitor:' && location.hostname === 'localhost'
        && window.Capacitor?.isNativePlatform?.() && window.Capacitor.getPlatform() === 'ios';
    const events = new Set(['navigation_click', 'manage_subscription_click', 'restore_click', 'upgrade_click', 'sign_in_click',
        'checkout_sign_in_dismiss', 'checkout_return', 'checkout_blocked', 'board_add', 'board_remove', 'board_clear', 'board_count', 'board_undo',
        'student_create', 'student_rename', 'student_delete', 'student_view', 'students_sort',
        'session_save', 'sync_complete', 'sync_error', 'session_edit', 'session_delete', 'export_data', 'paywall_view', 'paywall_cta_click', 'select_plan',
        'begin_checkout', 'checkout_cancel', 'checkout_error',
        'video_open', 'video_control', 'video_cta_click', 'video_plan_select', 'video_dismiss',
        'restore_purchases', 'redeem_code', 'sign_in', 'sign_out']);
    const values = { destination: ['board', 'students', 'account'], placement: ['inline', 'sticky', 'video'],
        reason: ['store_unavailable', 'sign_in', 'already_active', 'preflight'], item_id: ['lifetime', 'monthly'],
        experiment_id: ['web_default_plan_v1'], variant_id: ['monthly', 'lifetime'],
        video_id: ['student_features'], video_variant: ['mobile', 'desktop'],
        video_action: ['play', 'pause', 'replay', 'mute', 'unmute', 'seek', 'close'],
        format: ['csv', 'json'], result: ['active', 'inactive'], source: ['board', 'students'] };
    // Explicit capture only. Never inspect text, inputs, hashes or referral URLs.
    const posthog = /* POSTHOG_CONFIG */ null;
    const visitorKey = KEY + ':visitor';
    const visitKey = KEY + ':visit';
    const page = /^\/students(\.html)?\/?$/.test(location.pathname) ? 'students'
        : /^\/account(\.html)?\/?$/.test(location.pathname) ? 'account' : 'board';
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
    const idleLimit = 30 * 60 * 1000;
    let viewed = false;
    let engaged = false;
    let timer;
    let visibleSince;
    let remaining = 10000;

    function randomId() {
        if (crypto.randomUUID) return crypto.randomUUID();
        // Some iOS web views lack randomUUID on custom schemes.
        const bytes = crypto.getRandomValues(new Uint8Array(16));
        bytes[6] = (bytes[6] & 15) | 64;
        bytes[8] = (bytes[8] & 63) | 128;
        const hex = Array.from(bytes, n => n.toString(16).padStart(2, '0')).join('');
        return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
    }

    function visit() {
        const [id, last] = (sessionStorage.getItem(visitKey) || '').split(':');
        const age = Date.now() - Number(last);
        return uuid.test(id) && age >= 0 && age < idleLimit ? id : null;
    }

    function send(event, fields, visitor, session) {
        const properties = {
            ...fields, platform: ios ? 'ios' : 'web', page,
            distinct_id: visitor, $session_id: session,
            $process_person_profile: false, $geoip_disable: true,
        };
        if (production) {
            // Only canonical routes, even on a student detail screen.
            properties.$host = location.hostname;
            properties.$pathname = page === 'board' ? '/' : '/' + page + '.html';
            properties.$current_url = 'https://' + location.hostname + properties.$pathname;
        }
        // Keep navigation clicks alive without sending cookies or the current URL.
        fetch(posthog.url, {
            method: 'POST', credentials: 'omit', referrerPolicy: 'no-referrer', keepalive: true,
            body: JSON.stringify({ api_key: posthog.token, event, properties, timestamp: new Date().toISOString() }),
        }).catch(() => {});
    }

    function capture(event, fields = {}) {
        if (!posthog || !enabled()) return;
        try {
            let visitor = localStorage.getItem(visitorKey);
            if (!uuid.test(visitor)) {
                visitor = randomId();
                localStorage.setItem(visitorKey, visitor);
            }
            const previous = visit();
            const session = previous || randomId();
            sessionStorage.setItem(visitKey, session + ':' + Date.now());
            if (!previous && event !== '$pageview') send('$pageview', {}, visitor, session);
            send(event, fields, visitor, session);
        } catch (_) { /* Analytics failures must never interrupt counting or checkout. */ }
    }

    function engage() {
        if (!enabled() || document.hidden) return;
        try { if (engaged && visit()) return; } catch (_) { return; }
        engaged = true;
        clearTimeout(timer);
        capture('visit_engaged');
    }

    function view() {
        if (!posthog || !enabled()) return;
        clearTimeout(timer);
        if (document.hidden) {
            if (visibleSince != null) remaining -= Date.now() - visibleSince;
            visibleSince = null;
            return;
        }
        try { if (!visit()) viewed = false; } catch (_) { return; }
        if (!viewed) {
            viewed = true;
            engaged = false;
            remaining = 10000;
            capture('$pageview');
        }
        visibleSince = Date.now();
        if (!engaged) timer = setTimeout(engage, remaining);
    }

    function resetVisit() {
        clearTimeout(timer);
        viewed = engaged = false;
        try { localStorage.removeItem(visitorKey); } catch (_) {}
        try { sessionStorage.removeItem(visitKey); } catch (_) {}
    }

    let disabled = false;
    let initialized = false;
    function enabled() {
        if ((!production && !ios) || disabled) return false;
        try { return localStorage.getItem(KEY) !== 'off'; } catch (_) { return false; }
    }
    function init() {
        if (!enabled()) return;
        if (posthog && !viewed) view();
        if (!production || initialized) return;
        initialized = true;
        window.dataLayer = window.dataLayer || [];
        window.gtag = function () { window.dataLayer.push(arguments); };
        window.gtag('consent', 'default', { analytics_storage: 'granted', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied' });
        window.gtag('js', new Date());
        const campaigns = {};
        const query = new URLSearchParams(location.search || '');
        for (const field of ['source', 'medium', 'name', 'id', 'content', 'term']) {
            const value = query.get('utm_' + (field === 'name' ? 'campaign' : field));
            if (value && /^[a-zA-Z0-9_. -]{1,100}$/.test(value)) campaigns['campaign_' + field] = value;
        }
        window.gtag('config', ID, {
            ...campaigns,
            allow_google_signals: false, allow_ad_personalization_signals: false,
            // Student-detail hashes and arbitrary query parameters are excluded.
            page_location: location.origin + location.pathname,
            page_title: location.pathname.includes('students') ? 'Students - Speech Count' : location.pathname.includes('account') ? 'Account - Speech Count' : 'Speech Count',
            page_referrer: document.referrer ? document.referrer.split(/[?#]/)[0] : '',
        });
        const script = document.createElement('script');
        script.async = true;
        script.src = 'https://www.googletagmanager.com/gtag/js?id=' + ID;
        document.head.appendChild(script);
    }
    function track(name, params = {}) {
        if (!enabled() || !events.has(name)) return;
        init();
        const safe = { platform: ios ? 'ios' : 'web' };
        for (const [key, allowed] of Object.entries(values)) {
            if (allowed.includes(params[key])) safe[key] = params[key];
        }
        capture(name, safe);
        if (production && name !== 'checkout_return') window.gtag('event', name, safe);
    }
    function setEnabled(value) {
        disabled = !value;
        try { localStorage.setItem(KEY, value ? 'on' : 'off'); } catch (_) { disabled = true; }
        updateConsent();
    }
    function updateConsent() {
        if (!enabled()) resetVisit();
        window['ga-disable-' + ID] = !enabled();
        if (initialized) window.gtag('consent', 'update', { analytics_storage: enabled() ? 'granted' : 'denied' });
        init();
    }
    if (posthog && (ios || production)) {
        document.addEventListener('visibilitychange', view);
        window.addEventListener('pageshow', (event) => {
            if (event.persisted) {
                viewed = engaged = false;
                view();
            }
        });
        document.addEventListener('click', (event) => {
            if (!event.isTrusted || !enabled()) return;
            if (event.target.closest('label')?.querySelector('#analytics-toggle')) return;
            engage();
            const link = event.target.closest('a, button');
            if (!link) return;
            if (link.matches('.tab')) {
                const path = link.getAttribute('href');
                const destination = { './index.html': 'board', './students.html': 'students', './account.html': 'account' }[path];
                if (destination) track('navigation_click', { destination });
            } else if (link.matches('#manage-subscription, #billing-banner-link')) track('manage_subscription_click');
            else if (link.matches('#account-signin, #paywall-signin-toggle')) track('sign_in_click');
            else if (link.matches('#restore-purchases')) track('restore_click');
            else if (link.matches('a[href="./students.html"]')) track('upgrade_click');
        }, true);
    }
    window.SpeechAnalytics = { track, enabled, setEnabled };
    init();
    window.addEventListener('storage', (event) => {
        if (event.key === KEY || event.key === null) {
            disabled = false;
            updateConsent();
        }
    });
})();
