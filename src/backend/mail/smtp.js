import { readFileSync } from 'node:fs';
import nodemailer from 'nodemailer';
import { config } from '../config.js';

const smtpReady = Boolean(config.publicOrigin && config.passwordResetSmtpHost && config.passwordResetFrom);

export const smtpEnabled = smtpReady;

export const smtpMailer = smtpReady ? nodemailer.createTransport({
  host: config.passwordResetSmtpHost,
  port: config.passwordResetSmtpPort,
  secure: config.passwordResetSmtpTls === 'implicit',
  requireTLS: config.passwordResetSmtpTls === 'starttls',
  auth: config.passwordResetSmtpUser
    ? { user: config.passwordResetSmtpUser, pass: config.passwordResetSmtpPassword }
    : undefined,
  tls: {
    rejectUnauthorized: true,
    ...(config.passwordResetSmtpTlsCa ? { ca: readFileSync(config.passwordResetSmtpTlsCa) } : {})
  },
  connectionTimeout: 10_000,
  greetingTimeout: 10_000,
  socketTimeout: 15_000
}) : null;
