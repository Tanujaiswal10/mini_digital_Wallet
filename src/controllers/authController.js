const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { pool, withTransaction } = require('../config/db');
const { isSupportedCurrency, normalizeCurrency } = require('../services/currencyService');

// Sign a JWT payload containing the user's id and email
function signToken(user) {
  const secret = process.env.JWT_SECRET || 'dev_digital_wallet_secret_key_change_in_prod';
  const expiresIn = process.env.JWT_EXPIRES_IN || '24h';
  return jwt.sign({ id: user.id, email: user.email }, secret, { expiresIn });
}

// Register a new user and create their unique wallet atomically
async function register(req, res, next) {
  try {
    const { name, email, password, currency = 'USD' } = req.body;

    if (!name || !email || !password) {
      return res.status(400).json({ error: 'name, email, and password are required.' });
    }
    if (String(password).length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters long.' });
    }

    const normalizedCurrency = normalizeCurrency(currency);
    if (!isSupportedCurrency(normalizedCurrency)) {
      return res.status(400).json({ error: `Unsupported currency: ${normalizedCurrency}` });
    }

    const normalizedEmail = String(email).trim().toLowerCase();
    const passwordHash = await bcrypt.hash(String(password), 10);

    const result = await withTransaction(async (conn) => {
      const [existing] = await conn.query('SELECT id FROM users WHERE email = ?', [normalizedEmail]);
      if (existing.length > 0) {
        const err = new Error('An account with this email already exists.');
        err.status = 409;
        throw err;
      }

      const [userInsert] = await conn.query(
        'INSERT INTO users (name, email, password_hash) VALUES (?, ?, ?)',
        [String(name).trim(), normalizedEmail, passwordHash]
      );
      const userId = userInsert.insertId;

      const [walletInsert] = await conn.query(
        'INSERT INTO wallets (user_id, currency, balance) VALUES (?, ?, 0.00)',
        [userId, normalizedCurrency]
      );

      return {
        user: { id: userId, name: String(name).trim(), email: normalizedEmail },
        wallet: { id: walletInsert.insertId, currency: normalizedCurrency, balance: 0 }
      };
    });

    const token = signToken(result.user);
    return res.status(201).json({
      message: 'User registered successfully.',
      token,
      user: result.user,
      wallet: result.wallet
    });
  } catch (err) {
    return next(err);
  }
}

// Authenticate user credentials and issue a JWT token
async function login(req, res, next) {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ error: 'email and password are required.' });
    }

    const normalizedEmail = String(email).trim().toLowerCase();
    const [rows] = await pool.query(
      'SELECT id, name, email, password_hash FROM users WHERE email = ?',
      [normalizedEmail]
    );

    if (rows.length === 0) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const user = rows[0];
    const passwordMatches = await bcrypt.compare(String(password), user.password_hash);
    if (!passwordMatches) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const token = signToken(user);
    return res.json({
      message: 'Authenticated successfully.',
      token,
      user: { id: user.id, name: user.name, email: user.email }
    });
  } catch (err) {
    return next(err);
  }
}

// Return the currently authenticated user's profile and wallet summary
async function getMe(req, res, next) {
  try {
    const [rows] = await pool.query(
      `SELECT u.id, u.name, u.email, u.created_at,
              w.id AS wallet_id, w.currency, w.balance
       FROM users u
       LEFT JOIN wallets w ON w.user_id = u.id
       WHERE u.id = ?`,
      [req.user.id]
    );

    if (rows.length === 0) {
      return res.status(404).json({ error: 'User not found.' });
    }

    const row = rows[0];
    return res.json({
      user: {
        id: row.id,
        name: row.name,
        email: row.email,
        createdAt: row.created_at
      },
      wallet: {
        id: row.wallet_id,
        currency: row.currency,
        balance: Number(row.balance)
      }
    });
  } catch (err) {
    return next(err);
  }
}

module.exports = { register, login, getMe };
