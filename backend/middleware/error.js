// Central error handler: every error leaves as { success: false, message }.
export function errorHandler(err, req, res, next) {
  if (err.name === 'ValidationError') {
    return res.status(400).json({ success: false, message: Object.values(err.errors).map((e) => e.message).join(', ') });
  }
  if (err.name === 'CastError') return res.status(400).json({ success: false, message: `Invalid ${err.path}` });
  if (err.code === 11000) {
    return res.status(409).json({ success: false, message: `Already exists: ${Object.keys(err.keyValue ?? {}).join(', ')}` });
  }
  if (err.status) return res.status(err.status).json({ success: false, message: err.message });

  console.error(err);
  res.status(500).json({ success: false, message: 'Server error' });
}
