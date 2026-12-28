export default function handler(req, res) {
  res.status(200).json({
    ok: true,
    service: "FloraCare AI — Plant Health & Disease Doctor",
    timestamp: new Date().toISOString()
  });
}
