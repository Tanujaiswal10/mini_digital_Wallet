const { rateLimit } = require('express-rate-limit');

// Throttle by authenticated user ID when available, otherwise fall back to client IP
function getRateLimitKey(req) {
  if (req.user && req.user.id) {
    return `user:${req.user.id}`;
  }
  return `ip:${req.ip}`;
}

const perMinuteLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: Number(process.env.RATE_LIMIT_PER_MINUTE) || 60,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: getRateLimitKey,
  validate: { keyGeneratorIpFallback: false },
  message: {
    error: 'Too many requests. Please slow down and try again in a minute.'
  }
});

const perHourLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: Number(process.env.RATE_LIMIT_PER_HOUR) || 500,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: getRateLimitKey,
  validate: { keyGeneratorIpFallback: false },
  message: {
    error: 'Hourly API request limit reached. Please try again later.'
  }
});

module.exports = { perMinuteLimiter, perHourLimiter };
