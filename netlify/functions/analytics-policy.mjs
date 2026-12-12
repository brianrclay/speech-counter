import { endpoint, json } from './lib/common.mjs';

export const config = { path: '/api/analytics-policy' };

// Same contract as the deployed policy. No client-supplied IP or analytics payload.
function excluded(key, value) {
    return Boolean(value) && (process.env[key] || '').split(',').some(item => item.trim() === value);
}

export default endpoint(async (req, context) => {
    const body = await req.json().catch(() => null);
    if (!body || (body.userId != null && !/^u_[a-f0-9]{32}$/.test(body.userId))) {
        return json(req, 400, { enabled: false });
    }
    const enabled = !excluded('ANALYTICS_EXCLUDED_IPS', context.ip)
        && !excluded('ANALYTICS_EXCLUDED_USER_IDS', body.userId);
    return json(req, 200, { enabled });
});
