import type { Session } from '@workspace/api-client-react';
import { formatSessionSchedule, getSessionCity } from './session-schedule';

// Published portal URL verified through deployment metadata, not the private preview.
const PUBLIC_PORTAL_URL = 'https://stw-portal.replit.app';

export function buildWhatsAppMessage(session: Session, kind: 'reminder' | 'recording'): string {
  const sessionUrl = new URL(`/sessions/${session.id}`, PUBLIC_PORTAL_URL).href;
  const enCity = getSessionCity(session, 'en');
  const arCity = getSessionCity(session, 'ar');
  return [
    '*Skills to work Sessions Hub | مهارات للعمل*',
    '',
    kind === 'reminder' ? 'Session reminder' : 'Recording now available',
    session.titleEn || session.titleAr,
    ...(enCity ? [enCity] : []),
    ...(kind === 'reminder' ? [`${formatSessionSchedule(session, 'en')} (Damascus time)`] : []),
    kind === 'reminder' ? 'Open the portal for session details:' : 'Watch the recording on the portal:',
    sessionUrl,
    'Access is limited to approved participants eligible for this session. Use your emailed access link if needed.',
    '',
    kind === 'reminder' ? 'تذكير بالجلسة' : 'التسجيل متاح الآن',
    session.titleAr || session.titleEn,
    ...(arCity ? [arCity] : []),
    ...(kind === 'reminder' ? [`${formatSessionSchedule(session, 'ar')} (بتوقيت دمشق)`] : []),
    kind === 'reminder' ? 'افتح البوابة للاطلاع على تفاصيل الجلسة:' : 'شاهد التسجيل على البوابة:',
    sessionUrl,
    'الوصول متاح فقط للمشاركين الموافق عليهم والمؤهلين لهذه الجلسة. استخدم رابط الدخول المرسل إلى بريدك عند الحاجة.',
  ].join('\n');
}

export function getWhatsAppShareUrl(message: string): string {
  return `https://wa.me/?text=${encodeURIComponent(message)}`;
}
