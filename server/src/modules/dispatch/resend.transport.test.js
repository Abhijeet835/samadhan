import { describe, expect, it, vi } from 'vitest';
import { resendTransport } from './resend.transport.js';

const mail = {
  from: 'Samadhan <sender@example.org>', to: 'member@example.org', subject: 'Your visit',
  text: 'See the booking', html: '<p>See the booking</p>',
};

describe('HTTPS mail transport', () => {
  it('submits only generated content, with stable per-recipient keys for retried deliveries', async () => {
    const request = vi.fn(async () => Response.json({ id: 'mail-42' }));
    const transport = resendTransport('fixture', request);
    const message = { ...mail, messageId: '<booking-1@example.org>', internal: 'never send' };
    await expect(transport.sendMail(message)).resolves.toEqual({ messageId: 'mail-42', rejected: [] });
    await transport.sendMail(message);
    await transport.sendMail({ ...message, to: 'other@example.org' });
    await transport.sendMail(mail);
    const [endpoint, options] = request.mock.calls[0];
    expect(endpoint).toBe('https://api.resend.com/emails');
    expect(options).toMatchObject({ method: 'POST', redirect: 'error', headers: { Authorization: 'Bearer fixture' } });
    expect(JSON.parse(options.body)).toEqual({ ...mail, to: [mail.to] });
    const keys = request.mock.calls.map(([, opts]) => opts.headers['Idempotency-Key']);
    expect(keys[0]).toBeTruthy();
    expect(keys[0]).toBe(keys[1]);
    expect(keys[2]).not.toBe(keys[1]);
    expect(keys[3]).toBeUndefined();
  });

  it.each([400, 401, 422, 429])('classifies a known rejection %i without logging the response', async status => {
    const transport = resendTransport('fixture', async () => new Response('private details', { status }));
    await expect(transport.sendMail(mail)).rejects.toMatchObject({
      message: 'Email delivery not confirmed', responseCode: status, retryable: status === 429,
    });
  });

  it.each([200, 408, 409, 500, 503])('leaves ambiguous responses %i for review', async status => {
    const transport = resendTransport('fixture', async () => Response.json({}, { status }));
    await expect(transport.sendMail(mail)).rejects.not.toHaveProperty('responseCode');
  });
});
