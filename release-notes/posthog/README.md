# Speech Count release patch

This is a source patch for the manually released frontend, separate from the changes on the GitHub branch based on master. Apply only one version. Do not deploy the old repository in place of the locked Netlify release.

## Scope

The reference frontend comes from brianrclay/speech-counter commit 3907168, before the experimental post-Clear prompt. It includes the existing demo and student history. The test baseline also uses the billing script from the December 1 release, its analytics script version on Account, and the published privacy and terms pages. The original production backend and native release projects were unavailable. The patch does not change the backend, checkout pricing, RevenueCat integration, project token or traffic exclusions.

The changes add explicit page views, exits, ten seconds of foreground engagement or a trusted click, and purchase placement for inline, sticky and video buttons. They distinguish blocked purchases, dismissal, errors and restored access. Board counting records only the first tally per board load. Use distinct sessions for comparisons across releases. The patch also updates the privacy policy, cancellation directions and iOS privacy manifest.

## Find the production source on the release Mac

Run `bash find-release.sh` from this directory for a read-only Spotlight search. For unindexed folders, run `bash find-release.sh /path/to/projects`. The script looks for the Speech Count app ID and the backup function, then checks patch compatibility. No output means it found no candidates in the selected folders. It never applies the patch or publishes anything.

Confirm the project against the current Netlify release. The December 1 deploy `6b0f0b69935dcd5a30519761` included seven functions, a daily `database-backup` schedule of `15 9 * * *` UTC, one edge function, one redirect and two header rules. Check all handlers, routes and database configuration against the live version. File presence alone cannot establish equivalence. Preserve any local work and keep private files out of Git.

## Apply to the current release checkout

Use a clean branch of the actual release checkout. Put speech-count-release.patch in its root. Run the following commands there. A failed check indicates a source mismatch. Reconcile the conflicting file before applying.

```sh
git apply --check speech-count-release.patch
git apply speech-count-release.patch
git diff --check
npm ci
npm run build
node scripts/check-analytics.cjs
node scripts/check-billing.cjs
node scripts/check-purchase-ui.cjs
node scripts/check-plan-experiment.cjs
node scripts/check-native-navigation.cjs www
```

The optional SDK tests in tests/release.test.cjs require jsdom 26 and the app's existing posthog-js 1.435.6. Copy the test into the tests directory and run `node --test tests/release.test.cjs`. The tests intercept requests. The seven tests passed using the release frontend with simulated iOS storage and bridge behavior.

## Release checks

- Compare a protected preview with production before publishing. Preserve the existing deployment lock, database and backup schedule. Do not publish this directory as a site. After publishing, check that the production pages reference `analytics.js?v=20261212` and that Netlify still lists the seven functions, edge protection and scheduled backup.
- On the Mac, copy the verified web build with `npx cap copy ios` and run `node scripts/check-native-navigation.cjs ios/App/App/public`. Confirm the release version and next build number in App Store Connect before signing with Xcode.
- Check the legal effective dates against the intended rollout and review linked interaction and device ID disclosures in App Store Connect.
- Keep the established RevenueCat integration. Do not create a second webhook or count checkout_complete as a confirmed purchase.
- On a real iOS device and the web, confirm one app_open and one $pageview per visible screen load. Verify $pageleave on navigation, sign-in, opt-out, returning from background, and the manage-subscription link. Inspect measurement_revision 20261212 after rollout.
- Compare sales to the existing dashboard at https://us.posthog.com/project/640603/dashboard/2160089. Check RevenueCat delivery independently for a naturally occurring cancellation. No live charge or cancellation was made as part of these tests.
