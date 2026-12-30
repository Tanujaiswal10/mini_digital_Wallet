# Mini Digital Wallet System API

A Node.js + Express + MySQL digital wallet REST API with JWT authentication, atomic multi-currency transactions, fraud detection & daily limits, and per-user API rate limiting.

## Setup

1. Install dependencies:
   ```bash
   npm install
   ```
2. Configure `.env` (copied from `.env.example`) with your MySQL credentials.
3. Run the database schema:
   ```bash
   mysql -u root -p < sql/schema.sql
   ```
4. Start the server:
   ```bash
   npm start
   ```

## API Endpoints

### Auth
- `POST /api/auth/register` — Register a new user & create their unique wallet (`{ name, email, password, currency? }`)
- `POST /api/auth/login` — Authenticate and receive a JWT token (`{ email, password }`)
- `GET /api/auth/me` — Get authenticated user & wallet details (`Authorization: Bearer <token>`)

### Wallet
- `GET /api/wallet` — Check wallet balance & currency (`Bearer <token>`)
- `PATCH /api/wallet/currency` — Change default currency and convert existing balance (`{ currency }`)
- `GET /api/wallet/rates` — View supported currencies (`USD`, `EUR`, `GBP`, `INR`, `CAD`, `AUD`, `JPY`) and exchange rates

### Transactions
- `POST /api/transactions/deposit` — Add funds (`{ amount, currency?, description? }`)
- `POST /api/transactions/withdraw` — Withdraw funds (`{ amount, currency?, description? }`)
- `POST /api/transactions/transfer` — Transfer funds to another user (`{ recipientEmail | recipientWalletId, amount, currency?, description? }`)
- `GET /api/transactions` — View transaction history (`?type=CREDIT|DEBIT&limit=50&offset=0`)
- `GET /api/transactions/alerts` — View fraud alerts triggered on your account
