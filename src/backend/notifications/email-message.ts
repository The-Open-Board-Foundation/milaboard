import { config } from '../config';
import { smtpEnabled, smtpFromAddress, smtpMailer, sendSmtpMail } from '../mail/smtp';
import { validateEmail } from '../validation';

export function notificationEmailAvailable(email?: string) {
  return smtpEnabled() && (email === undefined || (
    !validateEmail(email) && !/[\s,;<>()[\]"\\]/u.test(email)
    && Array.from(email, char => char.charCodeAt(0)).every(unit => unit > 32 && unit !== 127)
  ));
}

export function notificationEmailText(message: string) {
  return `${message}\n\nOpen Milaboard: ${new URL(config.publicOrigin).origin}\n`;
}

export async function sendNotificationEmail(email: string, subject: string, text: string) {
  if (!notificationEmailAvailable(email)) throw new Error('Email is unavailable.');
  const mailer = smtpMailer();
  if (!mailer) throw new Error('Email is unavailable.');
  const result = await sendSmtpMail(mailer, {
    from: smtpFromAddress(),
    to: { name: '', address: email },
    subject,
    text
  });
  if (!result.accepted?.length) throw new Error('The mail server did not accept the message.');
}
