const buckets = new Map();

// Small dependency-free limiter for the single-instance pilot deployment. It is
// deliberately conservative and should be replaced with a shared store (Redis,
// etc.) before running multiple backend instances.
export const createRateLimiter = ({ windowMs, max, message, keyGenerator }) => (req, res, next) => {
    const now = Date.now();
    const identity = keyGenerator?.(req) || "global";
    const key = `${req.ip || req.socket.remoteAddress || "unknown"}:${req.path}:${identity}`;
    if (buckets.size > 10000) {
        for (const [bucketKey, value] of buckets) {
            if (value.resetAt <= now) buckets.delete(bucketKey);
        }
    }
    const current = buckets.get(key);
    const bucket = !current || now >= current.resetAt
        ? { count: 0, resetAt: now + windowMs }
        : current;
    bucket.count += 1;
    buckets.set(key, bucket);

    res.setHeader("X-RateLimit-Limit", String(max));
    res.setHeader("X-RateLimit-Remaining", String(Math.max(0, max - bucket.count)));

    if (bucket.count > max) {
        res.setHeader("Retry-After", String(Math.ceil((bucket.resetAt - now) / 1000)));
        return res.status(429).json({ message });
    }
    return next();
};

export const clearRateLimitBuckets = () => buckets.clear();
