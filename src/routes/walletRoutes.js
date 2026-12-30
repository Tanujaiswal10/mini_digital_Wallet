const express = require('express');
const { getWallet, updateDefaultCurrency, listRates } = require('../controllers/walletController');
const { authenticateToken } = require('../middleware/auth');

const router = express.Router();

router.get('/rates', listRates);
router.get('/', authenticateToken, getWallet);
router.patch('/currency', authenticateToken, updateDefaultCurrency);

module.exports = router;
