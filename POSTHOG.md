# Speech Count analytics

## Turn on collection

1. Use a dedicated Speech Count project. In the Netlify production environment set
   `POSTHOG_PUBLIC_TOKEN` (public project token starting with `phc_`) and
   `POSTHOG_REGION` (`us` or `eu`) for **Builds and Functions**. Never use a personal API key.
   Set the same two variables in the iOS release build environment before
   `npm run build && npx cap copy ios`. Archive the resulting app in Xcode.
   Use a separate test project for development iOS builds.
2. Set a high-entropy random `REVENUECAT_WEBHOOK_SECRET` for production **Functions only**.
   Deploy the site including the revised policies and the function. Configure a
   RevenueCat production webhook for Speech Count's App Store and web apps at
   `https://speechcount.com/api/revenuecat` with Authorization set to
   `Bearer <the same secret>`. Restrict this webhook to this app's products.
   Keep the secret out of source control and the app. Test notifications return
   204 without adding events. Check production delivery history for failed requests.
3. Confirm one page view on each of Board, Students and Account in both builds.
   Test the Account toggle, returning from background, dismissing sign-in, and cancelling checkout.
   Compare a real production transaction and cancellation against RevenueCat using event
   time, platform and event type. Confirm resending the same notification leaves
   the distinct event count unchanged. Do not buy or cancel a real plan solely for QA.

Without the public configuration, PostHog client capture is off. The web client runs
only on HTTPS speechcount.com and www.speechcount.com. Native capture requires the
Capacitor iOS bridge at capacitor://localhost. Google Analytics remains web-only.
No automatic DOM collection, session recording, student hashes, campaign values,
login identities or error text are sent to PostHog. Usage is best effort, so offline
devices, blockers and opt-outs reduce coverage. No historical backfill is performed.

## Dashboard definitions

Use **platform** (web or ios) and **page** (board, students or account) on device events.
Use a funnel within one visit for paywall_view → paywall_cta_click → begin_checkout
→ checkout_return with result=active on the last step. Use the first three steps for
the web plan experiment, grouping by variant_id. Compare placement (inline, sticky,
video) on clicks. The video-specific events describe a subset of select_plan and
paywall_cta_click. Do not add them to the general totals. Board activation is the
first board_count per document, regardless of how many trials follow.

- checkout_blocked identifies sign_in, store_unavailable, preflight or already_active.
  A sign-in prompt can still lead to checkout. checkout_sign_in_dismiss counts its dismissal.
- checkout_cancel means the store checkout was dismissed. checkout_error means the
  store reported an error. A manage_subscription_click only opens billing settings.
- checkout_return measures access after the store responds. Restores, prior access
  and renewals are separate. Use server events for sales. There is deliberately
  no customer-level join from usage to billing, so exclude source=revenuecat
  from user counts and retention reports.

### Bounce rate by platform

A visit is a browser tab or app session with a 30-minute inactivity cutoff.
Count a bounce after one screen view without a recorded interaction or ten seconds
of visible time. The first trusted click also emits visit_engaged. This definition
uses app events and does not require an unload request. Exclude unfinished sessions.
Use this SQL insight as a starting point and verify it against the project's event data.

```sql
SELECT platform, count() AS visits,
       countIf(views = 1 AND actions = 0) AS bounces,
       round(100.0 * countIf(views = 1 AND actions = 0) / count(), 2) AS bounce_pct
FROM (
    SELECT properties.platform AS platform, properties.$session_id AS visit_id,
           countIf(event = '$pageview') AS views,
           countIf(event != '$pageview') AS actions
    FROM events
    WHERE timestamp >= now() - INTERVAL 31 DAY
      AND properties.$session_id IS NOT NULL AND properties.page IN ('board', 'students', 'account')
    GROUP BY platform, visit_id
    HAVING views > 0 AND min(timestamp) >= now() - INTERVAL 30 DAY
       AND max(timestamp) < now() - INTERVAL 30 MINUTE
)
GROUP BY platform
```

### Purchases and subscription changes

Count distinct notifications, never unique customers. The webhook creates a stable
event UUID for retries and a different anonymous ID for each notification. It ignores
sandbox and promotional events. The mapping assumes the current two offers, monthly
and non-renewing lifetime. Review it before adding other products.

```sql
SELECT toDate(timestamp) AS day, properties.platform AS platform, event,
       count(DISTINCT properties.billing_event_id) AS notifications
FROM events
WHERE properties.source = 'revenuecat' AND timestamp >= now() - INTERVAL 30 DAY
GROUP BY day, platform, event
ORDER BY day DESC, platform, event
```

Purchase includes initial purchases, lifetime sales and trial conversions.
Subscription renewals are separate. Only UNSUBSCRIBE cancellations without a
negative price count as subscription_cancelled. Negative-price cancellations
are purchase_refunded. Other reasons go to billing_cancellation. Expiration,
uncancellation and billing issues have their own events. Use RevenueCat for
financial reconciliation, including refunds without an explicit negative price.
Do not sum amount_usd across lifecycle events.

## Local verification

Run `node --test tests/* scripts/check-analytics.cjs`, `node scripts/check-plan-experiment.cjs`,
`node scripts/checks.cjs` and `npm run build`. The automated tests use intercepted
requests and simulated store results. They cannot verify live ingestion or App Store delivery.
