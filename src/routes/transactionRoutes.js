const express = require('express');
const {
  deposit,
  withdraw,
  transfer,
  getHistory,
  getFraudAlerts
} = require('../controllers/transactionController');
const { authenticateToken } = require('../middleware/auth');

const router = express.Router();

router.use(authenticateToken);

router.get('/', getHistory);
router.get('/alerts', getFraudAlerts);
router.post('/deposit', deposit);
router.post('/withdraw', withdraw);
router.post('/transfer', transfer);

module.exports = router;
