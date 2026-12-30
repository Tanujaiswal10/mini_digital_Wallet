const test = require('node:test');
const assert = require('node:assert/strict');

const { convert, isSupportedCurrency } = require('../src/services/currencyService');
const { checkDailyLimit, evaluateSuspiciousActivity } = require('../src/services/fraudService');

test('currencyService: supports expected currencies and converts accurately', () => {
  assert.equal(isSupportedCurrency('usd'), true);
  assert.equal(isSupportedCurrency('EUR'), true);
  assert.equal(isSupportedCurrency('XYZ'), false);

  const same = convert(100, 'USD', 'USD');
  assert.equal(same.convertedAmount, 100);
  assert.equal(same.exchangeRate, 1);
  assert.equal(same.amountUsd, 100);

  const usdToEur = convert(100, 'USD', 'EUR');
  assert.equal(usdToEur.convertedAmount, 92);
  assert.equal(usdToEur.amountUsd, 100);
});

test('currencyService: throws 400 for unsupported currency', () => {
  assert.throws(() => convert(50, 'USD', 'INVALID'), (err) => err.status === 400);
});

test('fraudService: checkDailyLimit blocks when exceeding $10,000 USD', async () => {
  const mockConnOk = {
    query: async () => [[{ total_today: 8000 }]]
  };
  await assert.doesNotReject(() => checkDailyLimit(mockConnOk, 1, 2000));

  const mockConnExceed = {
    query: async () => [[{ total_today: 9000 }]]
  };
  await assert.rejects(() => checkDailyLimit(mockConnExceed, 1, 1500), (err) => {
    assert.equal(err.status, 400);
    assert.match(err.message, /Daily transaction limit/);
    return true;
  });
});

test('fraudService: evaluateSuspiciousActivity flags rapid high-value transactions', async () => {
  const mockConnLow = {
    query: async () => [[{ recent_high_count: 10 }]]
  };
  const lowResult = await evaluateSuspiciousActivity(mockConnLow, 1, 500);
  assert.equal(lowResult.isFlagged, false);

  const mockConnHigh = {
    query: async () => [[{ recent_high_count: 2 }]]
  };
  const highResult = await evaluateSuspiciousActivity(mockConnHigh, 1, 2500);
  assert.equal(highResult.isFlagged, true);
  assert.match(highResult.reason, /Multiple high-value transactions/);
});
