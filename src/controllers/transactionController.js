const { pool, withTransaction } = require('../config/db');
const { convert, normalizeCurrency, roundMoney } = require('../services/currencyService');
const {
  checkDailyLimit,
  evaluateSuspiciousActivity,
  logFraudAlert
} = require('../services/fraudService');

function parsePositiveAmount(rawAmount) {
  const amount = Number(rawAmount);
  if (!Number.isFinite(amount) || amount <= 0) {
    const err = new Error('Amount must be a positive number.');
    err.status = 400;
    throw err;
  }
  return roundMoney(amount);
}

async function deposit(req, res, next) {
  try {
    const amount = parsePositiveAmount(req.body.amount);
    const description = req.body.description ? String(req.body.description).slice(0, 255) : 'Wallet deposit';

    const result = await withTransaction(async (conn) => {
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
      const sourceCurrency = req.body.currency ? normalizeCurrency(req.body.currency) : wallet.currency;
      const { convertedAmount, exchangeRate, amountUsd } = convert(amount, sourceCurrency, wallet.currency);

      const fraudCheck = await evaluateSuspiciousActivity(conn, wallet.id, amountUsd);
      const newBalance = roundMoney(Number(wallet.balance) + convertedAmount);

      await conn.query('UPDATE wallets SET balance = ? WHERE id = ?', [newBalance, wallet.id]);

      const [txInsert] = await conn.query(
        `INSERT INTO transactions
          (wallet_id, type, action, amount, currency, converted_amount, exchange_rate, amount_usd, description, is_flagged)
         VALUES (?, 'CREDIT', 'DEPOSIT', ?, ?, ?, ?, ?, ?, ?)`,
        [
          wallet.id,
          amount,
          sourceCurrency,
          convertedAmount,
          exchangeRate,
          amountUsd,
          description,
          fraudCheck.isFlagged
        ]
      );

      if (fraudCheck.isFlagged) {
        await logFraudAlert(conn, {
          userId: req.user.id,
          walletId: wallet.id,
          transactionId: txInsert.insertId,
          reason: fraudCheck.reason,
          amountUsd
        });
      }

      return {
        transactionId: txInsert.insertId,
        balance: newBalance,
        currency: wallet.currency,
        depositedAmount: convertedAmount,
        originalAmount: amount,
        originalCurrency: sourceCurrency,
        exchangeRate,
        flaggedForReview: fraudCheck.isFlagged
      };
    });

    return res.status(201).json({
      message: 'Funds added to wallet.',
      ...result
    });
  } catch (err) {
    return next(err);
  }
}

async function withdraw(req, res, next) {
  try {
    const amount = parsePositiveAmount(req.body.amount);
    const description = req.body.description ? String(req.body.description).slice(0, 255) : 'Wallet withdrawal';

    const result = await withTransaction(async (conn) => {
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
      const requestCurrency = req.body.currency ? normalizeCurrency(req.body.currency) : wallet.currency;
      const { convertedAmount, exchangeRate, amountUsd } = convert(amount, requestCurrency, wallet.currency);

      if (Number(wallet.balance) < convertedAmount) {
        const err = new Error('Insufficient wallet balance.');
        err.status = 400;
        throw err;
      }

      await checkDailyLimit(conn, wallet.id, amountUsd);
      const fraudCheck = await evaluateSuspiciousActivity(conn, wallet.id, amountUsd);

      const newBalance = roundMoney(Number(wallet.balance) - convertedAmount);
      await conn.query('UPDATE wallets SET balance = ? WHERE id = ?', [newBalance, wallet.id]);

      const [txInsert] = await conn.query(
        `INSERT INTO transactions
          (wallet_id, type, action, amount, currency, converted_amount, exchange_rate, amount_usd, description, is_flagged)
         VALUES (?, 'DEBIT', 'WITHDRAW', ?, ?, ?, ?, ?, ?, ?)`,
        [
          wallet.id,
          amount,
          requestCurrency,
          convertedAmount,
          exchangeRate,
          amountUsd,
          description,
          fraudCheck.isFlagged
        ]
      );

      if (fraudCheck.isFlagged) {
        await logFraudAlert(conn, {
          userId: req.user.id,
          walletId: wallet.id,
          transactionId: txInsert.insertId,
          reason: fraudCheck.reason,
          amountUsd
        });
      }

      return {
        transactionId: txInsert.insertId,
        balance: newBalance,
        currency: wallet.currency,
        withdrawnAmount: convertedAmount,
        originalAmount: amount,
        originalCurrency: requestCurrency,
        exchangeRate,
        flaggedForReview: fraudCheck.isFlagged
      };
    });

    return res.status(201).json({
      message: 'Funds withdrawn from wallet.',
      ...result
    });
  } catch (err) {
    return next(err);
  }
}

