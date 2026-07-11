const nodemailer = require("nodemailer");
require('dotenv').config();

const SMTP_PORT = Number(process.env.SMTP_PORT) || 2525;
const SMTP_AUTH_USERNAME = process.env.SMTP_AUTH_USERNAME || 'dev-user';
const SMTP_AUTH_PASSWORD = process.env.SMTP_AUTH_PASSWORD || 'dev-pass';

async function testMail() {
  const transporter = nodemailer.createTransport({
    host: "localhost",
    port: SMTP_PORT,
    secure: false, // TLS disabled
    auth: {
      user: SMTP_AUTH_USERNAME,
      pass: SMTP_AUTH_PASSWORD
    }
  });

  let info = await transporter.sendMail({
    from: '"Tester" <test@example.com>',
    to: "user@example.com", 
    subject: "Email with Attachments!", 
    text: "Please find the dev files attached.", 
    attachments: [
      {   
        // Test 1: A simple text file created on the fly
        filename: 'hello-world.txt',
        content: 'This is the content of your local test attachment!'
      },
      {   
        // Test 2: You can also pass an actual file path if you have one
        filename: 'README.md',
        path: './README.md' // URL or local path
      }
    ]
  });

  console.log("Message sent: %s", info.messageId);
}

testMail();
