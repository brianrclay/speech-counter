// Allowlisted interaction data only. Only PostHog receives the pseudonymous Support ID.
(() => {
    'use strict';
    const ID = 'G-QPE28RCTSV';
    const KEY = 'speech-counter:analytics';
    const production = location.protocol === 'https:' && ['speechcount.com', 'www.speechcount.com'].includes(location.hostname);
    const ios = location.protocol === 'capacitor:' && location.hostname === 'localhost'
        && window.Capacitor?.isNativePlatform?.() && window.Capacitor.getPlatform() === 'ios';
    const events = new Set(['app_open', 'pro_link_click', 'sign_in_view', 'sign_in_cancel', 'sign_in_complete',
        'sign_in_error', 'code_request', 'code_sent', 'plans_error', 'demo_view', 'demo_export', 'demo_cta_click',
        'checkout_complete', 'checkout_pending', 'navigation_click', 'manage_subscription_click', 'restore_click', 'upgrade_click', 'sign_in_click',
        'checkout_blocked', 'board_add', 'board_remove', 'board_clear', 'board_count', 'board_undo',
        'student_create', 'student_rename', 'student_delete', 'student_view', 'students_sort',
        'session_save', 'sync_complete', 'sync_error', 'session_edit', 'session_delete', 'export_data', 'paywall_view', 'paywall_cta_click', 'select_plan',
        'begin_checkout', 'checkout_cancel', 'checkout_error',
        'video_open', 'video_control', 'video_cta_click', 'video_plan_select', 'video_dismiss',
        'restore_purchases', 'redeem_code', 'sign_in', 'sign_out']);
    const values = { stage: ['initialization', 'identity', 'payment', 'email', 'code'],
        destination: ['board', 'students', 'account'], placement: ['inline', 'sticky', 'video'],
        reason: ['store_unavailable', 'sign_in', 'already_active', 'preflight'], item_id: ['lifetime', 'monthly'],
        experiment_id: ['web_default_plan_v1'], variant_id: ['monthly', 'lifetime'],
        video_id: ['student_features'], video_variant: ['mobile', 'desktop'],
        video_action: ['play', 'pause', 'replay', 'mute', 'unmute', 'seek', 'close'],
        format: ['csv', 'json'], result: ['active', 'inactive'], source: ['board', 'students'] };
    // Explicit capture only. Never inspect text, inputs, hashes or referral URLs.
    const posthog = /* POSTHOG_CONFIG */ null;
    const route = location.pathname.includes('students') ? 'students'
        : location.pathname.includes('account') ? 'account' : location.pathname.includes('demo') ? 'demo' : 'board';
    const path = route === 'board' ? '/' : '/' + route + '.html';
    const page = 'https://speechcount.com' + path;
    const platform = () => ios ? 'ios' : 'web';
    let trafficAllowed = posthog ? null : true;
    let generation = 0;
    let viewed = false;
    let engaged = false;
    let timer;
    let visibleSince;
    let remaining = 10000;
    const waiting = [];
    const pending = [];
    let sdkLoading = false;
    let sdk = null;
    let identified = null;
    let disabled = false;
    let initialized = false;
    function optedIn() {
        if ((!production && !ios) || disabled) return false;
        try { return localStorage.getItem(KEY) !== 'off'; } catch (_) { return false; }
    }
    function enabled() { return optedIn() && trafficAllowed === true; }
    function initGA() {
        if (!enabled()) return;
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
    function sanitize(event) {
        if (!event || !enabled() || (!events.has(event.event) && !['$identify', '$pageview', '$pageleave', 'visit_engaged'].includes(event.event))) return null;
        const input = event.properties || {};
        // PostHog requires its public project token on every event. This is
        // the publishable ingestion key, never an account/session credential.
        const safe = { token: posthog.token, platform: platform(), page: route, environment: 'production', instrumentation_version: 'posthog_v1',
            measurement_revision: '20261212', $current_url: page,
            $pathname: path, $host: 'speechcount.com', $ip: null, $geoip_disable: true };
        for (const [key, allowed] of Object.entries(values)) {
            if (allowed.includes(input[key])) safe[key] = input[key];
        }
        // Preserve SDK identity/session plumbing; discard all automatic URL,
        // referrer, profile, form, browser-history, and arbitrary properties.
        for (const key of ['distinct_id', '$anon_distinct_id', '$device_id', '$session_id', '$window_id', '$lib', '$lib_version', '$is_identified', '$process_person_profile']) {
            if (input[key] !== undefined) safe[key] = input[key];
        }
        event.properties = safe;
        // The SDK can also attach profile/initial-URL properties outside
        // properties. Keep those out of our explicit, data-minimal events.
        delete event.$set;
        delete event.$set_once;
        delete event.$unset;
        return event;
    }
    function syncIdentity() {
        if (!sdk || !enabled()) return;
        const id = window.SpeechStore?.session.get()?.userId;
        const next = typeof id === 'string' && /^u_[a-f0-9]{32}$/.test(id) ? id : null;
        // A full page load can restore an identified SDK even after logout in a different tab.
        const previous = sdk.get_distinct_id();
        if (previous === next) {
            identified = next;
            return;
        }
        if (!next && !identified && !/^u_[a-f0-9]{32}$/.test(previous)) return;
        if (identified || (/^u_[a-f0-9]{32}$/.test(previous) && previous !== next)) sdk.reset();
        identified = next;
        if (next) sdk.identify(next);
    }
    function posthogCall(method, ...args) {
        if (!posthog || !enabled()) return;
        if (sdk) {
            try {
                syncIdentity();
                sdk[method](...args);
            } catch (_) { /* Keep SDK failures out of checkout and tallying. */ }
        } else {
            if (pending.length < 100) pending.push([method, args]);
            initPostHog();
        }
    }
    function initPostHog() {
        if (!posthog || !enabled() || sdkLoading || sdk) return;
        sdkLoading = true;
        const script = document.createElement('script');
        script.async = true;
        script.src = './vendor/posthog.js';
        script.onerror = () => { sdkLoading = false; pending.length = 0; };
        script.onload = () => {
            sdkLoading = false;
            if (!enabled() || !window.posthog) { pending.length = 0; return; }
            sdk = window.posthog.init(posthog.token, {
                api_host: posthog.host,
                persistence: 'localStorage', person_profiles: 'identified_only',
                autocapture: false, capture_pageview: false, capture_pageleave: true,
                capture_dead_clicks: false, capture_heatmaps: false, capture_performance: { web_vitals: false },
                capture_exceptions: false, disable_session_recording: true,
                enable_recording_console_log: false, disable_surveys: true,
                disable_external_dependency_loading: true, advanced_disable_flags: true,
                ip: false, before_send: sanitize,
                save_campaign_params: false, save_referrer: false,
                opt_out_capturing_persistence_type: 'localStorage',
                loaded: (client) => {
                    sdk = client;
                    if (enabled() && client.has_opted_out_capturing()) client.opt_in_capturing();
                    syncIdentity();
                    while (pending.length && enabled()) {
                        const [method, args] = pending.shift();
                        client[method](...args);
                    }
                },
            });
        };
        document.head.appendChild(script);
    }
    function track(name, params = {}) {
        if (!optedIn() || !events.has(name)) return;
        const safe = { platform: platform() };
        for (const [key, allowed] of Object.entries(values)) {
            if (allowed.includes(params[key])) safe[key] = params[key];
        }
        if (trafficAllowed === null) {
            if (waiting.length < 100) waiting.push([name, safe]);
            return;
        }
        if (!enabled()) return;
        initGA();
        if (production && !['app_open', 'checkout_complete', 'checkout_pending'].includes(name)) {
            window.gtag('event', name, safe);
        }
        posthogCall('capture', name, safe);
    }

    function engage() {
        if (engaged || !enabled() || document.hidden) return;
        clearTimeout(timer);
        engaged = true;
        posthogCall('capture', 'visit_engaged');
    }
    function view() {
        clearTimeout(timer);
        if (!posthog || !enabled()) return;
        if (document.hidden) {
            if (visibleSince != null) remaining -= Date.now() - visibleSince;
            visibleSince = null;
            return;
        }
        if (!viewed) {
            viewed = true;
            engaged = false;
            remaining = 10000;
            posthogCall('capture', '$pageview');
            track('app_open');
        }
        visibleSince = Date.now();
        if (!engaged) timer = setTimeout(engage, remaining);
    }
    function updateConsent() {
        window['ga-disable-' + ID] = !enabled();
        if (initialized) window.gtag('consent', 'update', { analytics_storage: enabled() ? 'granted' : 'denied' });
        if (!enabled()) {
            clearTimeout(timer);
            viewed = false;
            pending.length = waiting.length = 0;
            if (sdk) {
                sdk.reset();
                sdk.opt_out_capturing();
                identified = null;
            }
            return;
        }
        initGA();
        if (sdk?.has_opted_out_capturing()) sdk.opt_in_capturing();
        syncIdentity();
        view();
        while (waiting.length) track(...waiting.shift());
    }
    // Match the live app's traffic policy. A failed check must never enable analytics.
    async function checkTrafficPolicy() {
        const current = ++generation;
        if (!posthog || !optedIn()) {
            updateConsent();
            return;
        }
        trafficAllowed = null;
        try {
            const userId = window.SpeechStore?.session.get()?.userId || null;
            const response = await fetch('https://speechcount.com/api/analytics-policy', {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ userId }), credentials: 'omit', cache: 'no-store',
                signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(8000) : undefined,
            });
            const policy = response.ok && await response.json();
            if (generation !== current) return;
            trafficAllowed = policy.enabled === true;
        } catch (_) {
            if (generation !== current) return;
            trafficAllowed = false;
        }
        updateConsent();
    }
    function setEnabled(value) {
        disabled = !value;
        try { localStorage.setItem(KEY, value ? 'on' : 'off'); } catch (_) { disabled = true; }
        checkTrafficPolicy();
    }
    window.SpeechAnalytics = { track, enabled, setEnabled };
    if (!posthog) initGA();
    if (posthog && (ios || production)) {
        window.addEventListener('speech:session', checkTrafficPolicy);
        document.addEventListener('DOMContentLoaded', () => {
            Promise.resolve(window.SpeechStore?.ready()).then(checkTrafficPolicy).catch(() => {});
        });
        document.addEventListener('visibilitychange', view);
        window.addEventListener('pageshow', (event) => {
            if (event.persisted && enabled()) {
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
                const path = new URL(link.href, location.origin).pathname;
                const destination = { '/': 'board', '/index.html': 'board', '/students.html': 'students', '/students': 'students', '/account.html': 'account', '/account': 'account' }[path];
                if (destination) track('navigation_click', { destination });
            } else if (link.matches('#manage-subscription, #billing-banner-link')) track('manage_subscription_click');
            else if (link.matches('#account-signin, #paywall-signin-toggle')) track('sign_in_click');
            else if (link.matches('#restore-purchases')) track('restore_click');
            else if (route === 'account' && link.matches('a[href="./students.html"], a[href="/students"]')) track('upgrade_click');
        }, true);
    }
    window.addEventListener('storage', (event) => {
        if (event.key === KEY || event.key === null) {
            disabled = false;
            checkTrafficPolicy();
        }
    });
})();
