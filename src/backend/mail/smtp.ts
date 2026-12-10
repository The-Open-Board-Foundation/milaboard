import { readFileSync } from 'node:fs';
import nodemailer from 'nodemailer';
import { getEffectiveSmtpConfig } from '../integrations/sign-in-config';

let cachedKey = '';
let cachedMailer: ReturnType<typeof nodemailer.createTransport> | null = null;

export const smtpEnabled = () => getEffectiveSmtpConfig().enabled;

export const smtpFromAddress = () => getEffectiveSmtpConfig().from;

// The transport is rebuilt when the effective settings change.
export const smtpMailer = () => {
  const smtp = getEffectiveSmtpConfig();
  if (!smtp.enabled) return null;
  const key = JSON.stringify([smtp.host, smtp.port, smtp.tls, smtp.user, smtp.password, smtp.tlsCaPath, smtp.tlsCa]);
  if (cachedMailer && key === cachedKey) return cachedMailer;
  const ca = smtp.tlsCaPath ? readFileSync(smtp.tlsCaPath) : smtp.tlsCa || undefined;
  cachedMailer?.close();
  cachedMailer = nodemailer.createTransport({
    host: smtp.host,
    port: smtp.port,
    secure: smtp.tls === 'implicit',
    requireTLS: smtp.tls === 'starttls',
    auth: smtp.user ? { user: smtp.user, pass: smtp.password } : undefined,
    tls: { rejectUnauthorized: true, ...(ca ? { ca } : {}) },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000
  });
  cachedKey = key;
  return cachedMailer;
};
