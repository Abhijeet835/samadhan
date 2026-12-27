import { createHash } from 'node:crypto';

// Same sendMail contract as Nodemailer. Restrict messages to the fields that
// Samadhan generates and never log the raw provider response or recipient.
export function resendTransport(apiKey, request = fetch) {
  return {
    async sendMail({ from, to, subject, text, html, messageId }) {
      const headers = { 'Content-Type': 'application/json', Authorization: 'Bearer ' + apiKey };
      // Each queue record has a stable Message-ID. Separate override deliveries
      // from actual recipients, and never reuse a key across verification codes.
      if (messageId) {
        headers['Idempotency-Key'] = createHash('sha256').update(JSON.stringify([messageId, to])).digest('hex');
      }
      const response = await request('https://api.resend.com/emails', {
        method: 'POST', headers, redirect: 'error', signal: AbortSignal.timeout(15_000),
        body: JSON.stringify({ from, to: [to], subject, text, html }),
      });
      if (!response.ok) {
        await response.body?.cancel();
        const error = new Error('Email delivery not confirmed');
        // A timeout, in-flight duplicate, or provider outage might have occurred
        // after acceptance. Preserve the queue's uncertain-delivery safeguard.
        if (response.status >= 400 && response.status < 500 && ![408, 409].includes(response.status)) {
          error.responseCode = response.status;
          error.retryable = response.status === 429;
        }
        throw error;
      }
      const { id } = await response.json();
      if (typeof id !== 'string' || !id) throw new Error('Email delivery not confirmed');
      return { messageId: id, rejected: [] };
    },
  };
}
