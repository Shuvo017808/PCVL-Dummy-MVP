import rateLimit from 'express-rate-limit';

export function createRateLimiters(config = {}) {
  const windowMs = Number(config.windowMs || process.env.RATE_LIMIT_WINDOW_MS || 60_000);
  const authMax = Number(config.authMax || process.env.AUTH_RATE_LIMIT_MAX || 30);
  const paymentMax = Number(config.paymentMax || process.env.PAYMENT_RATE_LIMIT_MAX || 15);
  const shareMax = Number(config.shareMax || process.env.SHARE_RATE_LIMIT_MAX || 60);

  const handler = (_req, res) => {
    res.status(429).json({ error: 'Too many requests. Please wait a moment and try again.' });
  };

  return {
    authLimiter: rateLimit({
      windowMs,
      max: authMax,
      standardHeaders: true,
      legacyHeaders: false,
      handler
    }),
    paymentInitiateLimiter: rateLimit({
      windowMs,
      max: paymentMax,
      standardHeaders: true,
      legacyHeaders: false,
      handler
    }),
    shareReadLimiter: rateLimit({
      windowMs,
      max: shareMax,
      standardHeaders: true,
      legacyHeaders: false,
      handler
    })
  };
}
