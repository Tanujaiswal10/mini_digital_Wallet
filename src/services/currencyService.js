// Exchange rates relative to 1 USD
const RATES_FROM_USD = {
  USD: 1.0,
  EUR: 0.92,
  GBP: 0.79,
  INR: 83.5,
  CAD: 1.36,
  AUD: 1.52,
  JPY: 155.0
};

function normalizeCurrency(code) {
  return String(code || '').trim().toUpperCase();
}

function isSupportedCurrency(code) {
  return Object.prototype.hasOwnProperty.call(RATES_FROM_USD, normalizeCurrency(code));
}

function roundMoney(value) {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

function roundRate(value) {
  return Math.round((Number(value) + Number.EPSILON) * 1000000) / 1000000;
}

/**
 * Convert an amount from one currency to another and also compute its USD value.
 * @param {number} amount
 * @param {string} fromCurrency
 * @param {string} toCurrency
 */
function convert(amount, fromCurrency, toCurrency) {
  const from = normalizeCurrency(fromCurrency);
  const to = normalizeCurrency(toCurrency);

  if (!isSupportedCurrency(from)) {
    const err = new Error(`Unsupported currency: ${from}`);
    err.status = 400;
    throw err;
  }
  if (!isSupportedCurrency(to)) {
    const err = new Error(`Unsupported currency: ${to}`);
    err.status = 400;
    throw err;
  }

  const numericAmount = Number(amount);
  const amountInUsd = numericAmount / RATES_FROM_USD[from];
  const exchangeRate = RATES_FROM_USD[to] / RATES_FROM_USD[from];
  const convertedAmount = from === to ? numericAmount : numericAmount * exchangeRate;

  return {
    convertedAmount: roundMoney(convertedAmount),
    exchangeRate: roundRate(exchangeRate),
    amountUsd: roundMoney(amountInUsd)
  };
}

function getRates() {
  return {
    base: 'USD',
    rates: { ...RATES_FROM_USD }
  };
}

module.exports = {
  normalizeCurrency,
  isSupportedCurrency,
  convert,
  getRates,
  roundMoney
};
