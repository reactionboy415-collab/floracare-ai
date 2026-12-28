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

function extractPlantName(text) {
  const plants = [
    "tomato", "potato", "rose", "chili", "pepper", "brinjal", "eggplant",
    "mint", "basil", "tulsi", "money plant", "pothos", "monstera", "aloe",
    "hibiscus", "marigold", "mango", "lemon", "citrus", "banana", "cucumber",
    "squash", "pumpkin", "grape", "strawberry", "spinach", "lettuce", "fern"
  ];
  const lower = text.toLowerCase();
  for (const p of plants) {
    if (lower.includes(p)) {
      return p.charAt(0).toUpperCase() + p.slice(1) + " Plant";
    }
  }
  return "Garden / Foliage Plant";
}

function buildStructuredDiagnosis(rawText, userSymptoms = [], note = "") {
  const combined = `${rawText} ${userSymptoms.join(" ")} ${note}`.toLowerCase();
  const plantName = extractPlantName(combined);

  const hasYellow = /yellow|mottl|chloros|pale/.test(combined);
  const hasSpots = /dark spot|brown spot|black spot|speckle|blight|lesion/.test(combined);
  const hasEdges = /dry brown|crispy|burnt|scorch|damaged edge|curled/.test(combined);
  const hasHoles = /hole|chew|eaten|bug|pest|aphid|mite|caterpillar/.test(combined);
  const hasPowder = /white powder|mildew|fuzzy|mold/.test(combined);
  const hasWilt = /wilt|droop|limp|sag/.test(combined);

  let condition = "Healthy / Mild Environmental Stress";
  let severity = "Low";
  const detected = [];
  const remedies = [];

  if (hasSpots && hasYellow) {
    condition = "Likely Early Blight or Septoria Leaf Spot (Fungal Infection)";
    severity = hasEdges || hasHoles ? "High" : "Medium";
    detected.push("Yellowing/mottled tissue with dark speckles or spots");
    remedies.push(
      "Prune heavily spotted or yellowing lower leaves immediately using disinfected scissors.",
      "Do not compost infected leaves — bag and discard them to stop fungal spores.",
      "Spray organic neem oil (5 ml neem oil + 2 drops mild liquid soap in 1 L water) every 5–7 days in the evening.",
      "Avoid wetting foliage when watering; water strictly at the base of the soil."
    );
  } else if (hasPowder) {
    condition = "Powdery Mildew (Fungal)";
    severity = "Medium";
    detected.push("White powdery coating on leaf surfaces");
    remedies.push(
      "Improve airflow around the plant by trimming overcrowded inner leaves.",
      "Spray a baking soda solution (1 tsp baking soda + 2 drops mild soap in 1 L water) once a week.",
      "Move the plant to brighter morning sun with lower ambient humidity."
    );
  } else if (hasHoles) {
    condition = "Insect / Pest Damage (Leaf-chewing pests or mites)";
    severity = "Medium";
    detected.push("Visible holes or chewed margins on leaf blades");
    remedies.push(
      "Inspect the underside of leaves for caterpillars, aphids, or beetles.",
      "Rinse foliage gently with a stream of water to dislodge small pests.",
      "Apply neem oil spray every 5 days until new leaves emerge undamaged."
    );
  } else if (hasYellow && hasWilt) {
    condition = "Overwatering / Possible Root Stress";
    severity = "Medium";
    detected.push("Yellowing paired with drooping or wilting stems");
    remedies.push(
      "Pause watering until the top 3–4 cm of soil is completely dry.",
      "Check pot drainage holes and empty any standing water in the saucer.",
      "Loosen compacted topsoil gently to restore oxygen to the roots."
    );
  } else if (hasYellow) {
    condition = "Nutrient Deficiency (Nitrogen/Iron Chlorosis) or Mild Stress";
    severity = "Low–Medium";
    detected.push("Irregular yellowing or pale mottling across leaflets");
    remedies.push(
      "Feed with a balanced organic compost tea or diluted vermicompost extract.",
      "Check soil pH and avoid overwatering, which blocks nutrient uptake."
    );
  } else {
    remedies.push(
      "Continue regular visual inspection of both upper and lower leaf surfaces.",
      "Maintain consistent watering and airflow around the canopy."
    );
  }

  if (hasHoles && !detected.some((d) => d.includes("holes"))) {
    detected.push("Scattered holes indicating secondary pest feeding");
    remedies.push("Check leaf undersides and apply neem oil spray to deter insects.");
  }
  if (hasEdges) {
    detected.push("Dry brown or damaged leaf edges (fungal progression or heat stress)");
  }

  const visionSummary = rawText
    ? rawText.split(/\n+/).map((s) => s.trim()).filter(Boolean)[0]
    : `User reported: ${userSymptoms.join(", ") || note}`;

  return [
    `Plant Name: ${plantName}`,
    `Health Status: ${condition}`,
    `Severity: ${severity}`,
    ``,
    `Visible Symptoms:`,
    ...(detected.length ? detected.map((d) => `- ${d}`) : [`- ${visionSummary}`]),
    ``,
    `Organic Treatment & Home Remedies:`,
    ...remedies.map((r, i) => `${i + 1}. ${r}`),
    ``,
    `Care Schedule:`,
    `- Watering: Water at the root zone only when the top 2–3 cm of soil feels dry.`,
    `- Sunlight: Bright indirect light or gentle morning sun (avoid harsh midday heat during recovery).`,
    `- Soil: Well-draining potting mix enriched with compost; ensure good airflow between leaves.`,
    ``,
    `Visual Observation (Raw Scan):`,
    visionSummary
  ].join("\n");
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
    const cleanSymptoms = Array.isArray(symptoms) ? symptoms : [];
    const cleanNote = String(note).slice(0, 300);

    if (!image) {
      const report = buildStructuredDiagnosis("", cleanSymptoms, cleanNote);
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
      const report = buildStructuredDiagnosis("", cleanSymptoms, cleanNote);
      return res.status(200).json({
        ok: true,
        mode: "demo-fallback",
        report,
        meta: { ms: Date.now() - startedAt, remaining: limit.remaining, scanId: crypto.randomUUID() }
      });
    }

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
        prompt: "",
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
    const rawVisionText =
      data?.prompt ||
      data?.description ||
      data?.result ||
      data?.text ||
      (typeof data === "string" ? data : "");

    const report = buildStructuredDiagnosis(rawVisionText, cleanSymptoms, cleanNote);

    return res.status(200).json({
      ok: true,
      mode: "vision-ai + pathology-engine",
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
