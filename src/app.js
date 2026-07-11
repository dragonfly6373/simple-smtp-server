const path = require('path');
require('dotenv').config();
const express = require('express');
const cors = require('cors');
const {
  sqliteReady,
  startSmtpServer,
  stopSmtpServer,
  restartSmtpServer,
  getSmtpStatus,
  getSmtpRuntimeInfo,
  getEmailSummary,
  getEmailById,
  getUniqueSenders,
  clearInbox,
  markEmailAsRead,
  markEmailAsArchived,
  markEmailsAsDeleted,
  updateEmailsReadStatus
} = require('./smtp-server');

const EXPRESS_PORT = Number(process.env.EXPRESS_PORT) || 3000;

const app = express();
app.use(cors());
app.use(express.json());
const STATIC_DIR = path.join(__dirname, 'static');
app.use(express.static(STATIC_DIR, { index: 'index.html' }));

// Endpoint to get all emails (Inbox List)
app.get('/api/emails', async (req, res) => {
  try {
    const page = Number.parseInt(req.query.page, 10) || 1;
    const limit = Number.parseInt(req.query.limit, 10) || 20;
    const order = typeof req.query.order === 'string' ? req.query.order : 'desc';
    const sender = typeof req.query.sender === 'string' ? req.query.sender : '';
    const keyword = typeof req.query.keyword === 'string' ? req.query.keyword : '';

    const summary = await getEmailSummary({
      page,
      limit,
      order,
      sender,
      keyword
    });
    res.json(summary);
  } catch (err) {
    res.status(500).json({ error: `Failed to fetch emails: ${err.message}` });
  }
});

// Endpoint to get a single full email (including body & attachments)
app.get('/api/emails/:id', async (req, res) => {
  try {
    const email = await getEmailById(req.params.id);
    if (!email) return res.status(404).json({ error: "Email not found" });
    res.json(email);
  } catch (err) {
    res.status(500).json({ error: `Failed to fetch email detail: ${err.message}` });
  }
});

// Endpoint to get unique senders from emails
app.get('/api/senders', async (req, res) => {
  try {
    const senders = await getUniqueSenders();
    res.json(senders);
  } catch (err) {
    res.status(500).json({ error: `Failed to fetch senders: ${err.message}` });
  }
});

// Endpoint to mark an email as read
app.patch('/api/emails/:id/read', async (req, res) => {
  try {
    const wasUpdated = await markEmailAsRead(req.params.id);
    if (!wasUpdated) {
      return res.status(404).json({ error: 'Email not found' });
    }

    res.json({ message: 'Email marked as read' });
  } catch (err) {
    res.status(500).json({ error: `Failed to update email status: ${err.message}` });
  }
});

// Endpoint to mark an email as archived
app.patch('/api/emails/:id/archive', async (req, res) => {
  try {
    const wasUpdated = await markEmailAsArchived(req.params.id);
    if (!wasUpdated) {
      return res.status(404).json({ error: 'Email not found' });
    }

    res.json({ message: 'Email archived' });
  } catch (err) {
    res.status(500).json({ error: `Failed to archive email: ${err.message}` });
  }
});

// Endpoint to soft-delete emails by ids
app.delete('/api/emails', async (req, res) => {
  try {
    const ids = req.body && Array.isArray(req.body.ids) ? req.body.ids : [];
    if (!ids.length) {
      return res.status(400).json({ error: 'ids is required and must be a non-empty array' });
    }

    const deletedCount = await markEmailsAsDeleted(ids);
    res.json({
      message: 'Emails marked as deleted',
      deletedCount
    });
  } catch (err) {
    res.status(500).json({ error: `Failed to delete emails: ${err.message}` });
  }
});

// Endpoint to batch update email read/unread status by ids
app.patch('/api/emails/status', async (req, res) => {
  try {
    const ids = req.body && Array.isArray(req.body.ids) ? req.body.ids : [];
    const status = req.body && typeof req.body.status === 'string' ? req.body.status.toLowerCase() : '';

    if (!ids.length) {
      return res.status(400).json({ error: 'ids is required and must be a non-empty array' });
    }

    if (status !== 'read' && status !== 'unread') {
      return res.status(400).json({ error: "status must be either 'read' or 'unread'" });
    }

    const updatedCount = await updateEmailsReadStatus(ids, status);
    res.json({
      message: `Emails marked as ${status}`,
      updatedCount
    });
  } catch (err) {
    res.status(500).json({ error: `Failed to update email status: ${err.message}` });
  }
});

// Endpoint to get SMTP server status
app.get('/api/smtp/status', (req, res) => {
  res.json(getSmtpRuntimeInfo());
});

// Endpoint to start SMTP server
app.post('/api/smtp/start', async (req, res) => {
  try {
    const result = await startSmtpServer();
    res.json(result);
  } catch (err) {
    res.status(500).json({
      status: getSmtpStatus(),
      error: `Failed to start SMTP server: ${err.message}`
    });
  }
});

// Endpoint to stop SMTP server
app.post('/api/smtp/stop', async (req, res) => {
  try {
    const result = await stopSmtpServer();
    res.json(result);
  } catch (err) {
    res.status(500).json({
      status: getSmtpStatus(),
      error: `Failed to stop SMTP server: ${err.message}`
    });
  }
});

// Endpoint to restart SMTP server
app.post('/api/smtp/restart', async (req, res) => {
  try {
    const result = await restartSmtpServer();
    res.json({
      status: getSmtpStatus(),
      message: 'SMTP server restarted',
      details: result
    });
  } catch (err) {
    res.status(500).json({
      status: getSmtpStatus(),
      error: `Failed to restart SMTP server: ${err.message}`
    });
  }
});

app.listen(EXPRESS_PORT, () => {
  console.log(`🌐 Express API Server running at http://localhost:${EXPRESS_PORT}`);
  sqliteReady
    .then(() => startSmtpServer())
    .catch((err) => {
      console.error('Failed to initialize SQLite and auto-start SMTP server:', err.message);
    });
});
