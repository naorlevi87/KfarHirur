// Public availability check only. There is no authenticated Payment Link contract
// yet. Never parse, store or acknowledge deliveries while the receiver is closed.
export const config = { api: { bodyParser: false } };

export default function fundraising(req, res) {
  const health = req.method === 'GET' || req.method === 'HEAD';
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader('Allow', 'GET, HEAD, POST');
  res.statusCode = health ? 200 : req.method === 'POST' ? 403 : 405;
  res.end(req.method === 'HEAD' ? undefined : JSON.stringify({
    acceptingPayments: false,
    counted: false,
    result: health ? 'disabled' : req.method === 'POST' ? 'unverified_delivery_rejected' : 'method_not_allowed',
  }));
}
