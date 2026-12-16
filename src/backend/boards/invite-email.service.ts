import { isBoardInviteToken } from '../../shared/api/invitationToken';
import { validateEmail } from '../validation';
import { config } from '../config';
import { sendSmtpMail, smtpEnabled, smtpFromAddress, smtpMailer } from '../mail/smtp';

const plainText = (value: any, fallback: any) => String(value || fallback)
  .replace(/[\r\n\t]+/g, ' ')
  .split('').filter(character => {
    const code = character.charCodeAt(0);
    return code > 31 && code !== 127;
  }).join('')
  .trim()
  .slice(0, 200);

export const inviteEmailEnabled = smtpEnabled;

export const isBoardInviteEmail = (email: string) => !validateEmail(email)
  && !/[\s,;<>()[\]"\\]/u.test(email)
  && Array.from(email, char => char.charCodeAt(0)).every(unit => unit > 32 && unit !== 127);

export const sendBoardInviteEmail = async ({ email, token, boardId, boardTitle, role, inviterName }: any) => {
  if (typeof email !== 'string' || !isBoardInviteEmail(email) || !isBoardInviteToken(token)) return false;
  const mailer = smtpMailer();
  if (!mailer) return false;
  const recipient = email;
  const safeRole = role === 'editor' ? 'Editor' : 'Viewer';
  const safeBoardTitle = plainText(boardTitle, 'a board');
  const safeInviterName = plainText(inviterName, 'A Milaboard user');
  const inviteUrl = new URL(`/${encodeURIComponent(boardId)}`, config.publicOrigin);
  inviteUrl.searchParams.set('p', token);
  const result = await sendSmtpMail(mailer, {
    from: smtpFromAddress(),
    to: { name: '', address: recipient },
    subject: `${safeInviterName} invited you to a Milaboard board`,
    text: `${safeInviterName} invited you to access “${safeBoardTitle}” as a ${safeRole}.\n\nOpen this link to accept the invitation. It expires seven days after it was created.\n\n${inviteUrl}\n\nIf you did not expect this invitation, you can ignore this email.`,
    disableFileAccess: true,
    disableUrlAccess: true
  });
  const accepted = Array.isArray(result.accepted)
    && result.accepted.some((address: any) => String(address).toLowerCase() === recipient.toLowerCase());
  const rejected = Array.isArray(result.rejected)
    && result.rejected.some((address: any) => String(address).toLowerCase() === recipient.toLowerCase());
  return accepted && !rejected;
};
