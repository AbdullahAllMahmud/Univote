/**
 * Simple in-memory sliding-window rate limiter middleware.
 */
function createRateLimiter({ windowMs = 15 * 60 * 1000, max = 20, message = 'Too many requests. Please try again later.' } = {}) {
    const hits = new Map();

    // Periodically prune expired entries to prevent unbounded memory growth
    const cleanup = setInterval(() => {
        const cutoff = Date.now() - windowMs;
        for (const [key, timestamps] of hits.entries()) {
            const recent = timestamps.filter((ts) => ts > cutoff);
            if (recent.length === 0) hits.delete(key);
            else hits.set(key, recent);
        }
    }, Math.min(windowMs, 5 * 60 * 1000));
    if (cleanup.unref) cleanup.unref();

    return (req, res, next) => {
        const key = `${req.ip || req.socket?.remoteAddress || 'unknown'}:${req.baseUrl}${req.path}`;
        const now = Date.now();
        const cutoff = now - windowMs;
        const recent = (hits.get(key) || []).filter((ts) => ts > cutoff);

        if (recent.length >= max) {
            return res.status(429).json({ message });
        }

        recent.push(now);
        hits.set(key, recent);
        return next();
    };
}

module.exports = { createRateLimiter };
