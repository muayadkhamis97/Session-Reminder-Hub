import { describe, expect, it } from 'vitest';
import type { Session } from '@workspace/api-client-react';
import { buildWhatsAppMessage, getWhatsAppShareUrl } from './whatsapp-share';

const session = {
  id: 42,
  titleEn: 'CV & LinkedIn',
  titleAr: 'السيرة الذاتية ولينكدإن',
  cityEn: 'Homs',
  cityAr: 'حمص',
  sessionDate: '2026-11-25',
  startTime: '16:00',
  endTime: '17:30',
  startsAt: null,
  recordingUrl: 'https://drive.google.com/file/d/private/preview',
  zoomUrl: 'https://zoom.us/j/private',
} as unknown as Session;

describe('manual WhatsApp sharing', () => {
  it('prepares a bilingual reminder with Damascus times and a public session link', () => {
    const message = buildWhatsAppMessage(session, 'reminder');
    expect(message).toContain('Session reminder');
    expect(message).toContain('تذكير بالجلسة');
    expect(message).toContain('4:00');
    expect(message).toContain('Damascus time');
    expect(message).toContain('بتوقيت دمشق');
    expect(message).toContain('https://stw-portal.replit.app/sessions/42');
    expect(message).toContain('Homs');
    expect(message).toContain('حمص');
    expect(message).toContain('approved participants');
  });
  it('announces recordings without leaking Drive, Zoom or access tokens', () => {
    const message = buildWhatsAppMessage(session, 'recording');
    expect(message).toContain('Recording now available');
    expect(message).toContain('التسجيل متاح الآن');
    expect(message).not.toMatch(/drive\.google|zoom\.us|token=|replit\.dev/);
  });
  it('encodes the full bilingual message in the recipient-free WhatsApp share URL', () => {
    const message = buildWhatsAppMessage(session, 'reminder');
    const url = new URL(getWhatsAppShareUrl(message));
    expect(url.origin).toBe('https://wa.me');
    expect(url.pathname).toBe('/');
    expect(url.searchParams.get('text')).toBe(message);
    expect(url.searchParams.has('phone')).toBe(false);
  });
});
