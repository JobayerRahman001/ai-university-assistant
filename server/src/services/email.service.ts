import { config } from '../config.js';
import { logger } from '../utils/logger.js';

export interface EmailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
}

export interface EmailSendResult {
  delivered: boolean;
  provider: string;
  /** Development only: the verification URL when the console provider is used. */
  devUrl?: string;
  error?: string;
}

/**
 * Email delivery. Two providers:
 *  - console: development only. Logs the message; never fakes production delivery.
 *  - resend:  production HTTP provider (https://resend.com). Requires EMAIL_API_KEY.
 * The API key never leaves the server and is never included in any response.
 */
export async function sendEmail(message: EmailMessage): Promise<EmailSendResult> {
  if (config.email.provider === 'resend') {
    return sendViaResend(message);
  }
  return sendViaConsole(message);
}

async function sendViaConsole(message: EmailMessage): Promise<EmailSendResult> {
  logger.info(
    `[email:console] DEV MODE — email not really delivered. To: ${message.to} | Subject: ${message.subject}\n` +
      `[email:console] ---- message text ----\n${message.text}\n[email:console] ---- end ----`,
  );
  return { delivered: false, provider: 'console', devUrl: extractDevUrl(message.text) };
}

/** Pulls the first https:// URL out of the text body so the dev journey can use it. */
function extractDevUrl(text: string): string | undefined {
  const match = text.match(/https:\/\/\S+/);
  return match ? match[0] : undefined;
}

async function sendViaResend(message: EmailMessage): Promise<EmailSendResult> {
  if (!config.email.apiKey) {
    logger.error('[email:resend] EMAIL_API_KEY is not set — refusing to pretend the email was delivered');
    return { delivered: false, provider: 'resend', error: 'Email provider is not configured (EMAIL_API_KEY missing)' };
  }
  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.email.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: config.email.from,
        to: [message.to],
        subject: message.subject,
        html: message.html,
        text: message.text,
      }),
    });
    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      logger.error(`[email:resend] HTTP ${response.status}: ${detail.slice(0, 300)}`);
      return { delivered: false, provider: 'resend', error: `Email provider returned HTTP ${response.status}` };
    }
    logger.info(`[email:resend] Delivered to ${message.to}`);
    return { delivered: true, provider: 'resend' };
  } catch (err) {
    logger.error('[email:resend] request failed', err instanceof Error ? err.message : String(err));
    return { delivered: false, provider: 'resend', error: 'Email provider is unreachable' };
  }
}

export function verificationEmailBody(name: string, verifyUrl: string): { subject: string; html: string; text: string } {
  const subject = 'Verify your email — AI University Assistant';
  const text = `Hi ${name},\n\nWelcome to AI University Assistant — an independent academic productivity platform.\n\nVerify your email address:\n${verifyUrl}\n\nThis link expires in 24 hours and can be used once.\n\nIf you did not create an account, you can ignore this email.`;
  const html = `<p>Hi ${escapeHtml(name)},</p>
<p>Welcome to <strong>AI University Assistant</strong> — an independent academic productivity platform.</p>
<p><a href="${verifyUrl}">Verify your email address</a></p>
<p style="color:#64748b;font-size:12px">This link expires in 24 hours and can be used once. If you did not create an account, you can ignore this email.</p>`;
  return { subject, html, text };
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
