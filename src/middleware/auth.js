const jwt = require('jsonwebtoken');

// Verify Bearer JWT token and attach user identity to req.user
function authenticateToken(req, res, next) {
  const authHeader = req.headers.authorization || '';
  const [scheme, token] = authHeader.split(' ');

  if (scheme !== 'Bearer' || !token) {
    return res.status(401).json({ error: 'Authentication required. Provide a Bearer token.' });
  }

  try {
    const secret = process.env.JWT_SECRET || 'dev_digital_wallet_secret_key_change_in_prod';
    const decoded = jwt.verify(token, secret);
    req.user = { id: decoded.id, email: decoded.email };
    return next();
  } catch (err) {
    return res.status(401).json({ error: 'Invalid or expired token.' });
  }
}

module.exports = { authenticateToken };
