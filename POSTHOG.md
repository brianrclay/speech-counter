# Speech Count analytics

## Release context

[Core & Experiments](https://us.posthog.com/project/640603/dashboard/2160089)
uses the existing US PostHog project. Its RevenueCat integration already sends
billing events. Keep that single feed. The app never emits a sale.

## Release baseline

For the December 1 manual deployment, use the [release patch and checkout finder](release-notes/posthog/README.md)
with the original production checkout. Applying both implementations would duplicate changes.

This branch includes the demo, shared history, billing and sign-in flows from
[the repository’s reviewed frontend](https://github.com/brianrclay/speech-counter/commit/3907168).
It preserves the Lifetime promo-code field from the live checkout. It excludes the
post-Clear prompt and the review build's mock services.

On December 12, 2026 Netlify served locked manual deploy `6b0f0b69935dcd5a30519761`
without a Git SHA. Its `database-backup` function was absent from the repository's
published history. Preserve the live backend and reconcile its data storage and
backup functions before replacing the deployment. The GitHub project includes
the Capacitor iOS shell. Confirm the signing and release version locally and
review App Store Connect privacy answers for linked product interactions and
device identifiers because the app can associate them with a Support ID.

## Build and verify

1. Set `POSTHOG_PUBLIC_TOKEN` to the existing publishable project token
   and `POSTHOG_REGION=us` in the build environment for both web and iOS.
   Never put a personal API key in the app. The build reads process environment
   variables. Without the token it omits the SDK and preserves web GA.
2. Preserve the production `/api/analytics-policy` service and existing exclusions.
   The compatible implementation in this checkout uses comma-separated
   `ANALYTICS_EXCLUDED_IPS` and `ANALYTICS_EXCLUDED_USER_IDS` in the Functions
   environment. Verify the release service's configuration before any replacement.
   These lists stay on the server. Policy failures suppress tracking.
3. Run `npm ci`, `npm test` and `npm run build`. For iOS run `npx cap copy ios` after the configured
   build. Use a separate analytics project for test builds.
4. Check a physical device and the production web release after rollout. Verify
   one app_open and one $pageview per screen load, a $pageleave on navigation,
   the Account opt-out, and sign-in and sign-out across screens. Test a single
   inline, sticky and video purchase attempt. Check real billing activity in
   RevenueCat against the dashboard. Never purchase or cancel a live plan for QA.

## Interpreting the dashboard

The added tables default to 28 days and respect dashboard date filters.
They preserve the existing owner and test exclusions. Client events use
platform (web or ios), page and instrumentation_version=posthog_v1.

- **Purchase clicks** counts paywall_cta_click once per button activation.
  Video clicks are a subset of that total. Repeated clicks can exceed the
  number of visits. The columns count visits independently by page.
  A sign-in retry does not trigger another click.
- **Interruptions** distinguishes closing the sign-in sheet, dismissing store
  checkout, errors and pending access. Opening subscription settings does
  not demonstrate a cancellation. Zero recorded events can reflect missing
  instrumentation.
- **RevenueCat** counts distinct billing notifications by store, using insert_id
  and falling back to the event UUID. Paid starts and lifetime purchases are
  sales. Renewals are separate. Gross adds positive sales and renewal revenue
  before fees. Voluntary cancellations require UNSUBSCRIBE. Expiration and
  negative adjustments are separate. Reconcile refunds and net proceeds with
  the provider.
- **Paid sales missing app confirmation** looks for checkout_complete with
  the same pseudonymous Support ID within an hour of a sale, in the selected
  date window. This check cannot prove why an event was missed. Never infer
  lost revenue from a missing app event.
- **Estimated bounce rate** uses visits with exactly one app_open and no
  measured action, after 30 minutes of inactivity. Automatic paywall views,
  page views and page exits are excluded from actions. Historical versions
  did not report visible time. This branch adds visit_engaged after ten visible
  seconds or a trusted click. Expect the estimate to change during rollout.
- **Board use** measures the first tally per board load in this version.
  Earlier versions recorded each tap. Compare unique users or sessions across
  releases, never raw board_count volume.

The privacy notice describes Support ID linkage and separate billing reporting.
The SDK strips automatic URLs, profile properties and arbitrary input. Screen
recording, automatic form capture and automatic click capture stay disabled.
See [PostHog sessions](https://posthog.com/docs/data/sessions) and
[the capture API](https://posthog.com/docs/api/capture).
