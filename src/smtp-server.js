const fs = require('fs');
const path = require('path');
const { SMTPServer } = require('smtp-server');
const { simpleParser } = require('mailparser');
const {
    ready: sqliteReady,
    saveEmail,
    getEmailSummary,
    getEmailById,
    getUniqueSenders,
    clearInbox,
    markEmailAsRead,
    markEmailAsArchived,
    markEmailsAsDeleted,
    updateEmailsReadStatus
} = require('./email-service');

const SMTP_PORT = Number(process.env.SMTP_PORT) || 2525;
const SMTP_AUTH_USERNAME = process.env.SMTP_AUTH_USERNAME || 'dev-user';
const SMTP_AUTH_PASSWORD = process.env.SMTP_AUTH_PASSWORD || 'dev-pass';

const ATTACH_DIR = path.isAbsolute(process.env.ATTACH_DIR || '')
    ? process.env.ATTACH_DIR
    : path.join(__dirname, process.env.ATTACH_DIR || '.temp/attachments');

if (!fs.existsSync(ATTACH_DIR)) {
    fs.mkdirSync(ATTACH_DIR, { recursive: true });
}

let smtpServerRunning = false;
let smtpServerStarting = false;
let smtpServerStopping = false;

const smtpServer = new SMTPServer({
    secure: false,
    disabledCommands: ['STARTTLS'],

    onAuth(auth, session, callback) {
        console.log(`🔑 Auth attempt for user: ${auth.username}`);
        if (auth.username !== SMTP_AUTH_USERNAME || auth.password !== SMTP_AUTH_PASSWORD) {
            const err = new Error('Invalid username or password');
            err.responseCode = 535;
            return callback(err);
        }
        return callback(null, { user: auth.username });
    },

    onData(stream, session, callback) {
        // // 1. Client Address (The app sending the mail)
        // const clientIp = session.remoteAddress; // e.g., "127.0.0.1"
        // const clientPort = session.remotePort;   // e.g., 54321
        // // 2. Server Address (Your dev SMTP server)
        // const serverIp = session.localAddress;   // e.g., "127.0.0.1" or "::1"
        // const serverPort = session.localPort;     // e.g., 2525
        simpleParser(stream)
            .then(async (parsed) => {
                console.log('\n=== New Email Received ===');
                console.log(`Subject: ${parsed.subject}`);
                const emailData = {
                    id: `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
                    from: parsed.from.text,
                    to: parsed.to.text,
                    subject: parsed.subject,
                    text: parsed.text,
                    html: parsed.html || parsed.textAsHtml,
                    date: parsed.date || new Date(),
                    attachments: (parsed.attachments || []).map((att) => ({
                        filename: att.filename,
                        contentType: att.contentType,
                        size: att.size,
                        content: att.content.toString('base64')
                    }))
                };

                await saveEmail(emailData);
                console.log('📩 SMTP: Received email', emailData);
                console.log('===========================\n');
                callback();
            })
            .catch((err) => {
                console.error('Parsing error:', err);
                callback(err);
            });
    }
});

function getSmtpStatus() {
    if (smtpServerStarting) return 'starting';
    if (smtpServerStopping) return 'stopping';
    return smtpServerRunning ? 'running' : 'stopped';
}

function getSmtpRuntimeInfo() {
    return {
        status: getSmtpStatus(),
        running: smtpServerRunning,
        port: SMTP_PORT
    };
}

function startSmtpServer() {
    return new Promise((resolve, reject) => {
        if (smtpServerRunning) {
            return resolve({ status: getSmtpStatus(), message: 'SMTP server is already running' });
        }

        if (smtpServerStarting) {
            return resolve({ status: getSmtpStatus(), message: 'SMTP server is already starting' });
        }

        smtpServerStarting = true;

        const onStartError = (err) => {
            smtpServerStarting = false;
            smtpServer.off('error', onStartError);
            reject(err);
        };

        smtpServer.once('error', onStartError);
        smtpServer.listen(SMTP_PORT, () => {
            smtpServerStarting = false;
            smtpServerRunning = true;
            smtpServer.off('error', onStartError);
            console.log(`🚀 Dev SMTP Server running on port ${SMTP_PORT}`);
            resolve({ status: getSmtpStatus(), message: 'SMTP server started' });
        });
    });
}

function stopSmtpServer() {
    return new Promise((resolve, reject) => {
        if (!smtpServerRunning) {
            return resolve({ status: getSmtpStatus(), message: 'SMTP server is already stopped' });
        }

        if (smtpServerStopping) {
            return resolve({ status: getSmtpStatus(), message: 'SMTP server is already stopping' });
        }

        smtpServerStopping = true;
        smtpServer.close((err) => {
            smtpServerStopping = false;
            if (err) {
                return reject(err);
            }

            smtpServerRunning = false;
            console.log('🛑 SMTP server stopped');
            resolve({ status: getSmtpStatus(), message: 'SMTP server stopped' });
        });
    });
}

async function restartSmtpServer() {
    if (smtpServerRunning || smtpServerStopping) {
        await stopSmtpServer();
    }
    return startSmtpServer();
}

module.exports = {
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
};

