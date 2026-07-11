const fs = require('fs');
const path = require('path');
const sqlite3 = require('sqlite3');

const DB_PATH = path.isAbsolute(process.env.SQLITE_DB_PATH || '')
  ? process.env.SQLITE_DB_PATH
  : path.join(__dirname, process.env.SQLITE_DB_PATH || '.data/email-inbox.sqlite');

const dbDir = path.dirname(DB_PATH);
if (!fs.existsSync(dbDir)) {
  fs.mkdirSync(dbDir, { recursive: true });
}

const db = new sqlite3.Database(DB_PATH);

function runAsync(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.run(sql, params, function onRun(err) {
      if (err) {
        reject(err);
        return;
      }
      resolve(this);
    });
  });
}

function getAsync(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.get(sql, params, (err, row) => {
      if (err) {
        reject(err);
        return;
      }
      resolve(row || null);
    });
  });
}

function allAsync(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.all(sql, params, (err, rows) => {
      if (err) {
        reject(err);
        return;
      }
      resolve(rows || []);
    });
  });
}

const ready = (async () => {
  await runAsync('PRAGMA journal_mode = WAL');
  await runAsync(`
    CREATE TABLE IF NOT EXISTS emails (
      id TEXT PRIMARY KEY,
      from_address TEXT,
      to_address TEXT,
      subject TEXT,
      text_body TEXT,
      html_body TEXT,
      date_iso TEXT,
      status TEXT NOT NULL DEFAULT 'unread',
      attachments_json TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `);

  const columns = await allAsync('PRAGMA table_info(emails)');
  const hasStatusColumn = columns.some((column) => column.name === 'status');
  if (!hasStatusColumn) {
    await runAsync("ALTER TABLE emails ADD COLUMN status TEXT NOT NULL DEFAULT 'unread'");
  }
})();

function toEmailRecord(row) {
  const parsedAttachments = row.attachments_json ? JSON.parse(row.attachments_json) : [];
  return {
    id: row.id,
    from: row.from_address,
    to: row.to_address,
    subject: row.subject,
    text: row.text_body,
    html: row.html_body,
    date: row.date_iso,
    status: row.status || 'unread',
    attachments: Array.isArray(parsedAttachments) ? parsedAttachments : []
  };
}

