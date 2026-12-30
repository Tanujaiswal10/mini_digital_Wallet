const DAILY_LIMIT_USD = Number(process.env.DAILY_TRANSACTION_LIMIT_USD) || 10000;
const HIGH_VALUE_THRESHOLD_USD = Number(process.env.HIGH_VALUE_THRESHOLD_USD) || 2000;
const SUSPICIOUS_TX_COUNT_THRESHOLD = Number(process.env.SUSPICIOUS_TX_COUNT_THRESHOLD) || 3;
const SUSPICIOUS_WINDOW_MINUTES = Number(process.env.SUSPICIOUS_WINDOW_MINUTES) || 5;

/**
 * Ensure a debit transaction does not exceed the daily USD limit.
 * @param {import('mysql2/promise').PoolConnection} conn
 * @param {number} walletId
 * @param {number} amountUsd
 */
async function checkDailyLimit(conn, walletId, amountUsd) {
  const [rows] = await conn.query(
    `SELECT COALESCE(SUM(amount_usd), 0) AS total_today
     FROM transactions
     WHERE wallet_id = ?
       AND type = 'DEBIT'
       AND DATE(created_at) = CURDATE()`,
    [walletId]
  );

  const totalToday = Number(rows[0].total_today) || 0;
  if (totalToday + amountUsd > DAILY_LIMIT_USD) {
    const remaining = Math.max(0, Math.round((DAILY_LIMIT_USD - totalToday) * 100) / 100);
    const err = new Error(
      `Daily transaction limit of $${DAILY_LIMIT_USD} USD exceeded. Remaining today: $${remaining} USD.`
    );
    err.status = 400;
    throw err;
  }
}

/**
 * Detect suspicious rapid high-value activity on a wallet.
 * Returns { isFlagged: boolean, reason: string | null }.
 * @param {import('mysql2/promise').PoolConnection} conn
 * @param {number} walletId
 * @param {number} amountUsd
 */
async function evaluateSuspiciousActivity(conn, walletId, amountUsd) {
  if (amountUsd < HIGH_VALUE_THRESHOLD_USD) {
    return { isFlagged: false, reason: null };
  }

  const [rows] = await conn.query(
    `SELECT COUNT(*) AS recent_high_count
     FROM transactions
     WHERE wallet_id = ?
       AND amount_usd >= ?
       AND created_at >= (NOW() - INTERVAL ? MINUTE)`,
    [walletId, HIGH_VALUE_THRESHOLD_USD, SUSPICIOUS_WINDOW_MINUTES]
  );

  const recentCount = Number(rows[0].recent_high_count) || 0;
  if (recentCount + 1 >= SUSPICIOUS_TX_COUNT_THRESHOLD) {
    return {
      isFlagged: true,
      reason: `Multiple high-value transactions (${recentCount + 1} >= $${HIGH_VALUE_THRESHOLD_USD} USD) within ${SUSPICIOUS_WINDOW_MINUTES} minutes`
    };
  }

  return { isFlagged: false, reason: null };
}

/**
 * Persist a fraud alert record.
 */
async function logFraudAlert(conn, { userId, walletId, transactionId, reason, amountUsd }) {
  await conn.query(
    `INSERT INTO fraud_alerts (user_id, wallet_id, transaction_id, reason, amount_usd)
     VALUES (?, ?, ?, ?, ?)`,
    [userId, walletId, transactionId, reason, amountUsd]
  );
}

module.exports = {
  checkDailyLimit,
  evaluateSuspiciousActivity,
  logFraudAlert,
  DAILY_LIMIT_USD,
  HIGH_VALUE_THRESHOLD_USD
};
