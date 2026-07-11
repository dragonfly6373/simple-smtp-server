# Node SMTP Server - Application Context

## Purpose
This project provides a local SMTP receiver with a web inbox UI.
Incoming emails are accepted over SMTP, parsed, persisted to SQLite, and exposed via Express APIs for inbox and detail views.

## High-Level Architecture
- Express app: HTTP API + static frontend hosting
- SMTP server: receives inbound emails with auth and parsing
- SQLite store: persistent email storage
- Frontend client: inbox list + full email view + attachments download

## Project Structure
- server.js: Express bootstrap and API routing
- smtp-server.js: SMTP lifecycle and inbound email ingestion
- email-store-sqlite.js: SQLite schema and data access helpers
- static/index.html: Inbox UI markup
- static/index.js: Frontend fetch/render logic and auto refresh
- static/styles.css: Frontend styling
- test.js: SMTP send test via Nodemailer
- attachments/: sample attachment assets
- .data/email-inbox.sqlite: default SQLite database file

## Runtime Data Flow
1. Express starts on EXPRESS_PORT.
2. Express waits for SQLite initialization.
3. SMTP starts on SMTP_PORT after SQLite is ready.
4. Inbound SMTP message is parsed by mailparser.
5. Parsed email (including attachments as base64) is saved to SQLite.
6. Frontend requests inbox summary and email details through Express APIs.

## API Endpoints
### Email APIs
- GET /api/emails
  - Returns summary list for inbox rendering.
  - Includes hasAttachments flag.
- GET /api/emails/:id
  - Returns full email payload including body and attachments.
- DELETE /api/emails
  - Clears all emails from SQLite.

### SMTP Control APIs
- GET /api/smtp/status
  - Returns running status and SMTP port.
- POST /api/smtp/start
  - Starts SMTP server if not already running.
- POST /api/smtp/stop
  - Stops SMTP server if running.
- POST /api/smtp/restart
  - Restarts SMTP server.

## Environment Variables
- EXPRESS_PORT: Express HTTP port (default: 3000)
- SMTP_PORT: SMTP listening port (default: 2525)
- SMTP_AUTH_USERNAME: SMTP auth username (default: dev-user)
- SMTP_AUTH_PASSWORD: SMTP auth password (default: dev-pass)
- SQLITE_DB_PATH: SQLite file path
  - Absolute path supported
  - Relative path resolved from project root
  - Default: .data/email-inbox.sqlite
- ATTACH_DIR: attachment directory path for local storage needs

## SQLite Notes
- Table name: emails
- Attachments are stored in attachments_json as JSON text.
- Database uses WAL journal mode.

## Frontend Behavior
- Loads inbox from GET /api/emails.
- On selecting an item, fetches GET /api/emails/:id.
- Auto refreshes inbox every 30 seconds.
- Keeps selected email when still present after refresh.

## Local Development Commands
- Install deps: npm install
- Start app: npm start
- Send test email: npm test

## Operational Notes
- Running npm test requires SMTP server to be running first.
- If npm test fails with ECONNREFUSED on port 2525, start the app and retry.
- Email persistence survives process restart because data is stored in SQLite.
