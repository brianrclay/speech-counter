// Copies the static site into www/, which is what Capacitor's webDir
// points at. There's no bundler here on purpose - this app is plain
// HTML/CSS/JS and stays that way; this script just assembles the same
// files Capacitor needs to hand to the native iOS/Android shells.
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const outDir = path.join(root, 'www');

const entries = ['index.html', 'students.html', 'account.html', 'demo.html', 'demo.js', 'student-history.js', 'privacy.html', 'support.html', 'terms.html', 'analytics.js', 'main.js', 'feature-video.js', 'students.js', 'account-page.js', 'sheet.js', 'store.js', 'billing.js', 'account.js', 'sync.js', 'swipe.js', 'css', 'assets'];

fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

for (const entry of entries) {
    const src = path.join(root, entry);
    if (!fs.existsSync(src)) continue;
    fs.cpSync(src, path.join(outDir, entry), { recursive: true });
}

require('./native-links.cjs').prepareNativeLinks(outDir);

console.log(`Built www/ from: ${entries.join(', ')}`);

// The source and unconfigured builds make no PostHog requests.
const token = process.env.POSTHOG_PUBLIC_TOKEN;
const region = process.env.POSTHOG_REGION;
if (token && !/^phc_[A-Za-z0-9_-]+$/.test(token)) throw Error('Use a public PostHog project token');
const config = token && ['us', 'eu'].includes(region) && { token, host: 'https://' + region + '.i.posthog.com' };
if (config) {
    fs.mkdirSync(path.join(outDir, 'vendor'), { recursive: true });
    fs.copyFileSync(path.join(root, 'node_modules/posthog-js/dist/array.no-external.js'), path.join(outDir, 'vendor/posthog.js'));
    const file = path.join(outDir, 'analytics.js');
    const source = fs.readFileSync(file, 'utf8');
    fs.writeFileSync(file, source.replace('/* POSTHOG_CONFIG */ null', JSON.stringify(config)));
} else if (process.env.NODE_ENV !== 'production') {
    console.warn('PostHog disabled. Set POSTHOG_PUBLIC_TOKEN and POSTHOG_REGION to include the SDK.');
}
