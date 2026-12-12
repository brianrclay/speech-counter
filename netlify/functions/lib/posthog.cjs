// Only public ingestion credentials may be embedded in the static app.
module.exports = function posthogConfig(env) {
    const token = env.POSTHOG_PUBLIC_TOKEN;
    const region = env.POSTHOG_REGION;
    if (!token && !region) return null;
    if (!/^phc_[A-Za-z0-9_-]+$/.test(token) || !['us', 'eu'].includes(region)) {
        throw new Error('Set POSTHOG_PUBLIC_TOKEN (phc_…) and POSTHOG_REGION (us or eu) together');
    }
    return { token, url: 'https://' + region + '.i.posthog.com/i/v0/e/' };
};
