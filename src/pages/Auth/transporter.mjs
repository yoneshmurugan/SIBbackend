import nodemailer from 'nodemailer';
import dotenv from 'dotenv';
dotenv.config();

const gmailUser = process.env.GMAIL?.trim();
const gmailPass = process.env.APP_PASSWORD?.trim();

const hasCredentials = Boolean(gmailUser && gmailPass);

if (!hasCredentials) {
  console.warn('Email transporter disabled: GMAIL and/or APP_PASSWORD environment variables are missing.');
}

const transporter = hasCredentials
  ? nodemailer.createTransport({
      service: 'gmail',
      auth: {
        user: gmailUser,
        pass: gmailPass
      },
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 10000
    })
  : {
      sendMail: async () => {
        throw new Error('Email service is not configured: missing GMAIL or APP_PASSWORD');
      },
      verify: async () => {
        throw new Error('Email service is not configured: missing GMAIL or APP_PASSWORD');
      }
    };

export default transporter;