async function saveEmail(emailData) {
  await ready;
  await runAsync(
    `
      INSERT INTO emails (
        id,
        from_address,
        to_address,
        subject,
        text_body,
        html_body,
        date_iso,
        status,
        attachments_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
    [
      emailData.id,
      emailData.from || null,
      emailData.to || null,
      emailData.subject || null,
      emailData.text || null,
      emailData.html || null,
      emailData.date ? new Date(emailData.date).toISOString() : new Date().toISOString(),
      emailData.status || 'unread',
      JSON.stringify(emailData.attachments || [])
    ]
  );
}

async function getEmailSummary(options = {}) {
  const {
    page = 1,
    limit = 20,
    order = 'desc',
    sender = '',
    keyword = ''
  } = options;

  const safePage = Number.isInteger(page) && page > 0 ? page : 1;
  const safeLimit = Number.isInteger(limit) && limit > 0 ? Math.min(limit, 100) : 20;
  const offset = (safePage - 1) * safeLimit;
  const orderDirection = String(order).toLowerCase() === 'asc' ? 'ASC' : 'DESC';
  const normalizedSender = String(sender || '').trim();
  const normalizedKeyword = String(keyword || '').trim();
  const senderClause = normalizedSender ? `AND from_address LIKE ?` : '';
  const senderParams = normalizedSender ? [`%${normalizedSender}%`] : [];
  const keywordClause = normalizedKeyword
    ? `AND (
        subject LIKE ?
        OR text_body LIKE ?
        OR html_body LIKE ?
      )`
    : '';
  const keywordParams = normalizedKeyword
    ? [`%${normalizedKeyword}%`, `%${normalizedKeyword}%`, `%${normalizedKeyword}%`]
    : [];

  await ready;
  const rows = await allAsync(
    `
      SELECT
        id,
        from_address,
        to_address,
        subject,
        text_body,
        html_body,
        date_iso,
        status,
        attachments_json
      FROM emails
      WHERE status != 'deleted'
      ${senderClause}
      ${keywordClause}
      ORDER BY datetime(date_iso) ${orderDirection}, created_at ${orderDirection}
      LIMIT ? OFFSET ?
    `,
    [...senderParams, ...keywordParams, safeLimit, offset]
  );

  return rows.map((row) => {
    const email = toEmailRecord(row);
    return {
      id: email.id,
      from: email.from,
      to: email.to,
      subject: email.subject,
      text: email.text,
      html: email.html,
      date: email.date,
      status: email.status,
      hasAttachments: email.attachments.length > 0
    };
  });
}

async function getEmailById(id) {
  await ready;
  const row = await getAsync(
    `
      SELECT
        id,
        from_address,
        to_address,
        subject,
        text_body,
        html_body,
        date_iso,
        status,
        attachments_json
      FROM emails
      WHERE id = ?
      AND status != 'deleted'
      LIMIT 1
    `,
    [id]
  );

  if (!row) {
    return null;
  }

  return toEmailRecord(row);
}

async function getUniqueSenders() {
  await ready;
  const rows = await allAsync(
    `
      SELECT
        from_address AS sender,
        COUNT(*) AS emailCount,
        MAX(date_iso) AS latestDate
      FROM emails
      WHERE status != 'deleted'
        AND from_address IS NOT NULL
        AND TRIM(from_address) != ''
      GROUP BY from_address
      ORDER BY MAX(date_iso) DESC, sender ASC
    `
  );

  return rows.map((row) => ({
    sender: row.sender,
    emailCount: row.emailCount,
    latestDate: row.latestDate
  }));
}

async function clearInbox() {
  await ready;
  await runAsync('DELETE FROM emails');
}

async function markEmailAsRead(id) {
  await ready;
  const result = await runAsync(
    "UPDATE emails SET status = 'read' WHERE id = ? AND status != 'deleted'",
    [id]
  );
  return result.changes > 0;
}

async function markEmailAsArchived(id) {
  await ready;
  const result = await runAsync(
    "UPDATE emails SET status = 'archived' WHERE id = ? AND status != 'deleted'",
    [id]
  );
  return result.changes > 0;
}

async function markEmailsAsDeleted(ids = []) {
  await ready;
  if (!Array.isArray(ids) || ids.length === 0) {
    return 0;
  }

  const cleanedIds = ids
    .map((id) => String(id).trim())
    .filter((id) => id.length > 0);

  if (cleanedIds.length === 0) {
    return 0;
  }

  const placeholders = cleanedIds.map(() => '?').join(',');
  const result = await runAsync(
    `UPDATE emails SET status = 'deleted' WHERE id IN (${placeholders})`,
    cleanedIds
  );
  return result.changes || 0;
}

async function updateEmailsReadStatus(ids = [], status = 'read') {
  await ready;
  if (!Array.isArray(ids) || ids.length === 0) {
    return 0;
  }

  const normalizedStatus = String(status).toLowerCase();
  if (normalizedStatus !== 'read' && normalizedStatus !== 'unread') {
    throw new Error("status must be either 'read' or 'unread'");
  }

  const cleanedIds = ids
    .map((id) => String(id).trim())
    .filter((id) => id.length > 0);

  if (cleanedIds.length === 0) {
    return 0;
  }

  const placeholders = cleanedIds.map(() => '?').join(',');
  const result = await runAsync(
    `UPDATE emails SET status = ? WHERE id IN (${placeholders}) AND status != 'deleted'`,
    [normalizedStatus, ...cleanedIds]
  );
  return result.changes || 0;
}

module.exports = {
  ready,
  saveEmail,
  getEmailSummary,
  getEmailById,
  getUniqueSenders,
  clearInbox,
  markEmailAsRead,
  markEmailAsArchived,
  markEmailsAsDeleted,
  updateEmailsReadStatus
};

