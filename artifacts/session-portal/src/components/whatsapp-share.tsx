import { useState } from 'react';
import type { Session } from '@workspace/api-client-react';
import { MessageCircle } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from './ui/dialog';
import { buildWhatsAppMessage, getWhatsAppShareUrl } from '../lib/whatsapp-share';

export function WhatsAppShare({ session, language }: { session: Session; language: 'en' | 'ar' }) {
  const isAr = language === 'ar';
  const [kind, setKind] = useState<'reminder' | 'recording'>('reminder');
  const message = buildWhatsAppMessage(session, kind);
  return <Dialog>
    <DialogTrigger asChild>
      <button type="button" className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-2 text-xs font-semibold hover:bg-secondary" data-testid={`button-whatsapp-${session.id}`}>
        <MessageCircle size={13} aria-hidden="true" />{isAr ? 'مشاركة عبر واتساب' : 'Share on WhatsApp'}
      </button>
    </DialogTrigger>
    <DialogContent dir={isAr ? 'rtl' : 'ltr'} className="w-[calc(100%-2rem)] rounded-2xl">
      <DialogTitle className="pe-6">{isAr ? 'مشاركة عبر واتساب' : 'Share on WhatsApp'}</DialogTitle>
      <DialogDescription>
        {isAr
          ? 'اختر جهة الاتصال أو المجموعة داخل واتساب، ثم اضغط إرسال. مجموعات البريد الإلكتروني لا تحدد مستلمي واتساب. لا تُرسل الرسالة أو تُجدول تلقائيًا، ولا تتتبع البوابة تسليمها.'
          : 'Choose the contact or group in WhatsApp, then press Send. Email groups do not select WhatsApp recipients. This does not send or schedule automatically, and delivery is not tracked by the portal.'}
      </DialogDescription>
      <label className="text-sm font-medium" htmlFor={`whatsapp-kind-${session.id}`}>{isAr ? 'نوع الرسالة' : 'Message type'}</label>
      <select id={`whatsapp-kind-${session.id}`} value={kind} onChange={(event) => setKind(event.target.value as 'reminder' | 'recording')} className="h-11 rounded-xl border border-input bg-card px-3 text-sm text-foreground">
        <option value="reminder">{isAr ? 'تذكير بالجلسة' : 'Session reminder'}</option>
        {session.recordingUrl && <option value="recording">{isAr ? 'إعلان التسجيل' : 'Recording announcement'}</option>}
      </select>
      <label htmlFor={`whatsapp-preview-${session.id}`} className="text-sm font-medium">{isAr ? 'معاينة الرسالة بالإنجليزية والعربية' : 'English and Arabic message preview'}</label>
      <textarea id={`whatsapp-preview-${session.id}`} readOnly value={message} dir="auto" className="h-64 w-full resize-y rounded-xl border border-input bg-card p-3 text-sm leading-6 text-foreground" />
      <a href={getWhatsAppShareUrl(message)} target="_blank" rel="noopener noreferrer" className="portal-button inline-flex items-center justify-center gap-2 rounded-xl bg-primary px-4 py-3 text-sm font-semibold text-primary-foreground" data-testid={`link-open-whatsapp-${session.id}`}>
        <MessageCircle size={16} aria-hidden="true" />{isAr ? 'فتح واتساب' : 'Open WhatsApp'}
      </a>
    </DialogContent>
  </Dialog>;
}
