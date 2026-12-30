require('dotenv').config();
const app = require('./src/app');
const { pool } = require('./src/config/db');

const PORT = Number(process.env.PORT) || 3000;

// Verify MySQL connectivity before accepting HTTP traffic
async function start() {
  try {
    await pool.query('SELECT 1');
    console.log('Connected to MySQL database.');
    app.listen(PORT, () => {
      console.log(`Digital Wallet API listening on http://localhost:${PORT}`);
    });
  } catch (err) {
    console.error('Failed to connect to MySQL:', err.message);
    process.exit(1);
  }
}

start();
