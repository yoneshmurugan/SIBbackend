const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

export function escapeRegex(str) {
  return String(str ?? "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function cleanSearchString(input, maxLen = 64) {
  if (typeof input !== "string") return "";
  return input.trim().slice(0, maxLen);
}

export function toSafeNumber(value) {
  if (value === null || value === undefined) return 0;
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  if (typeof value === "string") {
    const parsed = parseFloat(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  if (typeof value === "object") {
    if (value.$numberDecimal !== undefined) {
      const parsed = parseFloat(String(value.$numberDecimal));
      return Number.isFinite(parsed) ? parsed : 0;
    }
    if (typeof value.toString === "function") {
      const str = value.toString();
      if (str && str !== "[object Object]") {
        const parsed = parseFloat(str);
        return Number.isFinite(parsed) ? parsed : 0;
      }
    }
  }
  return 0;
}

export function sendSafeError(res, err, fallbackMessage = "Internal Server Error") {
  const isProd = process.env.NODE_ENV === "production";
  if (err?.name === "CastError") {
    return res.status(400).json({ error: "Invalid identifier or value format" });
  }
  if (err?.name === "ValidationError") {
    const msg = isProd ? "Validation failed" : (err.message || "Validation failed");
    return res.status(400).json({ error: msg });
  }
  if (err?.code === 11000) {
    return res.status(409).json({ error: "A record with this value already exists" });
  }
  const status = Number.isInteger(err?.status) && err.status >= 400 && err.status < 600
    ? err.status
    : 500;
  if (status >= 500) {
    console.error("Server error:", err?.message || err);
    return res.status(status).json({ error: isProd ? fallbackMessage : (err?.message || fallbackMessage) });
  }
  return res.status(status).json({ error: err?.message || fallbackMessage });
}

export function getIstParts(dateInput = new Date()) {
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(d.getTime())) return null;
  const shifted = new Date(d.getTime() + IST_OFFSET_MS);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth(), // 0-11
    month1: shifted.getUTCMonth() + 1, // 1-12
    day: shifted.getUTCDate(),
    hours: shifted.getUTCHours(),
    minutes: shifted.getUTCMinutes(),
  };
}

export function getIstStartOfDay(dateInput = new Date()) {
  const parts = getIstParts(dateInput);
  if (!parts) return null;
  return new Date(Date.UTC(parts.year, parts.month, parts.day, 0, 0, 0, 0) - IST_OFFSET_MS);
}

export function subtractMonthsClamped(dateInput, months) {
  const d = dateInput instanceof Date ? new Date(dateInput.getTime()) : new Date(dateInput);
  if (Number.isNaN(d.getTime())) return null;
  const targetDay = d.getUTCDate();
  const res = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - months, 1, d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds(), d.getUTCMilliseconds()));
  const lastDay = new Date(Date.UTC(res.getUTCFullYear(), res.getUTCMonth() + 1, 0)).getUTCDate();
  res.setUTCDate(Math.min(targetDay, lastDay));
  return res;
}

export function parseTimeToMinutes(timeStr) {
  if (typeof timeStr !== "string") return null;
  const match = timeStr.trim().match(/^(\d{1,2}):(\d{2})(?:\s*(AM|PM))?$/i);
  if (!match) return null;
  let hours = parseInt(match[1], 10);
  const minutes = parseInt(match[2], 10);
  const meridiem = match[3] ? match[3].toUpperCase() : null;
  if (minutes < 0 || minutes > 59) return null;
  if (meridiem) {
    if (hours < 1 || hours > 12) return null;
    if (meridiem === "PM" && hours < 12) hours += 12;
    if (meridiem === "AM" && hours === 12) hours = 0;
  } else if (hours < 0 || hours > 23) {
    return null;
  }
  return hours * 60 + minutes;
}

export function securityHeaders(_req, res, next) {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
  res.setHeader("Permissions-Policy", "geolocation=(), microphone=(), camera=()");
  if (process.env.NODE_ENV === "production") {
    res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  }
  next();
}

export function createRateLimiter({ windowMs = 60_000, max = 30, keyPrefix = "rl", maxKeys = 2000 } = {}) {
  const buckets = new Map();
  return (req, res, next) => {
    const now = Date.now();
    const rawIp = req.ip || req.headers["x-forwarded-for"]?.split(",")[0]?.trim() || req.socket?.remoteAddress || "unknown";
    const key = `${keyPrefix}:${rawIp}`;

    let entry = buckets.get(key);
    if (!entry || now > entry.resetAt) {
      if (!entry && buckets.size >= maxKeys) {
        for (const [k, v] of buckets) {
          if (now > v.resetAt) buckets.delete(k);
        }
        if (buckets.size >= maxKeys) {
          const oldest = buckets.keys().next().value;
          if (oldest !== undefined) buckets.delete(oldest);
        }
      }
      entry = { count: 0, resetAt: now + windowMs };
      buckets.set(key, entry);
    }

    entry.count += 1;
    if (entry.count > max) {
      const retryAfter = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
      res.setHeader("Retry-After", String(retryAfter));
      return res.status(429).json({ error: "Too many requests. Please try again later." });
    }
    return next();
  };
}
