// Shared-secret guard for bot-only routes (backend <-> wa-bot trust boundary)
// BOT_API_KEY is read lazily (at request time) because dotenv runs after ESM imports
import { timingSafeEqual } from 'crypto';

export function botApiKeyMiddleware(req, res, next) {
  const BOT_API_KEY = process.env.BOT_API_KEY;
  // Fail closed if key not configured
  if (!BOT_API_KEY) {
    console.error('[AUTH] BOT_API_KEY not set — bot routes disabled');
    return res.status(503).json({ error: 'Bot API tidak terkonfigurasi' });
  }
  // Bandingkan secara konstan-waktu (sama pola dengan `sameWa` di routes/bot.js).
  // timingSafeEqual melempar bila panjang buffer berbeda, jadi cek panjang dulu.
  const provided = req.headers['x-api-key'] || '';
  const a = Buffer.from(provided);
  const b = Buffer.from(BOT_API_KEY);
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    return res.status(401).json({ error: 'API key tidak valid' });
  }
  next();
}