async function transfer(req, res, next) {
  try {
    const amount = parsePositiveAmount(req.body.amount);
    const { recipientEmail, recipientWalletId } = req.body;
    const description = req.body.description ? String(req.body.description).slice(0, 255) : 'Wallet transfer';

    if (!recipientEmail && !recipientWalletId) {
      return res.status(400).json({ error: 'Provide recipientEmail or recipientWalletId.' });
    }

    const result = await withTransaction(async (conn) => {
      // Find sender and recipient wallet IDs first
      const [senderRows] = await conn.query('SELECT id, user_id FROM wallets WHERE user_id = ?', [req.user.id]);
      if (senderRows.length === 0) {
        const err = new Error('Sender wallet not found.');
        err.status = 404;
        throw err;
      }
      const senderWalletId = senderRows[0].id;

      let recipientQuery;
      let recipientParam;
      if (recipientWalletId) {
        recipientQuery = 'SELECT id, user_id FROM wallets WHERE id = ?';
        recipientParam = Number(recipientWalletId);
      } else {
        recipientQuery = `SELECT w.id, w.user_id FROM wallets w
                          INNER JOIN users u ON u.id = w.user_id
                          WHERE u.email = ?`;
        recipientParam = String(recipientEmail).trim().toLowerCase();
      }

      const [recipientRows] = await conn.query(recipientQuery, [recipientParam]);
      if (recipientRows.length === 0) {
        const err = new Error('Recipient wallet not found.');
        err.status = 404;
        throw err;
      }
      const targetWalletId = recipientRows[0].id;

      if (senderWalletId === targetWalletId) {
        const err = new Error('Cannot transfer funds to your own wallet.');
        err.status = 400;
        throw err;
      }

      // Lock both wallets in deterministic order to avoid deadlocks
      const [lockedWallets] = await conn.query(
        'SELECT id, user_id, currency, balance FROM wallets WHERE id IN (?, ?) ORDER BY id ASC FOR UPDATE',
        [senderWalletId, targetWalletId]
      );

      const senderWallet = lockedWallets.find((w) => w.id === senderWalletId);
      const recipientWallet = lockedWallets.find((w) => w.id === targetWalletId);

      const sendCurrency = req.body.currency ? normalizeCurrency(req.body.currency) : senderWallet.currency;

      // Convert requested amount -> sender wallet currency (for debit) and -> recipient wallet currency (for credit)
      const debitConv = convert(amount, sendCurrency, senderWallet.currency);
      const creditConv = convert(amount, sendCurrency, recipientWallet.currency);

      if (Number(senderWallet.balance) < debitConv.convertedAmount) {
        const err = new Error('Insufficient wallet balance.');
        err.status = 400;
        throw err;
      }

      await checkDailyLimit(conn, senderWallet.id, debitConv.amountUsd);
      const fraudCheck = await evaluateSuspiciousActivity(conn, senderWallet.id, debitConv.amountUsd);

      const newSenderBalance = roundMoney(Number(senderWallet.balance) - debitConv.convertedAmount);
      const newRecipientBalance = roundMoney(Number(recipientWallet.balance) + creditConv.convertedAmount);

      await conn.query('UPDATE wallets SET balance = ? WHERE id = ?', [newSenderBalance, senderWallet.id]);
      await conn.query('UPDATE wallets SET balance = ? WHERE id = ?', [newRecipientBalance, recipientWallet.id]);

      const [debitTx] = await conn.query(
        `INSERT INTO transactions
          (wallet_id, type, action, amount, currency, converted_amount, exchange_rate, amount_usd, related_wallet_id, description, is_flagged)
         VALUES (?, 'DEBIT', 'TRANSFER_OUT', ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          senderWallet.id,
          amount,
          sendCurrency,
          debitConv.convertedAmount,
          debitConv.exchangeRate,
          debitConv.amountUsd,
          recipientWallet.id,
          description,
          fraudCheck.isFlagged
        ]
      );

      await conn.query(
        `INSERT INTO transactions
          (wallet_id, type, action, amount, currency, converted_amount, exchange_rate, amount_usd, related_wallet_id, description, is_flagged)
         VALUES (?, 'CREDIT', 'TRANSFER_IN', ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          recipientWallet.id,
          amount,
          sendCurrency,
          creditConv.convertedAmount,
          creditConv.exchangeRate,
          creditConv.amountUsd,
          senderWallet.id,
          description,
          fraudCheck.isFlagged
        ]
      );

      if (fraudCheck.isFlagged) {
        await logFraudAlert(conn, {
          userId: req.user.id,
          walletId: senderWallet.id,
          transactionId: debitTx.insertId,
          reason: fraudCheck.reason,
          amountUsd: debitConv.amountUsd
        });
      }

      return {
        transactionId: debitTx.insertId,
        senderBalance: newSenderBalance,
        senderCurrency: senderWallet.currency,
        debitedAmount: debitConv.convertedAmount,
        recipientWalletId: recipientWallet.id,
        recipientCreditedAmount: creditConv.convertedAmount,
        recipientCurrency: recipientWallet.currency,
        exchangeRate: creditConv.exchangeRate,
        flaggedForReview: fraudCheck.isFlagged
      };
    });

    return res.status(201).json({
      message: 'Transfer completed successfully.',
      ...result
    });
  } catch (err) {
    return next(err);
  }
}

