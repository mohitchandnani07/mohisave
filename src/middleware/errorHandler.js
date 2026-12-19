export function notFoundHandler(req, res) {
  if (req.path.startsWith('/api/')) {
    return res.status(404).json({
      ok: false,
      code: 'NOT_FOUND',
      message: 'API endpoint not found.',
    });
  }
  return res.status(404).sendFile('index.html', { root: 'public' });
}

export function errorHandler(err, req, res, _next) {
  const status = Number.isInteger(err.status) && err.status >= 400 && err.status < 600 ? err.status : 500;
  const isCors = err.message && err.message.includes('CORS');

  if (status >= 500) {
    console.error('[MohiSave Error]', err);
  }

  if (req.path.startsWith('/api/')) {
    return res.status(isCors ? 403 : status).json({
      ok: false,
      code: err.code || (isCors ? 'CORS_FORBIDDEN' : 'INTERNAL_ERROR'),
      message:
        status >= 500
          ? 'An unexpected server error occurred. Please try again.'
          : err.message || 'Request could not be processed.',
    });
  }

  return res.status(status).type('text/plain').send(err.message || 'Internal Server Error');
}
