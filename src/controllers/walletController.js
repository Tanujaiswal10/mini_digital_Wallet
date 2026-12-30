const { pool, withTransaction } = require('../config/db');
const {
  convert,
  getRates,
  isSupportedCurrency,
  normalizeCurrency
} = require('../services/currencyService');

// Fetch the authenticated user's wallet balance and default currency
async function getWallet(req, res, next) {
  try {
    const [rows] = await pool.query(
      'SELECT id, user_id, currency, balance, created_at, updated_at FROM wallets WHERE user_id = ?',
      [req.user.id]
    );

    if (rows.length === 0) {
      return res.status(404).json({ error: 'Wallet not found.' });
    }

    const wallet = rows[0];
    return res.json({
      wallet: {
        id: wallet.id,
        userId: wallet.user_id,
        currency: wallet.currency,
        balance: Number(wallet.balance),
        createdAt: wallet.created_at,
        updatedAt: wallet.updated_at
      }
    });
  } catch (err) {
    return next(err);
  }
}

// Change the wallet's default currency and convert its existing balance
async function updateDefaultCurrency(req, res, next) {
  try {
    const targetCurrency = normalizeCurrency(req.body.currency);
    if (!targetCurrency || !isSupportedCurrency(targetCurrency)) {
      return res.status(400).json({ error: `Unsupported currency: ${req.body.currency}` });
    }

    const updated = await withTransaction(async (conn) => {
      const [rows] = await conn.query(
        'SELECT id, currency, balance FROM wallets WHERE user_id = ? FOR UPDATE',
        [req.user.id]
      );
      if (rows.length === 0) {
        const err = new Error('Wallet not found.');
        err.status = 404;
        throw err;
      }

      const wallet = rows[0];
      if (wallet.currency === targetCurrency) {
        return {
          id: wallet.id,
          currency: wallet.currency,
          balance: Number(wallet.balance),
          converted: false
        };
      }

      const { convertedAmount, exchangeRate } = convert(
        Number(wallet.balance),
        wallet.currency,
        targetCurrency
      );

      await conn.query(
        'UPDATE wallets SET currency = ?, balance = ? WHERE id = ?',
        [targetCurrency, convertedAmount, wallet.id]
      );

      return {
        id: wallet.id,
        previousCurrency: wallet.currency,
        currency: targetCurrency,
        balance: convertedAmount,
        exchangeRate,
        converted: true
      };
    });

    return res.json({
      message: 'Default wallet currency updated.',
      wallet: updated
    });
  } catch (err) {
    return next(err);
  }
}

function listRates(req, res) {
  return res.json(getRates());
}

module.exports = { getWallet, updateDefaultCurrency, listRates };
