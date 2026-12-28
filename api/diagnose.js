import crypto from "crypto";

const rateMap = new Map();
const MAX_PER_MIN = 5;
const MAX_PER_DAY = Number(process.env.DAILY_LIMIT || 10);
const MAX_BYTES = 10 * 1024 * 1024;
const ALLOWED_TYPES = ["image/jpeg", "image/jpg", "image/png", "image/webp"];

function getIp(req) {
  const fwd = req.headers["x-forwarded-for"];
  if (fwd) return (Array.isArray(fwd) ? fwd[0] : fwd.split(",")[0]).trim();
  return req.socket?.remoteAddress || "unknown";
}

function checkLimit(ip) {
  const now = Date.now();
  const day = new Date().getUTCDate();
  let rec = rateMap.get(ip);
  if (!rec || rec.day !== day) rec = { ts: [], count: 0, day };
  rec.ts = rec.ts.filter((t) => now - t < 60_000);
  if (rec.ts.length >= MAX_PER_MIN) {
    return { ok: false, msg: "Too many scans per minute. Please wait a few seconds." };
  }
  if (rec.count >= MAX_PER_DAY) {
    return { ok: false, msg: `Daily limit of ${MAX_PER_DAY} scans reached. Come back tomorrow.` };
  }
  rec.ts.push(now);
  rec.count += 1;
  rateMap.set(ip, rec);
  return { ok: true, remaining: MAX_PER_DAY - rec.count };
}

function buildFallbackReport(symptoms, note) {
  const list = symptoms.length ? symptoms : ["General stress"];
  return `Plant Name: Unspecified Garden / Houseplant
Health Status: Needs Attention (${list.join(", ")})
Severity: Medium
Visible Symptoms: Reported ${list.join(", ")}${note ? ` — "${note}"` : ""}.
Organic Treatment & Home Remedies:
1. Isolate the plant briefly if pests or fungal spots are visible.
2. Trim dead or heavily affected leaves with clean scissors.
3. Spray a mild neem oil solution (5 ml neem oil + 2 drops mild liquid soap in 1 L water) in the evening.
4. Check soil drainage and avoid letting roots sit in standing water.
Care Schedule:
- Watering: Water only when the top 2–3 cm of soil feels dry.
- Sunlight: Bright indirect light (avoid harsh midday sun during recovery).
- Soil: Well-draining potting mix with compost or perlite.`;
}

export default async function handler(req, res) {
  if (req.method === "GET") {
    const ip = getIp(req);
    const day = new Date().getUTCDate();
    const rec = rateMap.get(ip);
    const used = rec && rec.day === day ? rec.count : 0;
    return res.status(200).json({
      ok: true,
      dailyLimit: MAX_PER_DAY,
      used,
      remaining: Math.max(0, MAX_PER_DAY - used)
    });
  }

  if (req.method !== "POST") {
    return res.status(405).json({ ok: false, error: "Method not allowed" });
  }

  try {
    const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body || {});
    const { image, symptoms = [], note = "" } = body;
    const ip = getIp(req);
    const limit = checkLimit(ip);

    if (!limit.ok) {
      return res.status(429).json({ ok: false, error: limit.msg });
    }

    const startedAt = Date.now();

    if (!image) {
      const report = buildFallbackReport(Array.isArray(symptoms) ? symptoms : [], String(note).slice(0, 300));
      return res.status(200).json({
        ok: true,
        mode: "symptom-engine",
        report,
        meta: { ms: Date.now() - startedAt, remaining: limit.remaining, scanId: crypto.randomUUID() }
      });
    }

    const match = String(image).match(/^data:(image\/[a-zA-Z+]+);base64,/);
    if (!match || !ALLOWED_TYPES.includes(match[1].toLowerCase())) {
      return res.status(400).json({ ok: false, error: "Invalid image format. Use JPEG, PNG, or WEBP." });
    }

    const approxBytes = (image.length * 3) / 4;
    if (approxBytes > MAX_BYTES) {
      return res.status(400).json({ ok: false, error: "Image too large. Max size is 10 MB." });
    }

    const targetUrl = process.env.VISION_API_URL;
    if (!targetUrl) {
      const report = buildFallbackReport(Array.isArray(symptoms) ? symptoms : [], String(note).slice(0, 300));
      return res.status(200).json({
        ok: true,
        mode: "demo-fallback",
        report,
        meta: { ms: Date.now() - startedAt, remaining: limit.remaining, scanId: crypto.randomUUID() }
      });
    }

    const prompt = `You are FloraCare AI, an expert botanist and plant pathologist.
Analyze this plant or leaf image carefully${symptoms.length ? ` along with user-reported symptoms: ${symptoms.join(", ")}` : ""}${note ? `. Extra note: ${note}` : ""}.
Respond clearly with these exact headings:
Plant Name:
Health Status:
Severity: (Low / Medium / High)
Visible Symptoms:
Organic Treatment & Home Remedies:
Care Schedule: (Watering, Sunlight, Soil)`;

    const upstream = await fetch(targetUrl, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "accept": "*/*",
        "origin": new URL(targetUrl).origin,
        "referer": new URL(targetUrl).origin + "/"
      },
      body: JSON.stringify({
        base64Url: image,
        instruction: "detail",
        prompt,
        language: "en"
      })
    });

    if (!upstream.ok) {
      return res.status(502).json({
        ok: false,
        error: "Vision engine is temporarily busy. Please try again in a moment."
      });
    }

    const data = await upstream.json();
    const report =
      data?.prompt ||
      data?.description ||
      data?.result ||
      data?.text ||
      (typeof data === "string" ? data : JSON.stringify(data, null, 2));

    return res.status(200).json({
      ok: true,
      mode: "vision-ai",
      report,
      meta: {
        ms: Date.now() - startedAt,
        remaining: limit.remaining,
        scanId: crypto.randomUUID()
      }
    });
  } catch (err) {
    console.error("[FloraCare API]", err);
    return res.status(500).json({ ok: false, error: "Internal server error while diagnosing plant." });
  }
}