async function getHistory(req, res, next) {
  try {
    const [walletRows] = await pool.query('SELECT id FROM wallets WHERE user_id = ?', [req.user.id]);
    if (walletRows.length === 0) {
      return res.status(404).json({ error: 'Wallet not found.' });
    }
    const walletId = walletRows[0].id;

    const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 100);
    const offset = Math.max(Number(req.query.offset) || 0, 0);
    const typeFilter = req.query.type ? String(req.query.type).toUpperCase() : null;

    const params = [walletId];
    let whereClause = 'WHERE wallet_id = ?';

    if (typeFilter === 'CREDIT' || typeFilter === 'DEBIT') {
      whereClause += ' AND type = ?';
      params.push(typeFilter);
    }

    params.push(limit, offset);

    const [transactions] = await pool.query(
      `SELECT id, type, action, amount, currency, converted_amount, exchange_rate,
              amount_usd, related_wallet_id, description, is_flagged, created_at
       FROM transactions
       ${whereClause}
       ORDER BY created_at DESC, id DESC
       LIMIT ? OFFSET ?`,
      params
    );

    return res.json({
      walletId,
      count: transactions.length,
      transactions
    });
  } catch (err) {
    return next(err);
  }
}

async function getFraudAlerts(req, res, next) {
  try {
    const [alerts] = await pool.query(
      `SELECT id, wallet_id, transaction_id, reason, amount_usd, created_at
       FROM fraud_alerts
       WHERE user_id = ?
       ORDER BY created_at DESC, id DESC
       LIMIT 50`,
      [req.user.id]
    );

    return res.json({ count: alerts.length, alerts });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  deposit,
  withdraw,
  transfer,
  getHistory,
  getFraudAlerts
};
