const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const jwt = require('jsonwebtoken');

const { perMinuteLimiter, perHourLimiter } = require('./middleware/rateLimiter');
const authRoutes = require('./routes/authRoutes');
const walletRoutes = require('./routes/walletRoutes');
const transactionRoutes = require('./routes/transactionRoutes');

const app = express();

app.use(helmet());
app.use(cors());
app.use(express.json());

// Populate req.user if a valid Bearer token is present so rate limiting keys by user ID
app.use((req, res, next) => {
  const authHeader = req.headers.authorization || '';
  const [scheme, token] = authHeader.split(' ');
  if (scheme === 'Bearer' && token) {
    try {
      const secret = process.env.JWT_SECRET || 'dev_digital_wallet_secret_key_change_in_prod';
      const decoded = jwt.verify(token, secret);
      req.user = { id: decoded.id, email: decoded.email };
    } catch (_err) {
      // Ignore invalid tokens here; protected routes enforce authentication
    }
  }
  next();
});

// Apply per-minute and per-hour API throttling
app.use('/api', perMinuteLimiter, perHourLimiter);

app.get('/health', (_req, res) => {
  res.json({ status: 'ok', service: 'digital-wallet-api' });
});

app.use('/api/auth', authRoutes);
app.use('/api/wallet', walletRoutes);
app.use('/api/transactions', transactionRoutes);

app.use((_req, res) => {
  res.status(404).json({ error: 'Route not found.' });
});

app.use((err, _req, res, _next) => {
  const status = err.status || 500;
  if (status >= 500) {
    console.error(err);
  }
  res.status(status).json({
    error: err.message || 'Internal server error.'
  });
});

module.exports = app;
