import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import { ClerkProvider, SignIn, SignUp, Show, useClerk, useUser } from '@clerk/react';
import { publishableKeyFromHost } from '@clerk/react/internal';
import { shadcn } from '@clerk/themes';
import { arSA, enUS } from '@clerk/localizations';
import {
  Activity, ArrowDownLeft, ArrowLeft, ArrowRight, ArrowUpRight, Bell, BookOpen,
  FileVideo2, Globe2, LayoutDashboard, LoaderCircle, LockKeyhole, Mail, Menu,
  Plus, Search, Send, ShieldCheck, Sparkles, Users, X,
  AlertTriangle, CalendarDays, Check, ChevronRight, CircleHelp, Clock3, ExternalLink, Download, Trash2,
} from 'lucide-react';
import {
  getGetAdminOverviewQueryKey,
  getGetAdminGmailStatusQueryKey,
  getListAdminCcPresetsQueryKey,
  getGetAdminSessionAnnouncementRecipientCountQueryKey,
  getGetAdminSessionAnnouncementStatusQueryKey,
  useGetAdminAnnouncementFailedRecipients,
  getGetAdminSessionReminderStatusQueryKey,
  getGetAdminTeamAccessQueryKey,
  getGetSessionAnalyticsQueryKey,
  getGetSessionQueryKey,
  getHealthCheckQueryKey,
  getListAdminEmailGroupsQueryKey,
  getListParticipantsQueryKey,
  getListSessionsQueryKey,
  useCreateSession,
  useDisconnectAdminGmail,
  useDeleteSession,
  useGetAdminGmailStatus,
  useListAdminCcPresets,
  useGetAdminOverview,
  useGetAdminSessionAnnouncementRecipientCount,
  useGetAdminSessionAnnouncementStatus,
  useGetAdminSessionReminderStatus,
  useGetAdminTeamAccess,
  useGetSession,
  useGetSessionAnalytics,
  useHealthCheck,
  useListParticipants,
  useListSessions,
  useListAdminEmailGroups,
  useApproveAdminParticipant,
  useRecordViewingTime,
  useRegisterParticipant,
  useVerifyParticipantAccess,
  useSendAnnouncement,
  useInvitePortalAdmin,
  useUpdateSession,
  useCreateAdminCcPreset,
  useDeleteAdminCcPreset,
  useUpdateAdminCcPreset,
  type AdminAccessEntry,
  type Participant,
  type Session,
  type SessionInput,
  useRetryPortalAdminInvitation,
  useRetryAdminSessionReminders,
  useResendParticipantVerification,
  getListAdminReminderFailuresQueryKey,
  useListAdminReminderFailures,
  type AdminReminderFailure,
  type AnnouncementResult,
  type FailedAnnouncementRecipient,
  type CcPreset,
} from '@workspace/api-client-react';
import {
  formatSessionSchedule,
  getSessionCity,
  getSessionDeliveryType,
  getSessionSortTime,
  getSessionVenue,
  getZoomAvailabilityWindow,
  isZoomLinkVisible,
  isSessionPast,
} from '@/lib/session-schedule';
import { Link, Route, Switch, useLocation, useParams, Router as WouterRouter } from 'wouter';
import NotFound from '@/pages/not-found';
import { ParticipantGovernorate } from '@/components/participant-governorate';
import { PORTAL_GOVERNORATES } from '@/lib/governorates';
import { BulkGovernorateImport } from '@/components/bulk-governorate-import';
import { CcAddressField, isValidCcInput } from '@/components/cc-address-field';
import { CcPresetField } from '@/components/cc-preset-field';
import { EmailGroupMultiSelect } from '@/components/email-group-multi-select';
import { RemovePortalMember } from '@/components/remove-portal-member';
import { useImportSessionZoomLinks } from '@workspace/api-client-react';
import { ErrorBoundary } from '@/components/error-boundary';
import { Toaster } from '@/components/ui/toaster';
import { TooltipProvider } from '@/components/ui/tooltip';
import { AdminEmailGroups } from '@/components/admin-email-groups';
import { WhatsAppShare } from '@/components/whatsapp-share';
import { workshopScheduleImport } from '@/lib/workshop-schedule-import';

function getSessionTargetGovernorates(
  session: Pick<Session, 'targetGovernorates' | 'allGovernorates' | 'cityEn' | 'cityAr'>,
) {
  if (session.allGovernorates) return PORTAL_GOVERNORATES.map((item) => item.en);
  if (session.targetGovernorates?.length) return session.targetGovernorates;
  const legacyLocation = PORTAL_GOVERNORATES.find((item) =>
    item.en.toLocaleLowerCase() === session.cityEn?.trim().toLocaleLowerCase() ||
    item.ar === session.cityAr?.trim(),
  );
  return legacyLocation ? [legacyLocation.en] : [];
}

function getSessionTargetGovernorateLabels(
  session: Pick<Session, 'targetGovernorates' | 'allGovernorates' | 'cityEn' | 'cityAr'>,
  language: Language,
) {
  return getSessionTargetGovernorates(session).map((target) => {
    const match = PORTAL_GOVERNORATES.find(
      (item) => item.en.toLocaleLowerCase() === target.trim().toLocaleLowerCase() || item.ar === target.trim(),
    );
    return language === 'ar' ? match?.ar ?? target : match?.en ?? target;
  });
}

function sessionAudienceDescription(session: Session, language: Language) {
  const targets = getSessionTargetGovernorates(session);
  if (targets.length === PORTAL_GOVERNORATES.length) {
    return language === 'ar' ? 'من جميع المحافظات' : 'across all governorates';
  }
  const labels = getSessionTargetGovernorateLabels(session, language);
  if (!labels.length) return language === 'ar' ? 'في المحافظة المطابقة' : 'in the matching governorate';
  return language === 'ar'
    ? `في ${labels.join('، ')}`
    : `in ${labels.join(', ')}`;
}

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false, staleTime: 20_000 } },
});
const clerkPubKey = publishableKeyFromHost(
  window.location.hostname,
  import.meta.env.VITE_CLERK_PUBLISHABLE_KEY,
);
const clerkProxyUrl = import.meta.env.VITE_CLERK_PROXY_URL;
const basePath = import.meta.env.BASE_URL.replace(/\/$/, '');
const PARTICIPANT_VERIFICATION_RESEND_SECONDS = 60;
const clerkAppearance = {
  theme: shadcn,
  cssLayerName: 'clerk',
  options: {
    logoPlacement: 'inside' as const,
    logoLinkUrl: basePath || '/',
    logoImageUrl: `${window.location.origin}${basePath}/jusoor-mark.png`,
  },
  variables: {
    colorPrimary: '#C0212E',
    colorForeground: '#111111',
    colorMutedForeground: '#626262',
    colorDanger: '#C0212E',
    colorBackground: '#ffffff',
    colorInput: '#ffffff',
    colorInputForeground: '#111111',
    colorNeutral: '#111111',
    fontFamily: '"Manrope", "Noto Sans Arabic", sans-serif',
    borderRadius: '0.65rem',
  },
  elements: {
    rootBox: 'w-full flex justify-center',
    cardBox: 'bg-white rounded-2xl w-[440px] max-w-full overflow-hidden',
    card: '!shadow-none !border-0 !bg-transparent !rounded-none',
    footer: '!shadow-none !border-0 !bg-transparent !rounded-none',
    headerTitle: 'text-[#111111] font-semibold',
    headerSubtitle: 'text-[#626262]',
    socialButtonsBlockButtonText: 'text-[#111111]',
    formFieldLabel: 'text-[#111111]',
    footerActionLink: 'text-[#C0212E]',
    footerActionText: 'text-[#626262]',
    dividerText: 'text-[#626262]',
    identityPreviewEditButton: 'text-[#C0212E]',
    formFieldSuccessText: 'text-[#C0212E]',
    alertText: 'text-[#111111]',
    logoBox: '!flex !h-[74px] !w-[74px] items-center justify-center rounded-lg overflow-hidden bg-[#C0212E]',
    logoImage: '!h-[58px] !w-[34px] select-none object-contain [-webkit-user-drag:none]',
    socialButtonsBlockButton: 'border border-[#dedede] rounded-lg',
    formButtonPrimary: 'bg-[#C0212E] text-white rounded-lg',
    formFieldInput: 'bg-white border-[#dedede] text-[#111111] rounded-lg',
    footerAction: 'text-[#111111]',
    dividerLine: 'bg-[#dedede]',
    alert: 'bg-[#fff1f2] border-[#edc1c5] rounded-lg',
    otpCodeFieldInput: 'bg-white border-[#dedede] text-[#111111] rounded-lg',
    formFieldRow: 'text-[#111111]',
    main: 'text-[#111111]',
  },
};

if (!clerkPubKey) {
  throw new Error('Missing VITE_CLERK_PUBLISHABLE_KEY for the administrator sign-in.');
}
type Language = 'en' | 'ar';

const copy = {
  en: {
    eyebrow: 'A place to keep learning',
    title: 'Learning moves\nwhen we share it.',
    intro: 'A welcoming home for our program sessions, recordings, and the people learning alongside you.',
    register: 'Join the program',
    name: 'Your name',
    email: 'Email address',
    join: 'Register',
    joining: 'Saving your place…',
    registered: 'You’re on the list',
    registeredBody: 'Your email is verified. Session updates will arrive in your inbox.',
    pendingApproval: 'Your request is with the program team',
    pendingApprovalBody: 'We’ve received your registration request. The session schedule and recordings will become available after approval. An access link will be emailed only after a program administrator approves your request.',
    approvalRequired: 'The session schedule is for approved participants.',
    approvalRequiredBody: 'Request access above. The program team will review it, then email your access link if approved.',
    accessDenied: 'You don’t have access to sessions right now.',
    accessDeniedBody: 'Only approved participants can view the session list. If you’re waiting for approval, the program team will email you an access link. If you’ve already been approved, use the latest link from your email or contact the program team.',
    verifyNeeded: 'Check your inbox',
    verifyBody: 'Open the link we emailed you to verify your address and start recording viewing activity.',
    resendApprovalHelp: 'If your request has been approved, you can request another access link here.',
    resend: 'Request another link',
    resending: 'Sending…',
    resendWait: 'You can request another verification link in {seconds} seconds.',
    resendSent: 'If this address can receive a link, it will arrive shortly. You can request another in {seconds} seconds.',
    resendError: 'We could not request another link. Please try again.',
    verifySuccess: 'Your email is verified. You can now view session recordings.',
    verifyFailure: 'This verification link is invalid or expired. Register again to request a new link.',
    sessions: 'Sessions',
    sessionsIntro: 'Live gatherings and recordings, all in one place.',
    upcoming: 'Coming up',
    recordings: 'Recordings',
    previous: 'Past sessions',
    pastSession: 'Past session',
    city: 'City',
    delivery: 'Format',
    venue: 'Venue',
    startTime: 'Start time',
    endTime: 'End time',
    online: 'Online',
    inPerson: 'In person',
    noSessions: 'The next session is taking shape.',
    noSessionsBody: 'When the program calendar is ready, you’ll find it here.',
    details: 'Session details',
    watch: 'Watch the recording',
    unavailable: 'Recording not published yet',
    admin: 'Program team',
    signIn: 'Team sign in',
    language: 'العربية',
    error: 'Something went wrong. Please try again.',
    date: 'Date and time',
    back: 'All sessions',
  },
  ar: {
    eyebrow: 'مساحة لمواصلة التعلّم',
    title: 'نتعلّم أكثر\nحين نتشارك.',
    intro: 'مساحة ترحّب بكم لمتابعة جلسات البرنامج وتسجيلاته والتعلّم معًا.',
    register: 'انضم إلى البرنامج',
    name: 'الاسم',
    email: 'البريد الإلكتروني',
    join: 'تسجيل',
    joining: 'جارٍ حفظ التسجيل…',
    registered: 'تم تسجيلك',
    registeredBody: 'تم تأكيد بريدك الإلكتروني. ستصلك تحديثات الجلسات عبر بريدك الإلكتروني.',
    pendingApproval: 'طلبك لدى فريق البرنامج',
    pendingApprovalBody: 'وصلنا طلب تسجيلك. ستظهر الجلسات والتسجيلات بعد الموافقة. لن نرسل رابط الدخول إلى بريدك الإلكتروني إلا بعد موافقة أحد مسؤولي البرنامج.',
    approvalRequired: 'جدول الجلسات مخصص للمشاركين الذين تمت الموافقة عليهم.',
    approvalRequiredBody: 'أرسل طلب الدخول أعلاه. سيراجعه فريق البرنامج، ثم يرسل رابط الدخول عبر البريد الإلكتروني عند الموافقة.',
    accessDenied: 'لا يمكنك الوصول إلى الجلسات حاليًا.',
    accessDeniedBody: 'يستطيع المشاركون الذين تمت الموافقة عليهم فقط مشاهدة قائمة الجلسات. إذا كنت بانتظار الموافقة، سيرسل فريق البرنامج رابط الدخول إلى بريدك الإلكتروني. إذا تمت الموافقة عليك سابقًا، استخدم أحدث رابط وصلك أو تواصل مع فريق البرنامج.',
    verifyNeeded: 'تحقق من بريدك الإلكتروني',
    verifyBody: 'افتح الرابط الذي أرسلناه إليك لتأكيد بريدك وبدء تسجيل نشاط المشاهدة.',
    resendApprovalHelp: 'إذا تمت الموافقة على طلبك، يمكنك طلب رابط دخول آخر من هنا.',
    resend: 'طلب رابط آخر',
    resending: 'جارٍ الإرسال…',
    resendWait: 'يمكنك طلب رابط تأكيد آخر بعد {seconds} ثانية.',
    resendSent: 'إذا كان هذا البريد مؤهلًا لاستلام رابط، فسيصل قريبًا. يمكنك طلب رابط آخر بعد {seconds} ثانية.',
    resendError: 'تعذر طلب رابط آخر. يرجى المحاولة مجددًا.',
    verifySuccess: 'تم تأكيد بريدك الإلكتروني. يمكنك الآن مشاهدة تسجيلات الجلسات.',
    verifyFailure: 'رابط التأكيد غير صالح أو انتهت صلاحيته. سجّل مجددًا لطلب رابط جديد.',
    sessions: 'الجلسات',
    sessionsIntro: 'لقاءات مباشرة وتسجيلات في مكان واحد.',
    upcoming: 'القادمة',
    recordings: 'التسجيلات',
    previous: 'الجلسات السابقة',
    pastSession: 'جلسة سابقة',
    city: 'المدينة',
    delivery: 'طريقة الحضور',
    venue: 'المكان',
    startTime: 'وقت البدء',
    endTime: 'وقت الانتهاء',
    online: 'عن بُعد',
    inPerson: 'حضوري',
    noSessions: 'نعمل على إعداد الجلسة القادمة.',
    noSessionsBody: 'ستجدون جدول البرنامج هنا عند اكتماله.',
    details: 'تفاصيل الجلسة',
    watch: 'مشاهدة التسجيل',
    unavailable: 'لم يُنشر التسجيل بعد',
    admin: 'فريق البرنامج',
    signIn: 'دخول الفريق',
    language: 'English',
    error: 'حدث خطأ ما. يرجى المحاولة مجددًا.',
    date: 'التاريخ والوقت',
    back: 'كل الجلسات',
  },
};

function useLanguage() {
  const [language, setLanguage] = useState<Language>(() => (localStorage.getItem('portal-language') === 'ar' ? 'ar' : 'en'));
  useEffect(() => {
    document.documentElement.lang = language;
    document.documentElement.dir = language === 'ar' ? 'rtl' : 'ltr';
    document.title = language === 'ar' ? 'مهارات للعمل' : 'Skills to work Sessions Hub';
  }, [language]);
  const toggleLanguage = () => {
    const next = language === 'en' ? 'ar' : 'en';
    localStorage.setItem('portal-language', next);
    window.dispatchEvent(new Event('portal-language-change'));
    setLanguage(next);
  };
  return { language, setLanguage, toggleLanguage, t: copy[language], dir: language === 'ar' ? 'rtl' as const : 'ltr' as const };
}

function formatDate(value: string, language: Language, includeTime = true) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(language === 'ar' ? 'ar' : 'en', {
    weekday: 'short', month: 'long', day: 'numeric', year: 'numeric',
    ...(includeTime ? { hour: 'numeric', minute: '2-digit' } : {}),
  }).format(date);
}

function getStoredParticipant() {
  try {
    const parsed = JSON.parse(localStorage.getItem('session-portal-participant') || 'null');
    return parsed &&
      typeof parsed.name === 'string' &&
      typeof parsed.email === 'string' &&
      typeof parsed.accessToken === 'string'
      ? parsed as { name: string; email: string; accessToken: string }
      : null;
  } catch { return null; }
}

function useParticipantAccess() {
  const queryClient = useQueryClient();
  const [participant, setParticipant] = useState(() => getStoredParticipant());
  useEffect(() => {
    const refreshParticipant = () => setParticipant(getStoredParticipant());
    window.addEventListener('session-portal-participant-change', refreshParticipant);
    return () => window.removeEventListener('session-portal-participant-change', refreshParticipant);
  }, []);
  useEffect(() => {
    if (participant?.accessToken) {
      void queryClient.invalidateQueries({ queryKey: getListSessionsQueryKey() });
      void queryClient.invalidateQueries({ predicate: (query) => {
        const key = query.queryKey[0];
        return typeof key === 'string' && key.startsWith('/api/sessions/');
      } });
      return;
    }
    queryClient.removeQueries({ predicate: (query) => {
      const key = query.queryKey[0];
      return typeof key === 'string' && (key === '/api/sessions' || key.startsWith('/api/sessions/'));
    } });
  }, [participant?.accessToken, queryClient]);
  return participant;
}

function clearParticipantAccess() {
  localStorage.removeItem('session-portal-participant');
  window.dispatchEvent(new Event('session-portal-participant-change'));
}

function TopBar({ language, onToggle }: { language: Language; onToggle: () => void }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const isAr = language === 'ar';
  return (
    <header className="relative z-30 mx-auto flex w-full max-w-[1320px] items-center justify-between px-5 py-5 md:px-10">
      <Link href="/" className="group flex items-center gap-3 text-foreground no-underline" data-testid="link-home">
        <span
          className="flex h-[74px] w-[74px] shrink-0 select-none items-center justify-center overflow-hidden rounded-lg bg-primary p-2"
          onContextMenu={(event) => event.preventDefault()}
        >
          <img
            src={`${basePath}/jusoor-mark.png`}
            alt="Jusoor"
            draggable={false}
            onDragStart={(event) => event.preventDefault()}
            className="h-full w-full object-contain"
          />
        </span>
        <span className="max-w-[150px] leading-tight md:max-w-[220px]">
          <span className={`block text-[12px] font-extrabold tracking-tight sm:text-[13px] ${isAr ? 'font-arabic' : ''}`}>{isAr ? 'مهارات للعمل' : 'Skills to work Sessions Hub'}</span>
          <span className="hidden text-[9px] uppercase tracking-[.14em] text-muted-foreground sm:block">{isAr ? 'JUSOOR · التعلّم معًا' : 'JUSOOR · Learning together'}</span>
        </span>
      </Link>
      <nav className="hidden items-center gap-8 md:flex">
        <Link href="/" className="text-sm font-medium text-muted-foreground no-underline transition hover:text-foreground">{isAr ? 'الرئيسية' : 'Home'}</Link>
        <Link href="/admin" className="text-sm font-medium text-muted-foreground no-underline transition hover:text-foreground">{isAr ? 'الفريق' : 'Program team'}</Link>
        <button className="flex items-center gap-2 rounded-full border border-border px-3.5 py-2 text-xs font-semibold text-foreground transition hover:bg-secondary" onClick={onToggle} data-testid="button-language">
          <Globe2 size={14} /> {language === 'en' ? 'العربية' : 'English'}
        </button>
      </nav>
      <div className="flex items-center gap-2 md:hidden">
        <button className="rounded-full border border-border px-3 py-2 text-xs font-semibold" onClick={onToggle} data-testid="button-language-mobile">{language === 'en' ? 'عربي' : 'EN'}</button>
        <button className="rounded-full p-2" onClick={() => setMenuOpen(!menuOpen)} aria-label={isAr ? (menuOpen ? 'إغلاق قائمة التنقل' : 'فتح قائمة التنقل') : (menuOpen ? 'Close navigation' : 'Open navigation')} data-testid="button-mobile-menu"><Menu size={19} /></button>
      </div>
      {menuOpen && <div className="absolute left-4 right-4 top-[72px] flex flex-col gap-4 rounded-2xl border border-border bg-card p-5 shadow-lg md:hidden">
        <Link href="/" className="text-sm text-foreground no-underline">{isAr ? 'الرئيسية' : 'Home'}</Link>
        <Link href="/admin" className="text-sm text-foreground no-underline">{isAr ? 'فريق البرنامج' : 'Program team'}</Link>
      </div>}
    </header>
  );
}

function SiteFooter({ language }: { language: Language }) {
  return <footer className="mx-auto flex max-w-[1320px] flex-col gap-2 border-t border-border px-5 py-7 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between md:px-10">
    <span>{language === 'ar' ? 'نتعلّم معًا، خطوة بخطوة.' : 'Learning together, one session at a time.'}</span>
    <span className="font-mono text-[10px] font-semibold tracking-[.13em]">JUSOOR · {new Date().getFullYear()}</span>
  </footer>;
}

function LoadingLine({ label }: { label: string }) {
  return <div className="flex items-center gap-3 rounded-2xl border border-border bg-card p-5 text-sm text-muted-foreground" role="status"><LoaderCircle size={17} className="animate-spin" />{label}</div>;
}

function ErrorLine({ onRetry, language }: { onRetry: () => void; language: Language }) {
  return <div className="flex flex-col items-start gap-3 rounded-2xl border border-destructive/30 bg-card p-5 text-sm text-foreground" role="alert">
    <span>{copy[language].error}</span><button className="font-semibold text-primary underline underline-offset-4" onClick={onRetry}>{language === 'ar' ? 'إعادة المحاولة' : 'Retry'}</button>
  </div>;
}

function isAccessDeniedError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null || !('status' in error)) return false;
  const status = (error as { status?: unknown }).status;
  return status === 401 || status === 403;
}

function RegistrationCard({ language }: { language: Language }) {
  const t = copy[language];
  const register = useRegisterParticipant();
  const resendVerification = useResendParticipantVerification();
  const [registered, setRegistered] = useState(() => getStoredParticipant());
  const [pendingVerification, setPendingVerification] = useState<{ name: string; email: string } | null>(null);
  const [formError, setFormError] = useState('');
  const [resendFeedback, setResendFeedback] = useState<'sent' | 'error' | null>(null);
  const [resendCooldown, setResendCooldown] = useState(0);
  useEffect(() => {
    const refreshParticipant = () => setRegistered(getStoredParticipant());
    window.addEventListener('session-portal-participant-change', refreshParticipant);
    return () => window.removeEventListener('session-portal-participant-change', refreshParticipant);
  }, []);
  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setTimeout(() => setResendCooldown((seconds) => Math.max(0, seconds - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [resendCooldown]);
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError('');
    const form = new FormData(event.currentTarget);
    const name = String(form.get('name') || '').trim();
    const email = String(form.get('email') || '').trim();
    if (!name || !email || !/^\S+@\S+\.\S+$/.test(email)) {
      setFormError(language === 'ar' ? 'يرجى إدخال الاسم وبريد إلكتروني صحيح.' : 'Please enter your name and a valid email address.');
      return;
    }
    register.mutate({ data: { name, email, language } }, {
      onSuccess: () => {
        setPendingVerification({ name, email });
        setResendFeedback(null);
        setResendCooldown(0);
      },
      onError: () => setFormError(t.error),
    });
  };
  const requestAnotherLink = () => {
    if (!pendingVerification || resendCooldown > 0 || resendVerification.isPending) return;
    setResendFeedback(null);
    resendVerification.mutate({ data: { email: pendingVerification.email } }, {
      onSuccess: () => {
        setResendFeedback('sent');
        setResendCooldown(PARTICIPANT_VERIFICATION_RESEND_SECONDS);
      },
      onError: () => setResendFeedback('error'),
    });
  };
  if (pendingVerification) return <div className="relative overflow-hidden rounded-[1.5rem] bg-primary p-7 text-primary-foreground sm:p-8" data-testid="status-registration-pending-approval">
    <div className="flex items-start gap-4">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary-foreground/15"><Clock3 size={18} /></span>
      <div><p className="font-semibold">{t.pendingApproval}</p><p className="mt-2 text-sm leading-6 text-primary-foreground/75">{t.pendingApprovalBody}</p>
        <p className="mt-2 break-all text-xs text-primary-foreground/80">{pendingVerification.email}</p>
        <p className="mt-3 text-xs leading-5 text-primary-foreground/85" role="status" aria-live="polite">
          {resendFeedback === 'error'
            ? t.resendError
            : resendFeedback === 'sent'
              ? t.resendSent.replace('{seconds}', String(resendCooldown))
              : resendCooldown > 0
                ? t.resendWait.replace('{seconds}', String(resendCooldown))
                : t.resendApprovalHelp}
        </p>
        <button
          type="button"
          className="mt-3 rounded-lg border border-primary-foreground/40 px-3 py-2 text-xs font-semibold transition hover:bg-primary-foreground/10 disabled:cursor-not-allowed disabled:opacity-60"
          disabled={resendVerification.isPending || resendCooldown > 0}
          onClick={requestAnotherLink}
          data-testid="button-resend-participant-verification"
        >
          {resendVerification.isPending
            ? t.resending
            : resendCooldown > 0
              ? (language === 'ar' ? `انتظر ${resendCooldown} ث` : `Wait ${resendCooldown}s`)
              : t.resend}
        </button>
        <button className="ms-3 mt-4 text-xs underline underline-offset-4 opacity-80 hover:opacity-100" onClick={() => {
          setPendingVerification(null);
          setResendFeedback(null);
          setResendCooldown(0);
        }}>{language === 'ar' ? 'استخدام بريد إلكتروني آخر' : 'Use a different email'}</button>
      </div>
    </div>
  </div>;
  if (registered) return <div className="relative overflow-hidden rounded-[1.5rem] bg-primary p-7 text-primary-foreground sm:p-8" data-testid="status-registration-success">
    <div className="absolute -right-12 -top-14 h-44 w-44 rounded-full border border-primary-foreground/15" />
    <div className="flex items-start gap-4">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary-foreground/15"><Check size={19} /></span>
      <div><p className="font-semibold">{t.registered}, {registered.name.split(' ')[0]}.</p><p className="mt-2 max-w-sm text-sm leading-6 text-primary-foreground/75">{t.registeredBody}</p>
        <button className="mt-4 text-xs underline underline-offset-4 opacity-80 hover:opacity-100" onClick={() => { clearParticipantAccess(); setRegistered(null); }}>{language === 'ar' ? 'استخدام بريد إلكتروني آخر' : 'Use a different email'}</button>
      </div>
    </div>
  </div>;
  return <div className="rounded-[1.5rem] border border-border bg-card p-6 shadow-[0_16px_45px_-35px_hsl(0_0%_0%/.22)] sm:p-8">
    <div className="mb-6 flex items-center justify-between gap-4">
      <div><p className="text-[10px] font-semibold uppercase tracking-[.2em] text-accent">{language === 'ar' ? 'ابدأ من هنا' : 'Start here'}</p><h2 className={`mt-2 text-xl font-semibold tracking-[-.04em] ${language === 'ar' ? 'font-arabic' : ''}`}>{t.register}</h2></div>
      <span className="flex h-11 w-11 items-center justify-center rounded-full bg-secondary text-primary"><ArrowDownLeft size={19} /></span>
    </div>
    <form onSubmit={submit} className="space-y-4">
      <label className="block"><span className="mb-1.5 block text-xs font-medium text-muted-foreground">{t.name}</span><input name="name" autoComplete="name" maxLength={160} required className="h-12 w-full rounded-xl border border-input bg-background px-4 text-sm text-[#111111] placeholder:text-muted-foreground" data-testid="input-participant-name" /></label>
      <label className="block"><span className="mb-1.5 block text-xs font-medium text-muted-foreground">{t.email}</span><input name="email" type="email" autoComplete="email" maxLength={320} required className="h-12 w-full rounded-xl border border-input bg-background px-4 text-sm text-[#111111] placeholder:text-muted-foreground" data-testid="input-participant-email" /></label>
      {formError && <p className="text-xs text-destructive" role="alert">{formError}</p>}
      <button className="portal-button flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground" disabled={register.isPending} data-testid="button-register">
        {register.isPending ? t.joining : t.join} <ArrowRight size={16} className={language === 'ar' ? 'rotate-180' : ''} />
      </button>
    </form>
    <p className="mt-4 text-center text-[11px] leading-5 text-muted-foreground">{language === 'ar' ? 'لا تحتاج إلى إنشاء حساب. يراجع فريق البرنامج طلبك، ويُرسل رابط الدخول بعد الموافقة.' : 'No account needed. The program team reviews your request; an access link is emailed after approval.'}</p>
  </div>;
}

function SessionCard({ session, language, index = 0 }: { session: Session; language: Language; index?: number }) {
  const isAr = language === 'ar';
  const title = isAr ? session.titleAr : session.titleEn;
  const hasRecording = Boolean(session.recordingUrl);
  const past = isSessionPast(session);
  const city = getSessionCity(session, language);
  const delivery = getSessionDeliveryType(session, language);
  const venue = getSessionVenue(session, language);
  return <Link href={`/sessions/${session.id}`} className={`group block no-underline ${index === 0 ? 'md:col-span-2' : ''}`} data-testid={`card-session-${session.id}`}>
    <article className={`relative flex h-full min-h-[218px] flex-col justify-between overflow-hidden rounded-[1.35rem] border border-border bg-card p-6 transition duration-300 hover:-translate-y-1 hover:shadow-[0_20px_55px_-35px_hsl(0_0%_0%/.22)] sm:p-7 ${index === 0 ? 'min-h-[254px] bg-[#f2f2f2]' : ''}`}>
      {index === 0 && <div className="pointer-events-none absolute -right-14 -top-12 h-64 w-64 rounded-full border border-primary/10"><div className="absolute inset-7 rounded-full border border-primary/10"><div className="absolute inset-7 rounded-full border border-primary/10" /></div></div>}
      <div className="relative flex items-start justify-between gap-4">
        <span className="inline-flex items-center gap-2 rounded-full bg-background/80 px-3 py-1.5 text-[10px] font-semibold uppercase tracking-[.14em] text-primary">
          {hasRecording ? <><FileVideo2 size={13} /> {isAr ? 'تسجيل متاح' : 'Recording ready'}</> : <><CalendarDays size={13} /> {past ? copy[language].pastSession : (isAr ? 'لقاء قادم' : 'Upcoming session')}</>}
        </span>
        <span className="flex h-9 w-9 items-center justify-center rounded-full border border-border bg-card/70 text-primary transition group-hover:translate-x-1">{isAr ? <ArrowLeft size={16} /> : <ArrowRight size={16} />}</span>
      </div>
      <div className="relative mt-7">
        <p className="font-mono text-[10px] uppercase tracking-[.15em] text-muted-foreground">{formatSessionSchedule(session, language)}</p>
        <h3 className={`mt-2 max-w-2xl text-[22px] font-semibold leading-tight tracking-[-.045em] text-foreground sm:text-[27px] ${isAr ? 'font-arabic leading-[1.5]' : ''}`}>{title}</h3>
        {(city || delivery || venue) && <div className={`mt-3 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-muted-foreground ${isAr ? 'font-arabic' : ''}`}>
          {city && <span>{city}</span>}
          {delivery && <span>{delivery}</span>}
          {venue && <span>{venue}</span>}
        </div>}
        {(isAr ? session.descriptionAr : session.descriptionEn) && <p className={`mt-2 line-clamp-2 max-w-xl text-sm leading-6 text-muted-foreground ${isAr ? 'font-arabic' : ''}`}>{isAr ? session.descriptionAr : session.descriptionEn}</p>}
      </div>
    </article>
  </Link>;
}

function HomePage() {
  const { language, toggleLanguage, t, dir } = useLanguage();
  const participant = useParticipantAccess();
  const hasAccess = Boolean(participant?.accessToken);
  const sessions = useListSessions({
    query: { queryKey: getListSessionsQueryKey(), enabled: hasAccess, refetchInterval: 30_000 },
    request: hasAccess ? { headers: { Authorization: `Bearer ${participant?.accessToken}` } } : undefined,
  });
  useHealthCheck({ query: { queryKey: getHealthCheckQueryKey(), staleTime: 60_000 } });
  const sessionList = hasAccess ? sessions.data || [] : [];
  const upcoming = useMemo(() => sessionList.filter((item) => !isSessionPast(item) && !item.recordingUrl).sort((a, b) => getSessionSortTime(a) - getSessionSortTime(b)), [sessionList]);
  const recordings = useMemo(() => sessionList.filter((item) => Boolean(item.recordingUrl)).sort((a, b) => getSessionSortTime(b) - getSessionSortTime(a)), [sessionList]);
  const pastWithoutRecording = useMemo(() => sessionList.filter((item) => isSessionPast(item) && !item.recordingUrl).sort((a, b) => getSessionSortTime(b) - getSessionSortTime(a)), [sessionList]);
  return <main className="portal-shell grain page-in" dir={dir}>
    <TopBar language={language} onToggle={toggleLanguage} />
    <section className="relative isolate overflow-hidden bg-primary text-primary-foreground">
      <div className="pointer-events-none absolute -right-16 -top-24 -z-10 h-[28rem] w-[28rem] rounded-full border border-white/15 sm:-right-20">
        <div className="absolute inset-8 rounded-full border border-white/15"><div className="absolute inset-8 rounded-full border border-white/15" /></div>
      </div>
      <div className="mx-auto grid max-w-[1320px] items-center gap-12 px-5 pb-16 pt-7 md:grid-cols-[1.05fr_.8fr] md:gap-16 md:px-10 md:pb-24 md:pt-12">
      <div className="relative">
        <div className="mb-7 flex items-center gap-3"><span className="h-px w-8 bg-white/80" /><p className="text-[10px] font-semibold uppercase tracking-[.23em] text-white">{t.eyebrow}</p></div>
        <h1 className={`max-w-[730px] whitespace-pre-line text-[clamp(3rem,6vw,5.4rem)] font-extrabold leading-[.99] tracking-[-.075em] text-white ${language === 'ar' ? 'font-arabic leading-[1.3] tracking-[-.05em]' : ''}`} data-testid="text-hero-title">{t.title}</h1>
        <p className={`mt-7 max-w-[490px] text-base leading-7 text-white/85 sm:text-lg sm:leading-8 ${language === 'ar' ? 'font-arabic' : ''}`}>{t.intro}</p>
        <div className="mt-8 flex flex-wrap items-center gap-4 text-xs text-white/85"><span className="flex items-center gap-2"><Sparkles size={14} className="text-white" /> {language === 'ar' ? 'لقاءات حيّة وتعلّم مشترك' : 'Live gatherings, shared learning'}</span><span className="hidden h-1 w-1 rounded-full bg-white/80 sm:block" /><span>{language === 'ar' ? 'أرسل طلبًا دون إنشاء حساب' : 'Request access, no account needed'}</span></div>
      </div>
      <div className="relative mx-auto w-full max-w-[480px] md:ml-auto">
        <div className="relative">
          <RegistrationCard language={language} />
          <div className="mt-4 hidden w-fit max-w-full items-center gap-3 rounded-2xl border border-border bg-background px-4 py-3 shadow-lg [margin-inline-start:auto] sm:flex" data-testid="card-learning-community">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-secondary text-primary"><Users size={16} /></span>
            <span className="text-foreground"><span className="block text-xs font-semibold">{language === 'ar' ? 'مجتمع يتعلّم' : 'A learning community'}</span><span className="text-[10px] text-[#292929]">{language === 'ar' ? 'خطوة بخطوة' : 'Growing together'}</span></span>
          </div>
        </div>
      </div>
      </div>
    </section>

    <section className="relative bg-[#f3f3f3] py-16 md:py-20" id="sessions">
      <div className="mx-auto max-w-[1320px] px-5 md:px-10">
        {hasAccess ? <>
        <div className="mb-8 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div><p className="text-[10px] font-semibold uppercase tracking-[.21em] text-accent">{language === 'ar' ? 'على طاولتنا' : 'On the table'}</p><h2 className={`mt-2 text-3xl font-semibold tracking-[-.06em] sm:text-4xl ${language === 'ar' ? 'font-arabic' : ''}`}>{t.sessions}</h2><p className={`mt-2 text-sm text-muted-foreground ${language === 'ar' ? 'font-arabic' : ''}`}>{t.sessionsIntro}</p></div>
          <span className="font-mono text-[10px] uppercase tracking-[.14em] text-muted-foreground">{String(sessionList.length).padStart(2, '0')} {language === 'ar' ? 'جلسات' : 'sessions'}</span>
        </div>
          {sessions.isLoading ? <div className="grid gap-4 md:grid-cols-2"><div className="h-56 animate-pulse rounded-3xl bg-background/70" /><div className="h-56 animate-pulse rounded-3xl bg-background/70" /></div>
            : sessions.isError ? isAccessDeniedError(sessions.error)
              ? <div className="mx-auto max-w-2xl rounded-[1.4rem] border border-border bg-background px-6 py-10 text-center" role="status" data-testid="status-sessions-access-denied">
                  <span className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-card text-primary"><LockKeyhole size={20} /></span>
                  <h3 className={`text-xl font-semibold ${language === 'ar' ? 'font-arabic' : ''}`}>{t.accessDenied}</h3>
                  <p className={`mx-auto mt-3 max-w-lg text-sm leading-6 text-muted-foreground ${language === 'ar' ? 'font-arabic' : ''}`}>{t.accessDeniedBody}</p>
                </div>
              : <ErrorLine language={language} onRetry={() => void sessions.refetch()} />
              : sessionList.length === 0 ? <div className="flex flex-col items-center rounded-[1.4rem] border border-dashed border-border bg-background/50 px-6 py-14 text-center"><span className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-card text-primary"><CalendarDays size={20} /></span><h3 className="font-semibold">{t.noSessions}</h3><p className="mt-2 max-w-sm text-sm text-muted-foreground">{t.noSessionsBody}</p></div>
                : <>{upcoming.length > 0 && <section aria-labelledby="upcoming-sessions-title">
                    <div className="mb-5"><p className="text-[10px] font-semibold uppercase tracking-[.18em] text-accent">{language === 'ar' ? 'قريبًا' : 'UP NEXT'}</p><h3 id="upcoming-sessions-title" className={`mt-2 text-2xl font-semibold ${language === 'ar' ? 'font-arabic' : ''}`}>{t.upcoming}</h3></div>
                    <div className="grid gap-4 md:grid-cols-2">{upcoming.map((session, index) => <SessionCard key={session.id} session={session} language={language} index={index} />)}</div>
                  </section>}
                  {recordings.length > 0 && <section className={upcoming.length > 0 ? 'mt-12' : ''} aria-labelledby="recordings-title">
                    <div className="mb-5"><p className="text-[10px] font-semibold uppercase tracking-[.18em] text-accent">{language === 'ar' ? 'للمشاهدة في أي وقت' : 'WATCH WHENEVER YOU’RE READY'}</p><h3 id="recordings-title" className={`mt-2 text-2xl font-semibold ${language === 'ar' ? 'font-arabic' : ''}`}>{t.recordings}</h3></div>
                    <div className="grid gap-4 md:grid-cols-2">{recordings.map((session, index) => <SessionCard key={session.id} session={session} language={language} index={index} />)}</div>
                  </section>}
                 {pastWithoutRecording.length > 0 && <section className="mt-12" aria-labelledby="past-sessions-title">
                   <div className="mb-5"><p className="text-[10px] font-semibold uppercase tracking-[.18em] text-accent">{language === 'ar' ? 'من أرشيف البرنامج' : 'FROM THE PROGRAM ARCHIVE'}</p><h3 id="past-sessions-title" className={`mt-2 text-2xl font-semibold ${language === 'ar' ? 'font-arabic' : ''}`}>{t.previous}</h3></div>
                   <div className="grid gap-4 md:grid-cols-2">{pastWithoutRecording.map((session, index) => <SessionCard key={session.id} session={session} language={language} index={index} />)}</div>
                  </section>}{upcoming.length === 0 && recordings.length === 0 && pastWithoutRecording.length === 0 && <div className="flex flex-col items-center rounded-[1.4rem] border border-dashed border-border bg-background/50 px-6 py-14 text-center"><span className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-card text-primary"><CalendarDays size={20} /></span><h3 className="font-semibold">{t.noSessions}</h3><p className="mt-2 max-w-sm text-sm text-muted-foreground">{t.noSessionsBody}</p></div>}
               </>}
        </> : <div className="mx-auto max-w-2xl rounded-[1.4rem] border border-border bg-background px-6 py-10 text-center" data-testid="status-sessions-access-required">
          <span className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-card text-primary"><LockKeyhole size={20} /></span>
          <h2 className={`text-xl font-semibold ${language === 'ar' ? 'font-arabic' : ''}`}>{t.approvalRequired}</h2>
          <p className={`mx-auto mt-3 max-w-lg text-sm leading-6 text-muted-foreground ${language === 'ar' ? 'font-arabic' : ''}`}>{t.approvalRequiredBody}</p>
        </div>}
      </div>
    </section>
    <section className="mx-auto grid max-w-[1320px] gap-8 px-5 py-16 md:grid-cols-[.6fr_1fr] md:px-10 md:py-24">
      <div><p className="text-[10px] font-semibold uppercase tracking-[.2em] text-accent">{language === 'ar' ? 'كيف نلتقي' : 'How we gather'}</p><h2 className={`mt-3 max-w-sm text-3xl font-semibold leading-tight tracking-[-.06em] sm:text-4xl ${language === 'ar' ? 'font-arabic leading-[1.5]' : ''}`}>{language === 'ar' ? 'مساحة تتّسع للأسئلة والأفكار.' : 'Room for questions, ideas, and each other.'}</h2></div>
      <div className="grid gap-7 sm:grid-cols-2">
        <div className="border-t border-border pt-5"><span className="font-mono text-xs text-accent">01 /</span><h3 className={`mt-4 font-semibold ${language === 'ar' ? 'font-arabic' : ''}`}>{language === 'ar' ? 'اطلب الانضمام ببساطة' : 'A simple request'}</h3><p className={`mt-2 text-sm leading-6 text-muted-foreground ${language === 'ar' ? 'font-arabic' : ''}`}>{language === 'ar' ? 'أرسل اسمك وبريدك الإلكتروني ليطّلع فريق البرنامج على طلبك.' : 'Share your name and email so the program team can review your request.'}</p></div>
        <div className="border-t border-border pt-5"><span className="font-mono text-xs text-accent">02 /</span><h3 className={`mt-4 font-semibold ${language === 'ar' ? 'font-arabic' : ''}`}>{language === 'ar' ? 'عد إلى ما فاتك' : 'Catch up, anytime'}</h3><p className={`mt-2 text-sm leading-6 text-muted-foreground ${language === 'ar' ? 'font-arabic' : ''}`}>{language === 'ar' ? 'نضيف تسجيلات الجلسات هنا لتشاهدها في الوقت الذي يناسبك.' : 'Session recordings live here, ready when you are.'}</p></div>
      </div>
    </section>
    <SiteFooter language={language} />
  </main>;
}

function SessionPage() {
  const { id: rawId } = useParams<{ id: string }>();
  const id = Number(rawId);
  const { language, toggleLanguage, t, dir } = useLanguage();
  const participant = useParticipantAccess();
  const hasAccess = Boolean(participant?.accessToken);
  const [zoomClock, setZoomClock] = useState(() => Date.now());
  const sessionQuery = useGetSession(id, {
    query: {
      enabled: Number.isFinite(id) && id > 0,
      queryKey: getGetSessionQueryKey(id),
      refetchInterval: 30_000,
      refetchOnMount: 'always',
      refetchOnWindowFocus: true,
    },
    request: hasAccess ? { headers: { Authorization: `Bearer ${participant?.accessToken}` } } : undefined,
  });
  const session = sessionQuery.data;
  const zoomWindow = session ? getZoomAvailabilityWindow(session) : null;
  const zoomOpensAt = zoomWindow?.opensAt;
  const zoomEndsAt = zoomWindow?.endsAt;
  useEffect(() => {
    if (zoomOpensAt === undefined || zoomEndsAt === undefined) return;
    const now = Date.now();
    if (now >= zoomEndsAt) {
      setZoomClock(now);
      if (session?.zoomUrl) void sessionQuery.refetch();
      return;
    }
    const nextRefreshAt = !session?.showZoomLinkImmediately && now < zoomOpensAt
      ? zoomOpensAt
      : session?.zoomUrl
        ? zoomEndsAt
        : Math.min(now + 10_000, zoomEndsAt);
    const timer = window.setTimeout(() => {
      setZoomClock(Date.now());
      void sessionQuery.refetch();
    }, Math.max(25, nextRefreshAt - now));
    return () => window.clearTimeout(timer);
  }, [session?.showZoomLinkImmediately, session?.zoomUrl, sessionQuery.refetch, zoomOpensAt, zoomEndsAt]);
  const showZoomButton = Boolean(session && isZoomLinkVisible(session, zoomClock));
  const recordTime = useRecordViewingTime();
  const mutateRef = useRef(recordTime.mutate);
  mutateRef.current = recordTime.mutate;
  useEffect(() => {
    if (!participant || !session?.recordingUrl || !Number.isFinite(id)) return;
    let last = Date.now();
    const timer = window.setInterval(() => {
      const now = Date.now();
      const seconds = Math.min(30, Math.max(0, Math.floor((now - last) / 1000)));
      last = now;
      if (seconds > 0 && document.visibilityState === 'visible') mutateRef.current({ id, data: { accessToken: participant.accessToken, seconds } });
    }, 20_000);
    return () => window.clearInterval(timer);
  }, [id, participant?.accessToken, session?.recordingUrl]);
  const title = session ? (language === 'ar' ? session.titleAr : session.titleEn) : '';
  const description = session ? (language === 'ar' ? session.descriptionAr : session.descriptionEn) : '';
  const city = session ? getSessionCity(session, language) : '';
  const delivery = session ? getSessionDeliveryType(session, language) : '';
  const venue = session ? getSessionVenue(session, language) : '';
  const embedUrl = session?.recordingUrl?.replace(/\/view(?:\?.*)?$/, '/preview') || '';
  if (sessionQuery.isLoading) return <PageFrame language={language} onToggle={toggleLanguage} dir={dir}><div className="mx-auto max-w-4xl px-5 py-20"><div className="h-10 w-2/3 animate-pulse rounded bg-secondary" /><div className="mt-8 aspect-video animate-pulse rounded-3xl bg-secondary" /></div></PageFrame>;
  if (!hasAccess && (sessionQuery.isError || !session?.publicLinkEnabled)) return <PageFrame language={language} onToggle={toggleLanguage} dir={dir}>
    <main className="mx-auto flex min-h-[55vh] max-w-3xl flex-col items-center justify-center px-5 py-16 text-center" data-testid="status-session-access-required">
      <span className="flex h-14 w-14 items-center justify-center rounded-full bg-secondary text-primary"><LockKeyhole size={22} /></span>
      <h1 className={`mt-5 text-2xl font-semibold tracking-tight ${language === 'ar' ? 'font-arabic' : ''}`}>{t.approvalRequired}</h1>
      <p className={`mt-3 max-w-xl text-sm leading-6 text-muted-foreground ${language === 'ar' ? 'font-arabic' : ''}`}>{t.approvalRequiredBody}</p>
      <Link href="/" className="mt-6 inline-flex items-center gap-2 rounded-xl bg-primary px-5 py-3 text-xs font-semibold text-primary-foreground no-underline">{language === 'ar' ? 'العودة إلى التسجيل' : 'Back to registration'} <ArrowRight size={14} className={language === 'ar' ? 'rotate-180' : ''} /></Link>
    </main>
  </PageFrame>;
  if (sessionQuery.isError || !session) return <PageFrame language={language} onToggle={toggleLanguage} dir={dir}><div className="mx-auto max-w-4xl px-5 py-14"><ErrorLine language={language} onRetry={() => void sessionQuery.refetch()} /></div></PageFrame>;
  return <PageFrame language={language} onToggle={toggleLanguage} dir={dir}>
    <main className="mx-auto max-w-[1120px] px-5 pb-16 pt-7 md:px-10 md:pt-12">
      <Link href="/" className="inline-flex items-center gap-2 text-xs font-semibold text-muted-foreground no-underline hover:text-primary"><ArrowLeft size={15} className={language === 'ar' ? 'rotate-180' : ''} /> {t.back}</Link>
      <div className="mt-7 grid gap-8 md:grid-cols-[1fr_260px] md:items-end">
        <div><p className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[.2em] text-accent"><span className="h-px w-6 bg-accent" />{t.details}</p><h1 className={`mt-3 text-4xl font-semibold leading-tight tracking-[-.06em] sm:text-5xl ${language === 'ar' ? 'font-arabic leading-[1.5]' : ''}`}>{title}</h1><p className={`mt-4 max-w-2xl text-base leading-7 text-muted-foreground ${language === 'ar' ? 'font-arabic' : ''}`}>{description}</p></div>
        <div className="rounded-2xl border border-border bg-card p-5">
          <p className="text-[10px] font-semibold uppercase tracking-[.16em] text-muted-foreground">{t.date}</p>
          <p className="mt-2 flex items-start gap-2 text-sm font-semibold"><CalendarDays size={15} className="mt-0.5 shrink-0 text-primary" /><span>{formatSessionSchedule(session, language)}</span></p>
          {(city || delivery || venue) && <div className={`mt-4 space-y-2 border-t border-border pt-4 text-xs ${language === 'ar' ? 'font-arabic' : ''}`}>
            {city && <p><span className="text-muted-foreground">{t.city}: </span><span className="font-semibold">{city}</span></p>}
            {delivery && <p><span className="text-muted-foreground">{t.delivery}: </span><span className="font-semibold">{delivery}</span></p>}
            {venue && <p><span className="text-muted-foreground">{t.venue}: </span><span className="font-semibold">{venue}</span></p>}
          </div>}
          {showZoomButton && session.zoomUrl && <a href={session.zoomUrl} target="_blank" rel="noopener noreferrer" className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 py-3 text-sm font-semibold text-primary-foreground no-underline hover:opacity-90" data-testid="button-join-zoom"><ExternalLink size={15} />{language === 'ar' ? 'الانضمام عبر Zoom' : 'Join on Zoom'}</a>}
        </div>
      </div>
      <div className="mt-9 overflow-hidden rounded-[1.4rem] bg-[#111111] p-2 shadow-[0_20px_60px_-32px_hsl(0_0%_0%/.4)] sm:p-3">
        {session.recordingUrl ? <div className="aspect-video overflow-hidden rounded-[1rem] bg-[#050505]">
          <iframe title={title} src={embedUrl} className="h-full w-full border-0" allow="autoplay; encrypted-media" allowFullScreen />
        </div> : <div className="flex aspect-video flex-col items-center justify-center rounded-[1rem] bg-[#f3f3f3] px-5 text-center text-primary">
          <span className="flex h-14 w-14 items-center justify-center rounded-full bg-background/75"><FileVideo2 size={23} /></span><p className={`mt-4 text-lg font-semibold ${language === 'ar' ? 'font-arabic' : ''}`}>{t.unavailable}</p><p className="mt-2 text-sm text-muted-foreground">{language === 'ar' ? 'سنشارك التسجيل هنا بعد انتهاء الجلسة.' : 'We’ll share the recording here after the session.'}</p>
        </div>}
      </div>
      {session.recordingUrl && !participant && <p className={`mt-5 text-xs text-muted-foreground ${language === 'ar' ? 'font-arabic' : ''}`}>{language === 'ar' ? 'للانضمام إلى البرنامج، سجّل بياناتك من الصفحة الرئيسية.' : 'To join the program, register from the home page.'} <Link href="/" className="font-semibold text-primary underline underline-offset-4">{language === 'ar' ? 'العودة للرئيسية' : 'Go to the portal'}</Link></p>}
    </main>
  </PageFrame>;
}

function PageFrame({ children, language, onToggle, dir }: { children: ReactNode; language: Language; onToggle: () => void; dir: 'ltr' | 'rtl' }) {
  return <div className="portal-shell page-in" dir={dir}><TopBar language={language} onToggle={onToggle} />{children}<SiteFooter language={language} /></div>;
}

function NotFoundPage() {
  const { language, toggleLanguage, dir } = useLanguage();
  return (
    <PageFrame language={language} onToggle={toggleLanguage} dir={dir}>
      <NotFound language={language} />
    </PageFrame>
  );
}

function SignOutAction({ language }: { language: Language }) {
  const { signOut } = useClerk();
  return <button type="button" onClick={() => void signOut({ redirectUrl: basePath || '/' })} className="rounded-xl border border-border px-4 py-2.5 text-xs font-semibold text-muted-foreground transition hover:bg-secondary" data-testid="button-sign-out">
    {language === 'ar' ? 'تسجيل الخروج' : 'Sign out'}
  </button>;
}

type AdminTab = 'overview' | 'sessions' | 'participants' | 'analytics' | 'email' | 'email-groups' | 'team';

function scheduleImportKey(session: Pick<SessionInput, 'sessionDate' | 'cityEn' | 'titleEn'>) {
  return [
    session.sessionDate,
    session.cityEn?.trim().toLowerCase() ?? '',
    session.titleEn.trim().toLowerCase(),
  ].join('|');
}

function AdminGate() {
  const { language, toggleLanguage, dir } = useLanguage();
  return <PageFrame language={language} onToggle={toggleLanguage} dir={dir}>
    <Show when="signed-in"><AdminArea language={language} /></Show>
    <Show when="signed-out"><div className="mx-auto max-w-lg px-5 py-16 text-center"><span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-secondary text-primary"><LockKeyhole size={22} /></span><h1 className={`mt-5 text-3xl font-semibold tracking-tight ${language === 'ar' ? 'font-arabic' : ''}`}>{language === 'ar' ? 'هذه المساحة لفريق البرنامج' : 'A space for the program team'}</h1><p className={`mt-3 text-sm leading-6 text-muted-foreground ${language === 'ar' ? 'font-arabic' : ''}`}>{language === 'ar' ? 'سجّل الدخول لإدارة الجلسات ومتابعة المشاركة.' : 'Sign in to manage sessions and follow participation.'}</p><Link href="/sign-in" className="portal-button mt-7 inline-flex items-center gap-2 rounded-xl bg-primary px-6 py-3 text-sm font-semibold text-primary-foreground no-underline">{language === 'ar' ? 'دخول الفريق' : 'Team sign in'} <ArrowRight size={15} /></Link></div></Show>
  </PageFrame>;
}

function AdminArea({ language }: { language: Language }) {
  const [tab, setTab] = useState<AdminTab>('overview');
  const [search, setSearch] = useState('');
  const [sessionGovernorateFilter, setSessionGovernorateFilter] = useState('');
  const [selectedAnalytics, setSelectedAnalytics] = useState<number | null>(null);
  const [analyticsGovernorateFilter, setAnalyticsGovernorateFilter] = useState('');
  const [editor, setEditor] = useState<Session | 'new' | null>(null);
  const [announcement, setAnnouncement] = useState<{ session: Session; kind: 'reminder' | 'recording' } | null>(null);
  const [announcementStatusSessionId, setAnnouncementStatusSessionId] = useState<number | null>(null);
  const [participantInvite, setParticipantInvite] = useState<{ person: Participant; resend: boolean } | null>(null);
  const [notice, setNotice] = useState('');
  const [isImportingSchedule, setIsImportingSchedule] = useState(false);
  const [scheduleImportResult, setScheduleImportResult] = useState<{ added: number; skipped: number; failed: number } | null>(null);
  const { isLoaded, user } = useUser();
  const teamAccess = useGetAdminTeamAccess({ query: { queryKey: getGetAdminTeamAccessQueryKey(), enabled: isLoaded } });
  const adminEnabled = teamAccess.isSuccess;
  const overview = useGetAdminOverview({ query: { queryKey: getGetAdminOverviewQueryKey(), enabled: adminEnabled } });
  const gmailStatus = useGetAdminGmailStatus({ query: { queryKey: getGetAdminGmailStatusQueryKey(), enabled: adminEnabled } });
  const ccPresets = useListAdminCcPresets({
    query: { queryKey: getListAdminCcPresetsQueryKey(), enabled: adminEnabled },
  });
  const sessions = useListSessions({ query: { queryKey: getListSessionsQueryKey() } });
  const reminderFailures = useListAdminReminderFailures({
    query: {
      queryKey: getListAdminReminderFailuresQueryKey(),
      enabled: adminEnabled,
      refetchInterval: 30_000,
    },
  });
  const participants = useListParticipants({ query: { queryKey: getListParticipantsQueryKey(), enabled: adminEnabled, refetchInterval: 30_000 } });
  const queryClient = useQueryClient();
  const analyticsId = selectedAnalytics ?? overview.data?.upcomingSessions[0]?.id ?? sessions.data?.[0]?.id ?? 0;
  const analytics = useGetSessionAnalytics(analyticsId, { query: { enabled: adminEnabled && tab === 'analytics' && analyticsId > 0, queryKey: getGetSessionAnalyticsQueryKey(analyticsId) } });
  const isAdmin = teamAccess.isSuccess;
  const createSession = useCreateSession();
  const updateSession = useUpdateSession();
  const deleteSession = useDeleteSession();
  const importZoomLinks = useImportSessionZoomLinks();
  const sendAnnouncement = useSendAnnouncement();
  const disconnectGmail = useDisconnectAdminGmail();
  const approveParticipant = useApproveAdminParticipant();
  const [, setLocation] = useLocation();
  const allSessions = sessions.data || [];
  const allParticipants = participants.data || [];
  const sessionGovernorates = useMemo(() => {
    const options = new Map<string, { value: string; en: string; ar: string }>();
    const aliases = new Map<string, string>();
    for (const governorate of PORTAL_GOVERNORATES) {
      const value = governorate.en.toLocaleLowerCase();
      options.set(value, { value, en: governorate.en, ar: governorate.ar });
      aliases.set(value, value);
      aliases.set(governorate.ar.toLocaleLowerCase(), value);
    }
    for (const session of allSessions) {
      const en = session.cityEn?.trim() || '';
      const ar = session.cityAr?.trim() || '';
      const enKey = en.toLocaleLowerCase();
      const arKey = ar.toLocaleLowerCase();
      const value = aliases.get(enKey) || aliases.get(arKey) || enKey || arKey;
      if (!value) continue;
      if (!options.has(value)) {
        options.set(value, { value, en: en || ar, ar: ar || en });
      }
      if (en) aliases.set(enKey, value);
      if (ar) aliases.set(arKey, value);
    }
    return [...options.values()].sort((a, b) => a.en.localeCompare(b.en));
  }, [allSessions]);
  const hasSessionsWithoutGovernorate = allSessions.some(
    (session) => getSessionTargetGovernorates(session).length === 0,
  );
  const filteredSessions = useMemo(() => {
    if (!sessionGovernorateFilter) return allSessions;
    if (sessionGovernorateFilter === '__without_governorate__') {
      return allSessions.filter(
        (session) => getSessionTargetGovernorates(session).length === 0,
      );
    }
    const selected = sessionGovernorates.find((governorate) => governorate.value === sessionGovernorateFilter);
    if (!selected) return [];
    const matches = new Set([
      selected.value,
      selected.en.toLocaleLowerCase(),
      selected.ar.toLocaleLowerCase(),
    ]);
    return allSessions.filter((session) =>
      getSessionTargetGovernorates(session).some((target) =>
        matches.has(target.trim().toLocaleLowerCase()),
      ),
    );
  }, [allSessions, sessionGovernorateFilter, sessionGovernorates]);
  const analyticsGovernorates = useMemo(() => {
    const governorates = new Map<string, string>();
    for (const entry of analytics.data ?? []) {
      const name = entry.governorate?.trim() ?? '';
      if (name) governorates.set(name.toLocaleLowerCase(), name);
    }
    return [...governorates.entries()]
      .map(([value, name]) => {
        const location = sessionGovernorates.find((item) =>
          [item.value, item.en.toLocaleLowerCase(), item.ar.toLocaleLowerCase()].includes(value),
        );
        return {
          value,
          label: language === 'ar' ? location?.ar ?? name : location?.en ?? name,
        };
      })
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [analytics.data, language, sessionGovernorates]);
  const hasUnassignedAnalyticsGovernorate = (analytics.data ?? []).some(
    (entry) => !entry.governorate?.trim(),
  );
  const filteredAnalytics = useMemo(() => {
    const rows = analytics.data ?? [];
    if (!analyticsGovernorateFilter) return rows;
    if (analyticsGovernorateFilter === '__without_governorate__') {
      return rows.filter((entry) => !entry.governorate?.trim());
    }
    return rows.filter(
      (entry) => entry.governorate?.trim().toLocaleLowerCase() === analyticsGovernorateFilter,
    );
  }, [analytics.data, analyticsGovernorateFilter]);
  const existingScheduleKeys = new Set(allSessions.map(scheduleImportKey));
  const missingScheduleCount = workshopScheduleImport.filter((session) => !existingScheduleKeys.has(scheduleImportKey(session))).length;
  const filteredParticipants = allParticipants.filter((person) => `${person.name} ${person.email}`.toLowerCase().includes(search.toLowerCase()));
  useEffect(() => {
    const result = new URLSearchParams(window.location.search).get('gmail');
    if (!result) return;
    const messages: Record<string, { en: string; ar: string }> = {
      connected: { en: 'Gmail mailbox connected.', ar: 'تم ربط بريد Gmail.' },
      cancelled: { en: 'Google authorization was cancelled.', ar: 'تم إلغاء تفويض Google.' },
      expired: { en: 'The Google authorization link expired. Please try again.', ar: 'انتهت صلاحية رابط تفويض Google. يرجى المحاولة مرة أخرى.' },
      configuration: { en: 'Gmail setup is incomplete. Ask the project owner to configure Google OAuth and the encryption key.', ar: 'إعداد Gmail غير مكتمل. يرجى مطالبة مالك المشروع بإعداد Google OAuth ومفتاح التشفير.' },
      error: { en: 'Gmail could not be connected. Please try again.', ar: 'تعذّر ربط Gmail. يرجى المحاولة مرة أخرى.' },
    };
    setNotice(messages[result]?.[language] || (language === 'ar' ? 'تعذّر ربط Gmail. يرجى المحاولة مرة أخرى.' : 'Gmail could not be connected. Please try again.'));
    window.history.replaceState({}, '', `${window.location.pathname}${window.location.hash}`);
  }, [language]);
  const stats = [
    { label: language === 'ar' ? 'المشاركون' : 'Participants', value: overview.data?.participantCount ?? allParticipants.length, icon: Users },
    { label: language === 'ar' ? 'الجلسات' : 'Sessions', value: overview.data?.sessionCount ?? allSessions.length, icon: CalendarDays },
    { label: language === 'ar' ? 'التسجيلات' : 'Recordings', value: overview.data?.recordingCount ?? allSessions.filter((s) => s.recordingUrl).length, icon: FileVideo2 },
    { label: language === 'ar' ? 'القادمة' : 'Upcoming', value: overview.data?.upcomingCount ?? 0, icon: Clock3 },
  ];
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: getGetAdminOverviewQueryKey() });
    void queryClient.invalidateQueries({ queryKey: getGetAdminGmailStatusQueryKey() });
    void queryClient.invalidateQueries({ queryKey: getListAdminReminderFailuresQueryKey() });
    void queryClient.invalidateQueries({ queryKey: getListSessionsQueryKey() });
    void queryClient.invalidateQueries({ queryKey: getListParticipantsQueryKey() });
  };
  const approveAndSendParticipantLink = (personId: number, resend: boolean, cc: string) => {
    approveParticipant.mutate({ id: personId, data: { cc } }, {
      onSuccess: () => {
        void queryClient.invalidateQueries({ queryKey: getListParticipantsQueryKey() });
        setNotice(language === 'ar'
          ? (resend ? 'تم إرسال رابط دخول جديد إلى بريد المشارك.' : 'تمت الموافقة وإرسال رابط الدخول إلى بريد المشارك.')
          : (resend ? 'A new access link was sent to the participant.' : 'Participant approved and access link sent.'));
      },
      onError: () => {
        void queryClient.invalidateQueries({ queryKey: getListParticipantsQueryKey() });
        setNotice(language === 'ar' ? 'تعذّر إرسال رابط الدخول. يرجى المحاولة مرة أخرى.' : 'The access link could not be sent. Please try again.');
      },
    });
  };
  const importWorkshopSchedule = async () => {
    if (isImportingSchedule || sessions.isLoading || sessions.isError) return;
    if (missingScheduleCount === 0) {
      setNotice(language === 'ar' ? 'كل جلسات هذا الجدول موجودة بالفعل.' : 'All sessions in this schedule are already listed.');
      return;
    }
    const confirmation = language === 'ar'
      ? `إضافة ${missingScheduleCount} جلسة؟ ستُضاف الجلسات غير الموجودة فقط، وستبقى الجلسات الحالية كما هي. لن تُضاف روابط Zoom، وستُعامل الفترات الزمنية التي لا تحدد صباحًا أو مساءً على أنها مسائية. سيبقى الإرشاد المهني في دمشق بلا وقت لأنه غير مذكور في الملف. لن تُحذف أي بيانات أخرى.`
      : `Add ${missingScheduleCount} sessions? Only missing entries will be added; existing sessions will stay unchanged. Zoom links are excluded. Ranges without AM/PM are treated as PM; Damascus mentorship remains date-only because no time was provided. No other data will be deleted.`;
    if (!window.confirm(confirmation)) return;

    setIsImportingSchedule(true);
    setScheduleImportResult(null);
    const knownKeys = new Set(existingScheduleKeys);
    let added = 0;
    let skipped = 0;
    let failed = 0;
    try {
      for (const session of workshopScheduleImport) {
        const key = scheduleImportKey(session);
        if (knownKeys.has(key)) {
          skipped += 1;
          continue;
        }
        try {
          await createSession.mutateAsync({ data: session });
          knownKeys.add(key);
          added += 1;
        } catch {
          failed += 1;
        }
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: getListSessionsQueryKey() }),
        queryClient.invalidateQueries({ queryKey: getGetAdminOverviewQueryKey() }),
      ]);
      setScheduleImportResult({ added, skipped, failed });
      setNotice(language === 'ar'
        ? `أُضيفت ${added} جلسة، وتُركت ${skipped} موجودة، وتعذّرت إضافة ${failed}.`
        : `Added ${added} sessions, skipped ${skipped} already listed, and ${failed} failed.`);
    } finally {
      setIsImportingSchedule(false);
    }
  };
  const submitEditor = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const sessionDate = String(form.get('sessionDate') || '').trim();
    const startTime = String(form.get('startTime') || '').trim() || null;
    const endTime = String(form.get('endTime') || '').trim() || null;
    const deliveryValue = String(form.get('deliveryType') || '');
    const deliveryType: Session['deliveryType'] = deliveryValue === 'online' || deliveryValue === 'in-person'
      ? deliveryValue
      : null;
    const targetGovernorates = form.getAll('targetGovernorates').map(String).filter(Boolean);
    if (targetGovernorates.length === 0) {
      setNotice(language === 'ar' ? 'اختر محافظة واحدة على الأقل.' : 'Choose at least one governorate.');
      return;
    }
    const previousSessionLocation = editor && editor !== 'new'
      ? PORTAL_GOVERNORATES.find((governorate) =>
        governorate.en.toLocaleLowerCase() === editor.cityEn?.trim().toLocaleLowerCase() ||
        governorate.ar === editor.cityAr?.trim(),
      )
      : undefined;
    const selectedCity =
      previousSessionLocation && targetGovernorates.includes(previousSessionLocation.en)
        ? previousSessionLocation
        : PORTAL_GOVERNORATES.find((governorate) => targetGovernorates.includes(governorate.en));
    const data = {
      titleEn: String(form.get('titleEn')).trim(), titleAr: String(form.get('titleAr')).trim(),
      descriptionEn: String(form.get('descriptionEn')).trim(), descriptionAr: String(form.get('descriptionAr')).trim(),
      sessionDate, startTime, endTime,
      cityEn: selectedCity?.en ?? null,
      cityAr: selectedCity?.ar ?? null,
      allGovernorates: targetGovernorates.length === PORTAL_GOVERNORATES.length,
      targetGovernorates: targetGovernorates as SessionInput['targetGovernorates'],
      publicLinkEnabled: form.get('publicLinkEnabled') === 'on',
      accessEmailGroupIds: form.getAll('accessEmailGroupIds').map(Number).filter(Number.isFinite),
      deliveryType,
      venueEn: String(form.get('venueEn') || '').trim() || null,
      venueAr: String(form.get('venueAr') || '').trim() || null,
      recordingUrl: String(form.get('recordingUrl') || '').trim() || null,
      zoomUrl: String(form.get('zoomUrl') || '').trim() || null,
      showZoomLinkImmediately: form.get('showZoomLinkImmediately') === 'on',
      reminderCc: String(form.get('reminderCc') || '').trim() || null,
      reminderEnabled: form.get('reminderEnabled') === 'on',
      reminderLeadMinutes: Number(form.get('reminderLeadMinutes') || (editor !== 'new' ? editor?.reminderLeadMinutes ?? 1440 : 1440)) as Session['reminderLeadMinutes'],
      reminderEmailGroupIds: form.getAll('reminderEmailGroupIds').map(Number).filter(Number.isFinite),
      reminderEmailGroupId: form.getAll('reminderEmailGroupIds').length
        ? (Number(form.getAll('reminderEmailGroupIds')[0]) || null)
        : null,
    };
    const onSuccess = () => { setEditor(null); refresh(); setNotice(language === 'ar' ? 'تم حفظ الجلسة.' : 'Session saved.'); };
    if (editor === 'new') createSession.mutate({ data }, { onSuccess });
    else if (editor) updateSession.mutate({ id: editor.id, data }, { onSuccess });
  };
  const confirmAnnouncement = (cc: string, emailGroupIds: number[]) => {
    if (!announcement) return;
    sendAnnouncement.mutate({ data: {
      sessionId: announcement.session.id,
      kind: announcement.kind === 'reminder' ? 'reminder' : 'recording',
      cc,
      ...(emailGroupIds.length ? { emailGroupIds } : {}),
    } }, {
      onSuccess: (result) => {
        setNotice(language === 'ar' ? `تم الإرسال إلى ${result.sent} مشاركًا.` : `Sent to ${result.sent} participants${result.failed ? `; ${result.failed} failed` : ''}.`);
        const queryKey = getGetAdminSessionAnnouncementStatusQueryKey(announcement.session.id);
        queryClient.setQueryData<AnnouncementResult[]>(queryKey, (previous) => [
          result,
          ...(previous ?? []).filter((item) => item.kind !== result.kind),
        ]);
        setAnnouncementStatusSessionId(announcement.session.id);
        setTab('sessions');
        void queryClient.invalidateQueries({ queryKey });
        setAnnouncement(null);
      },
      onError: () => setNotice(language === 'ar' ? 'تعذّر إرسال الرسالة. حاول مرة أخرى.' : 'Announcement could not be sent. Please try again.'),
    });
  };
  const tabs: { id: AdminTab; label: string; icon: typeof LayoutDashboard }[] = [
    { id: 'overview', label: language === 'ar' ? 'نظرة عامة' : 'Overview', icon: LayoutDashboard },
    { id: 'sessions', label: language === 'ar' ? 'الجلسات' : 'Sessions', icon: CalendarDays },
    { id: 'participants', label: language === 'ar' ? 'المشاركون' : 'Participants', icon: Users },
    { id: 'analytics', label: language === 'ar' ? 'المشاهدة' : 'Viewing', icon: Activity },
    { id: 'email', label: language === 'ar' ? 'البريد الإلكتروني' : 'Email', icon: Mail },
    { id: 'email-groups', label: language === 'ar' ? 'مجموعات البريد' : 'Email groups', icon: Users },
    { id: 'team', label: language === 'ar' ? 'إدارة الفريق' : 'Team access', icon: ShieldCheck },
  ];
  if (!isLoaded || teamAccess.isLoading) return <div className="mx-auto max-w-6xl px-5 py-16"><div className="h-12 w-1/3 animate-pulse rounded bg-secondary" /><div className="mt-8 grid gap-4 sm:grid-cols-4">{[1, 2, 3, 4].map((item) => <div key={item} className="h-28 animate-pulse rounded-2xl bg-secondary" />)}</div></div>;
  if (!isAdmin) {
    const status = (teamAccess.error as { status?: number } | null)?.status;
    if (status !== 401 && status !== 403) return <div className="mx-auto max-w-xl px-5 py-16"><ErrorLine language={language} onRetry={() => void teamAccess.refetch()} /></div>;
    return <div className="mx-auto max-w-6xl px-5 py-16"><div className="mx-auto max-w-xl rounded-3xl border border-border bg-card p-8 text-center"><LockKeyhole className="mx-auto text-accent" /><h1 className="mt-4 text-2xl font-semibold">{language === 'ar' ? 'لا تملك صلاحية الوصول' : 'Administrator access required'}</h1><p className="mt-2 text-sm leading-6 text-muted-foreground">{language === 'ar' ? 'هذه المساحة متاحة للمسؤولين المدعوين فقط.' : 'This workspace is available to invited administrators only.'}</p><button onClick={() => setLocation('/')} className="mt-5 text-sm font-semibold text-primary">{language === 'ar' ? 'العودة إلى البوابة' : 'Return to the portal'}</button><div className="mt-5"><SignOutAction language={language} /></div></div></div>;
  }
  return <main className="mx-auto max-w-[1320px] px-5 pb-16 pt-5 md:px-10 md:pt-10" dir={language === 'ar' ? 'rtl' : 'ltr'}>
    <div className="flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
      <div><p className="text-[10px] font-semibold uppercase tracking-[.2em] text-accent">{language === 'ar' ? 'مساحة الفريق' : 'TEAM WORKSPACE'}</p><h1 className={`mt-2 text-4xl font-semibold tracking-[-.06em] ${language === 'ar' ? 'font-arabic' : ''}`}>{language === 'ar' ? 'صباح الخير،' : 'Good morning,'} {user?.firstName || (language === 'ar' ? 'فريق البرنامج' : 'program team')}</h1><p className="mt-2 text-sm text-muted-foreground">{language === 'ar' ? 'إدارة جلسات البرنامج ومتابعة المجتمع.' : 'The sessions, people, and small details that keep the program moving.'}</p></div>
      <div className="flex items-center gap-2"><SignOutAction language={language} /><button onClick={() => setEditor('new')} className="portal-button inline-flex h-11 items-center justify-center gap-2 self-start rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground sm:self-auto" data-testid="button-create-session"><Plus size={16} />{language === 'ar' ? 'جلسة جديدة' : 'New session'}</button></div>
    </div>
    <div className="mt-8 flex gap-2 overflow-x-auto border-b border-border pb-3">{tabs.map(({ id: tabId, label, icon: Icon }) => <button key={tabId} onClick={() => setTab(tabId)} className={`flex shrink-0 items-center gap-2 rounded-full px-4 py-2.5 text-xs font-semibold transition ${tab === tabId ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-secondary'}`} data-testid={`tab-admin-${tabId}`}><Icon size={14} />{label}</button>)}</div>
    {notice && <div className="mt-5 flex items-center justify-between rounded-xl border border-primary/20 bg-[#fff1f2] px-4 py-3 text-sm text-primary" role="status" data-testid="status-admin-notice"><span>{notice}</span><button aria-label={language === 'ar' ? 'إغلاق الإشعار' : 'Dismiss notification'} onClick={() => setNotice('')} data-testid="button-dismiss-admin-notice"><X size={15} /></button></div>}
    {(overview.isError || sessions.isError || reminderFailures.isError) && <div className="mt-5"><ErrorLine language={language} onRetry={() => { void overview.refetch(); void sessions.refetch(); void reminderFailures.refetch(); }} /></div>}

    {tab === 'overview' && <section className="page-in pt-7">
      <ReminderFailureWarning failures={reminderFailures.data ?? []} language={language} onReview={() => setTab('sessions')} />
      {overview.isLoading && <div className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{[1, 2, 3, 4].map((i) => <div key={i} className="h-28 animate-pulse rounded-2xl bg-secondary" />)}</div>}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{stats.map(({ label, value, icon: Icon }, i) => <div key={label} className={`rounded-2xl border border-border bg-card p-5 ${i === 0 ? 'bg-[#fff1f2]' : ''}`} data-testid={`stat-admin-${i}`}><div className="flex items-center justify-between"><span className="text-xs text-muted-foreground">{label}</span><Icon size={16} className="text-primary" /></div><p className="mt-5 font-mono text-3xl font-medium tracking-[-.06em]">{value}</p></div>)}</div>
      <div className="mt-8 grid gap-6 lg:grid-cols-[1.2fr_.8fr]">
        <section className="rounded-2xl border border-border bg-card p-5 sm:p-6"><div className="flex items-center justify-between"><div><p className="text-[10px] uppercase tracking-[.17em] text-accent">{language === 'ar' ? 'على التقويم' : 'ON THE CALENDAR'}</p><h2 className="mt-1 text-lg font-semibold">{language === 'ar' ? 'الجلسات القادمة' : 'Coming up next'}</h2></div><button onClick={() => setTab('sessions')} className="text-xs font-semibold text-primary">{language === 'ar' ? 'كل الجلسات' : 'All sessions'} <ChevronRight size={13} className="inline" /></button></div>
          {(overview.data?.upcomingSessions || []).length === 0 ? <EmptyPanel language={language} text={language === 'ar' ? 'لا توجد جلسات قادمة بعد.' : 'No sessions on the calendar yet.'} /> : <div className="mt-5 divide-y divide-border">{overview.data?.upcomingSessions.slice(0, 4).map((s) => <div key={s.id} className="flex items-center justify-between gap-3 py-4 first:pt-0 last:pb-0"><div className="min-w-0"><p className="truncate text-sm font-semibold">{language === 'ar' ? s.titleAr : s.titleEn}</p><p className="mt-1 text-xs text-muted-foreground">{formatSessionSchedule(s, language)}{getSessionCity(s, language) ? ` · ${getSessionCity(s, language)}` : ''}</p></div><button className="rounded-full border border-border p-2 text-primary hover:bg-secondary" onClick={() => setAnnouncement({ session: s, kind: 'reminder' })} title={language === 'ar' ? 'إرسال تذكير' : 'Send reminder'} data-testid={`button-reminder-${s.id}`}><Bell size={15} /></button></div>)}</div>}
        </section>
        <section className="rounded-2xl bg-primary p-6 text-primary-foreground"><p className="text-[10px] uppercase tracking-[.17em] text-primary-foreground/65">{language === 'ar' ? 'ملاحظة' : 'A NOTE ON VIEWING'}</p><span className="mt-5 flex h-10 w-10 items-center justify-center rounded-full bg-primary-foreground/10"><CircleHelp size={17} /></span><h2 className="mt-4 text-lg font-semibold">{language === 'ar' ? 'بيانات مفيدة، لا مراقبة.' : 'A useful signal, not surveillance.'}</h2><p className="mt-2 text-sm leading-6 text-primary-foreground/75">{language === 'ar' ? 'يعكس وقت المشاهدة النشط المدة التقريبية التي بقيت فيها صفحة التسجيل مفتوحة، ولا يؤكد تشغيل الفيديو.' : 'Active viewing time estimates how long a recording page stays open. It does not confirm that a video was played.'}</p><button onClick={() => setTab('analytics')} className="mt-5 inline-flex items-center gap-2 text-xs font-semibold">{language === 'ar' ? 'عرض النشاط' : 'See viewing activity'} <ArrowUpRight size={14} /></button></section>
      </div>
    </section>}

    {tab === 'sessions' && <section className="page-in pt-7">
      <ReminderFailureWarning failures={reminderFailures.data ?? []} language={language} />
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border p-4">
        <p className="text-xs text-muted-foreground">{language === 'ar' ? 'أضف روابط Zoom من الجدول المرفوع إلى الجلسات المطابقة، دون تغيير الروابط المحفوظة.' : 'Add Zoom links from the uploaded schedule to matching sessions without changing saved links.'}</p>
        <button type="button" disabled={importZoomLinks.isPending} data-testid="button-import-zoom-links" className="rounded-lg border border-primary px-3 py-2 text-xs font-semibold text-primary disabled:opacity-50" onClick={() => importZoomLinks.mutate(undefined, {
          onSuccess: (result) => { refresh(); setNotice(language === 'ar' ? `أُضيف ${result.updated} رابط. ${result.alreadySet} روابط محفوظة لم تتغير. ${result.unmatched} جلسات دون رابط مطابق.` : `Added ${result.updated} links. Kept ${result.alreadySet} saved links. ${result.unmatched} sessions have no matching schedule link.`); },
          onError: () => setNotice(language === 'ar' ? 'تعذّر استيراد روابط Zoom. حاول مجدداً.' : 'Could not import Zoom links. Please try again.'),
        })}>{importZoomLinks.isPending ? (language === 'ar' ? 'جارٍ الاستيراد…' : 'Importing…') : (language === 'ar' ? 'استيراد روابط Zoom' : 'Import Zoom links')}</button>
      </div>
       <div className="mb-5 flex flex-col justify-between gap-4 sm:flex-row sm:items-end"><div><h2 className="text-xl font-semibold">{language === 'ar' ? 'إدارة الجلسات' : 'Session library'}</h2><p className="mt-1 text-xs text-muted-foreground">{language === 'ar' ? 'التفاصيل، التسجيلات، وإعلانات البريد الإلكتروني.' : 'Details, recordings, and participant announcements.'}</p></div><div className="flex flex-wrap items-center gap-3"><span className="font-mono text-xs text-muted-foreground">{filteredSessions.length} {language === 'ar' ? 'جلسات' : 'sessions'}</span><label className="sr-only" htmlFor="session-governorate-filter">{language === 'ar' ? 'تصفية الجلسات حسب المحافظة' : 'Filter sessions by governorate'}</label><select id="session-governorate-filter" value={sessionGovernorateFilter} onChange={(event) => setSessionGovernorateFilter(event.target.value)} className="h-10 min-w-[190px] rounded-xl border border-input bg-card px-3 text-xs" data-testid="select-session-governorate-filter"><option value="">{language === 'ar' ? 'كل المحافظات' : 'All governorates'}</option>{sessionGovernorates.map((governorate) => <option key={governorate.value} value={governorate.value}>{language === 'ar' ? governorate.ar : governorate.en}</option>)}{hasSessionsWithoutGovernorate && <option value="__without_governorate__">{language === 'ar' ? 'بلا محافظة' : 'No governorate'}</option>}</select><button type="button" onClick={() => void importWorkshopSchedule()} disabled={isImportingSchedule || sessions.isLoading || sessions.isError || missingScheduleCount === 0} className="rounded-xl border border-border px-3.5 py-2.5 text-xs font-semibold text-foreground transition hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-50" data-testid="button-import-workshop-schedule">{isImportingSchedule ? (language === 'ar' ? 'جارٍ استيراد الجدول…' : 'Importing schedule…') : missingScheduleCount === 0 ? (language === 'ar' ? 'الجدول مضاف' : 'Schedule added') : (language === 'ar' ? `إضافة جدول الورش (${missingScheduleCount})` : `Import workshop schedule (${missingScheduleCount})`)}</button></div></div>
      {scheduleImportResult && <p className="mb-4 rounded-xl border border-border bg-card px-4 py-3 text-xs text-muted-foreground" role="status">{language === 'ar' ? `نتيجة الاستيراد: ${scheduleImportResult.added} أُضيفت، ${scheduleImportResult.skipped} موجودة، ${scheduleImportResult.failed} تعذّرت.` : `Import result: ${scheduleImportResult.added} added, ${scheduleImportResult.skipped} already listed, ${scheduleImportResult.failed} failed.`}</p>}
       {sessions.isLoading ? <LoadingLine label={language === 'ar' ? 'جارٍ تحميل الجلسات…' : 'Loading sessions…'} /> : allSessions.length === 0 ? <EmptyPanel language={language} text={language === 'ar' ? 'ابدأ بإضافة الجلسة الأولى.' : 'Your first session is ready to take shape.'} action={<button onClick={() => setEditor('new')} className="mt-4 inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-xs font-semibold text-primary-foreground"><Plus size={14} />{language === 'ar' ? 'إضافة جلسة' : 'Add a session'}</button>} /> : filteredSessions.length === 0 ? <EmptyPanel language={language} text={language === 'ar' ? 'لا توجد جلسات لهذه المحافظة.' : 'No sessions for this governorate.'} /> :
         <div className="space-y-3">{filteredSessions.slice().sort((a, b) => getSessionSortTime(b) - getSessionSortTime(a)).map((session) => <div key={session.id} className="rounded-2xl border border-border bg-card p-5 sm:flex sm:items-center sm:justify-between sm:gap-6" data-testid={`row-admin-session-${session.id}`}>
          <div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><h3 className="text-sm font-semibold">{language === 'ar' ? session.titleAr : session.titleEn}</h3><span className={`rounded-full px-2.5 py-1 text-[9px] font-semibold uppercase tracking-[.1em] ${session.recordingUrl ? 'bg-[#fff1f2] text-primary' : 'bg-secondary text-muted-foreground'}`}>{session.recordingUrl ? (language === 'ar' ? 'تسجيل متاح' : 'Recording live') : (language === 'ar' ? 'بدون تسجيل' : 'No recording')}</span>{getSessionTargetGovernorates(session).length === PORTAL_GOVERNORATES.length ? <span className="rounded-full bg-blue-50 px-2.5 py-1 text-[9px] font-semibold text-blue-800">{language === 'ar' ? 'كل المحافظات' : 'All governorates'}</span> : getSessionTargetGovernorates(session).length > 1 && <span className="rounded-full bg-blue-50 px-2.5 py-1 text-[9px] font-semibold text-blue-800">{getSessionTargetGovernorateLabels(session, language).join(language === 'ar' ? ' · ' : ' · ')}</span>}</div><p className="mt-2 text-xs text-muted-foreground">{formatSessionSchedule(session, language)}</p><p className="mt-1 text-xs text-muted-foreground">{[getSessionCity(session, language), getSessionDeliveryType(session, language), getSessionVenue(session, language)].filter(Boolean).join(' · ')}</p><AnnouncementStatusPanel session={session} language={language} expanded={announcementStatusSessionId === session.id} onToggle={() => setAnnouncementStatusSessionId((current) => current === session.id ? null : session.id)} />{session.reminderEnabled && <ReminderStatusPanel session={session} language={language} />}</div>
          <div className="mt-4 flex flex-wrap gap-2 sm:mt-0">
            <button onClick={() => setEditor(session)} className="rounded-lg border border-border px-3 py-2 text-xs font-semibold hover:bg-secondary" data-testid={`button-edit-session-${session.id}`}>{language === 'ar' ? 'تعديل' : 'Edit'}</button>
            <button onClick={() => setAnnouncement({ session, kind: 'reminder' })} className="rounded-lg border border-border px-3 py-2 text-xs font-semibold hover:bg-secondary" data-testid={`button-send-reminder-${session.id}`}><Mail size={13} className="mr-1 inline" />{language === 'ar' ? 'تذكير' : 'Reminder'}</button>
            <WhatsAppShare session={session} language={language} />
            {session.recordingUrl && <button onClick={() => setAnnouncement({ session, kind: 'recording' })} className="rounded-lg border border-border px-3 py-2 text-xs font-semibold hover:bg-secondary" data-testid={`button-send-recording-${session.id}`}><Send size={13} className="mr-1 inline" />{language === 'ar' ? 'إعلان التسجيل' : 'Recording email'}</button>}
            <button onClick={() => { if (window.confirm(language === 'ar' ? 'هل تريد حذف هذه الجلسة؟ لا يمكن التراجع عن هذا الإجراء.' : 'Delete this session? This cannot be undone.')) deleteSession.mutate({ id: session.id }, { onSuccess: () => { refresh(); setNotice(language === 'ar' ? 'تم حذف الجلسة.' : 'Session deleted.'); } }); }} disabled={deleteSession.isPending} className="rounded-lg border border-destructive/20 px-3 py-2 text-xs font-semibold text-destructive hover:bg-destructive/5" data-testid={`button-delete-session-${session.id}`}>{language === 'ar' ? 'حذف' : 'Delete'}</button>
          </div>
        </div>)}</div>}
    </section>}

    {tab === 'participants' && <section className="page-in pt-7">
      <div className="mb-5 flex flex-col justify-between gap-4 sm:flex-row sm:items-end"><div><h2 className="text-xl font-semibold">{language === 'ar' ? 'المشاركون' : 'People in the room'}</h2><p className="mt-1 text-xs text-muted-foreground">{language === 'ar' ? 'مسجّلون بالبريد الإلكتروني دون الحاجة إلى حساب.' : 'Registered by email; no participant accounts are created.'}</p></div><label className="relative block w-full sm:max-w-[260px]"><Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder={language === 'ar' ? 'ابحث عن مشارك' : 'Find a participant'} className="h-10 w-full rounded-xl border border-input bg-card pl-9 pr-3 text-xs" data-testid="input-search-participants" /></label></div>
      {!participants.isLoading && !participants.isError && (sessions.isLoading
        ? <LoadingLine label={language === 'ar' ? 'جارٍ تحميل قائمة المحافظات…' : 'Loading available governorates…'} />
        : sessions.isError
          ? <ErrorLine language={language} onRetry={() => void sessions.refetch()} />
          : <BulkGovernorateImport participants={allParticipants} sessions={allSessions} language={language} />)}
      {participants.isLoading ? <LoadingLine label={language === 'ar' ? 'جارٍ تحميل المشاركين…' : 'Loading participants…'} /> : participants.isError ? <ErrorLine language={language} onRetry={() => void participants.refetch()} /> : filteredParticipants.length === 0 ? <EmptyPanel language={language} text={search ? (language === 'ar' ? 'لا توجد نتائج لهذا البحث.' : 'No participants match that search.') : (language === 'ar' ? 'سيظهر المشاركون بعد التسجيل.' : 'Participants will appear here as they register.')} /> :
        <div className="overflow-hidden rounded-2xl border border-border bg-card"><div className="hidden grid-cols-[1.1fr_1.35fr_.9fr_.7fr_1.25fr] gap-4 bg-secondary/60 px-5 py-3 text-[10px] font-semibold uppercase tracking-[.13em] text-muted-foreground lg:grid"><span>{language === 'ar' ? 'الاسم' : 'Name'}</span><span>{language === 'ar' ? 'البريد الإلكتروني' : 'Email'}</span><span>{language === 'ar' ? 'الحالة' : 'Status'}</span><span>{language === 'ar' ? 'المحافظة' : 'Governorate'}</span><span>{language === 'ar' ? 'الإجراء' : 'Action'}</span></div>
          {filteredParticipants.map((person) => {
            const pending = person.approvalStatus === 'pending';
            const active = Boolean(person.verifiedAt);
            const statusLabel = pending
              ? (language === 'ar' ? 'بانتظار الموافقة' : 'Pending approval')
              : active
                ? (language === 'ar' ? 'نشط · تم التحقق' : 'Active · verified')
                : (language === 'ar' ? 'تمت الموافقة · بانتظار التحقق' : 'Approved · not verified');
            return <div key={person.id} className="grid gap-2 border-t border-border px-5 py-4 first:border-0 lg:grid-cols-[1.1fr_1.35fr_.9fr_.7fr_1.25fr] lg:items-center lg:gap-4" data-testid={`row-participant-${person.id}`}>
              <span className="text-sm font-semibold">{person.name}</span>
              <a href={`mailto:${person.email}`} className="text-xs text-primary no-underline hover:underline">{person.email}</a>
              <span className={`w-fit rounded-full px-2.5 py-1 text-[10px] font-semibold ${pending ? 'bg-[#fff1f2] text-primary' : active ? 'bg-secondary text-foreground' : 'bg-amber-50 text-amber-800'}`} data-testid={`status-participant-${person.id}`}>{statusLabel}</span>
              <ParticipantGovernorate person={person} language={language} />
              <div className="flex flex-wrap items-center gap-2">
              {pending || (person.approvalStatus === 'approved' && !active) ? <button type="button" onClick={() => setParticipantInvite({ person, resend: !pending })} disabled={approveParticipant.isPending || !person.governorate} title={!person.governorate ? (language === 'ar' ? 'اختر المحافظة أولاً' : 'Choose a governorate first') : undefined} className="inline-flex w-fit items-center gap-2 rounded-lg bg-primary px-3 py-2 text-[11px] font-semibold text-primary-foreground disabled:cursor-not-allowed disabled:opacity-50" data-testid={`${pending ? 'button-approve-participant' : 'button-resend-participant-link'}-${person.id}`}>
                <Send size={13} />{approveParticipant.isPending ? (language === 'ar' ? 'جارٍ الإرسال…' : 'Sending…') : pending ? (language === 'ar' ? 'موافقة وإرسال الرابط' : 'Approve & send link') : (language === 'ar' ? 'إعادة إرسال الرابط' : 'Send link again')}
              </button> : <span className="text-xs text-muted-foreground">{language === 'ar' ? 'تم التحقق' : 'Verified'}</span>}
              <RemovePortalMember participant={person} language={language} />
              </div>
              <span className="text-[10px] text-muted-foreground lg:hidden">{language === 'ar' ? `تاريخ التسجيل: ${formatDate(person.createdAt, language, false)}` : `Joined ${formatDate(person.createdAt, language, false)}`}</span>
            </div>;
          })}
        </div>}
    </section>}

    {tab === 'analytics' && <section className="page-in pt-7">
      <div className="mb-5 flex flex-col justify-between gap-4 sm:flex-row sm:items-end"><div><h2 className="text-xl font-semibold">{language === 'ar' ? 'نشاط المشاهدة' : 'Active viewing time'}</h2><p className="mt-1 max-w-xl text-xs leading-5 text-muted-foreground">{language === 'ar' ? 'وقت تقريبي لفتح صفحة التسجيل، وليس دليلًا على مشاهدة الفيديو.' : 'Approximate time with a recording page open, not proof of video playback.'}</p></div>
        <div className="flex flex-wrap gap-3">
          <label className="sr-only" htmlFor="analytics-session">{language === 'ar' ? 'اختر جلسة' : 'Choose a session'}</label>
          <select id="analytics-session" value={analyticsId || ''} onChange={(event) => { setSelectedAnalytics(Number(event.target.value)); setAnalyticsGovernorateFilter(''); }} className="h-10 min-w-[220px] rounded-xl border border-input bg-card px-3 text-xs" data-testid="select-analytics-session">{allSessions.map((session) => <option key={session.id} value={session.id}>{language === 'ar' ? session.titleAr : session.titleEn}</option>)}</select>
          <label className="sr-only" htmlFor="analytics-governorate">{language === 'ar' ? 'تصفية النشاط حسب المحافظة' : 'Filter viewing activity by governorate'}</label>
          <select id="analytics-governorate" value={analyticsGovernorateFilter} onChange={(event) => setAnalyticsGovernorateFilter(event.target.value)} className="h-10 min-w-[190px] rounded-xl border border-input bg-card px-3 text-xs" data-testid="select-analytics-governorate">
            <option value="">{language === 'ar' ? 'كل المحافظات' : 'All governorates'}</option>
            {analyticsGovernorates.map((governorate) => <option key={governorate.value} value={governorate.value}>{governorate.label}</option>)}
            {hasUnassignedAnalyticsGovernorate && <option value="__without_governorate__">{language === 'ar' ? 'بلا محافظة' : 'No governorate'}</option>}
          </select>
        </div>
      </div>
      {analytics.isLoading ? <LoadingLine label={language === 'ar' ? 'جارٍ تحميل النشاط…' : 'Loading viewing activity…'} /> : analytics.isError ? <ErrorLine language={language} onRetry={() => void analytics.refetch()} /> : (analytics.data || []).length === 0 ? <EmptyPanel language={language} text={language === 'ar' ? 'لا يوجد نشاط مسجّل لهذه الجلسة.' : 'No viewing activity has been recorded for this session.'} /> : filteredAnalytics.length === 0 ? <EmptyPanel language={language} text={language === 'ar' ? 'لا يوجد نشاط لهذه المحافظة.' : 'No viewing activity for this governorate.'} /> :
        <div className="overflow-hidden rounded-2xl border border-border bg-card"><div className="hidden grid-cols-[1.2fr_1.5fr_.8fr_1fr] gap-4 bg-secondary/60 px-5 py-3 text-[10px] font-semibold uppercase tracking-[.13em] text-muted-foreground sm:grid"><span>{language === 'ar' ? 'المشارك' : 'Participant'}</span><span>{language === 'ar' ? 'البريد الإلكتروني' : 'Email'}</span><span>{language === 'ar' ? 'وقت نشط تقريبي' : 'Approx. active time'}</span><span>{language === 'ar' ? 'آخر نشاط' : 'Last active'}</span></div>
          {filteredAnalytics.map((entry) => <div key={entry.participantId} className="grid gap-2 border-t border-border px-5 py-4 first:border-0 sm:grid-cols-[1.2fr_1.5fr_.8fr_1fr] sm:items-center sm:gap-4" data-testid={`row-viewing-${entry.participantId}`}><span className="text-sm font-semibold">{entry.name}</span><span className="text-xs text-muted-foreground">{entry.email}</span><span className="font-mono text-xs text-primary">{Math.floor(entry.watchedSeconds / 60)}m {entry.watchedSeconds % 60}s</span><span className="text-xs text-muted-foreground">{entry.lastWatchedAt ? formatDate(entry.lastWatchedAt, language) : '—'}</span></div>)}
        </div>}
    </section>}

    {tab === 'email' && <section className="page-in max-w-3xl pt-7">
      <div className="rounded-2xl border border-border bg-card p-6 sm:p-8" data-testid="panel-admin-gmail">
        <div className="flex items-start gap-4">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-secondary text-primary"><Mail size={19} /></span>
          <div className="min-w-0 flex-1">
            <p className="text-[10px] font-semibold uppercase tracking-[.17em] text-accent">{language === 'ar' ? 'إعدادات البريد' : 'EMAIL SETTINGS'}</p>
            <h2 className={`mt-1 text-xl font-semibold ${language === 'ar' ? 'font-arabic' : ''}`}>{language === 'ar' ? 'بريد الجلسات' : 'Session email'}</h2>
            <p className={`mt-2 text-sm leading-6 text-muted-foreground ${language === 'ar' ? 'font-arabic' : ''}`}>{language === 'ar' ? 'تُرسل التذكيرات وإعلانات التسجيل من صندوق البريد الذي تربطه هنا. لا يمكن للبوابة قراءة رسائلك.' : 'Session reminders and recording announcements are sent from the mailbox connected here. The portal cannot read your messages.'}</p>
          </div>
        </div>
        {gmailStatus.isLoading ? <div className="mt-6"><LoadingLine label={language === 'ar' ? 'جارٍ التحقق من اتصال البريد…' : 'Checking the email connection…'} /></div>
          : gmailStatus.isError ? <div className="mt-6"><ErrorLine language={language} onRetry={() => void gmailStatus.refetch()} /></div>
            : <div className="mt-6 rounded-xl border border-border bg-background/60 p-4" data-testid="status-admin-gmail">
              {gmailStatus.data?.connected ? <>
                <p className="flex items-center gap-2 text-sm font-semibold text-primary"><Check size={16} />{language === 'ar' ? 'البريد متصل' : 'Mailbox connected'}</p>
                <p className="mt-2 break-all text-sm text-foreground" data-testid="text-admin-gmail-address">{gmailStatus.data.mailboxEmail}</p>
              </> : <>
                <p className="text-sm font-semibold">{language === 'ar' ? 'لا يوجد بريد متصل' : 'No mailbox connected'}</p>
                <p className="mt-1 text-xs leading-5 text-muted-foreground">{language === 'ar' ? 'اربط حساب Google لإرسال تحديثات الجلسات.' : 'Connect a Google account to send session updates.'}</p>
              </>}
        {gmailStatus.data?.configured === false && <p className="mt-3 rounded-lg border border-destructive/20 bg-destructive/5 p-3 text-xs leading-5 text-destructive" role="alert" data-testid="status-admin-gmail-setup">{language === 'ar' ? 'إعداد Gmail غير متاح بعد. على مالك المشروع إضافة بيانات اعتماد Google OAuth ومفتاح تشفير رموز الوصول عبر إعدادات الأسرار.' : 'Gmail setup is not available yet. The project owner must add Google OAuth credentials and a token-encryption key in the project secrets.'}</p>}
              <div className="mt-4 flex flex-wrap gap-3">
                {gmailStatus.data?.connected
                  ? <button type="button" onClick={() => disconnectGmail.mutate(undefined, {
                    onSuccess: () => {
                      void queryClient.invalidateQueries({ queryKey: getGetAdminGmailStatusQueryKey() });
                      setNotice(language === 'ar' ? 'تم فصل بريد Gmail.' : 'Gmail mailbox disconnected.');
                    },
                    onError: () => setNotice(language === 'ar' ? 'تعذّر فصل البريد. يرجى المحاولة مرة أخرى.' : 'The mailbox could not be disconnected. Please try again.'),
                  })} disabled={disconnectGmail.isPending} className="rounded-xl border border-border px-4 py-2.5 text-xs font-semibold text-foreground transition hover:bg-secondary disabled:opacity-50" data-testid="button-disconnect-gmail">
                    {disconnectGmail.isPending ? (language === 'ar' ? 'جارٍ الفصل…' : 'Disconnecting…') : (language === 'ar' ? 'فصل البريد' : 'Disconnect mailbox')}
                  </button>
                  : <button type="button" disabled={gmailStatus.data?.configured === false} onClick={() => window.location.assign(`${basePath}/api/admin/gmail/connect`)} className="portal-button inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-xs font-semibold text-primary-foreground disabled:cursor-not-allowed disabled:opacity-50" data-testid="button-connect-gmail">
                    <ExternalLink size={14} />{language === 'ar' ? 'ربط حساب Google' : 'Connect Google account'}
                  </button>}
              </div>
            </div>}
        <CcPresetSettings
          language={language}
          presets={ccPresets.data ?? []}
          loading={ccPresets.isLoading}
          loadError={ccPresets.isError}
          onRetry={() => void ccPresets.refetch()}
          onSaved={() => {
            setNotice(language === 'ar' ? 'تم حفظ قائمة النسخة إلى.' : 'CC list saved.');
          }}
        />
      </div>
    </section>}

    {tab === 'email-groups' && <AdminEmailGroups language={language} />}

    {tab === 'team' && <TeamAccessPanel
      language={language}
      admins={teamAccess.data.admins}
      onInviteSuccess={() => {
        void queryClient.invalidateQueries({ queryKey: getGetAdminTeamAccessQueryKey() });
        setNotice(language === 'ar' ? 'تم إرسال دعوة المسؤول.' : 'Administrator invitation sent.');
      }}
      onRetrySuccess={() => {
        void queryClient.invalidateQueries({ queryKey: getGetAdminTeamAccessQueryKey() });
        setNotice(language === 'ar' ? 'تم إرسال دعوة جديدة للمسؤول.' : 'A fresh administrator invitation was sent.');
      }}
    />}

    {editor && <SessionEditor session={editor === 'new' ? null : editor} language={language} pending={createSession.isPending || updateSession.isPending} onClose={() => setEditor(null)} onSubmit={submitEditor} />}
    {announcement && <AnnouncementConfirm
      session={announcement.session}
      kind={announcement.kind}
      language={language}
      pending={sendAnnouncement.isPending}
      onCancel={() => setAnnouncement(null)}
      onConfirm={confirmAnnouncement}
    />}
    {participantInvite && <ParticipantAccessInviteConfirm key={`${participantInvite.person.id}-${participantInvite.resend}`} person={participantInvite.person} resend={participantInvite.resend} language={language} pending={approveParticipant.isPending} onCancel={() => setParticipantInvite(null)} onConfirm={(cc) => { approveAndSendParticipantLink(participantInvite.person.id, participantInvite.resend, cc); setParticipantInvite(null); }} />}
  </main>;
}

function EmptyPanel({ language, text, action }: { language: Language; text: string; action?: ReactNode }) {
  return <div className="flex flex-col items-center rounded-2xl border border-dashed border-border bg-background/45 px-6 py-12 text-center"><span className="flex h-11 w-11 items-center justify-center rounded-full bg-secondary text-primary"><BookOpen size={18} /></span><p className={`mt-4 max-w-sm text-sm text-muted-foreground ${language === 'ar' ? 'font-arabic' : ''}`}>{text}</p>{action}</div>;
}

function CcPresetSettings({
  language,
  presets,
  loading,
  loadError,
  onRetry,
  onSaved,
}: {
  language: Language;
  presets: CcPreset[];
  loading: boolean;
  loadError: boolean;
  onRetry: () => void;
  onSaved: () => void;
}) {
  const isAr = language === 'ar';
  const client = useQueryClient();
  const createPreset = useCreateAdminCcPreset();
  const updatePreset = useUpdateAdminCcPreset();
  const deletePreset = useDeleteAdminCcPreset();
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [name, setName] = useState('');
  const [cc, setCc] = useState('');
  const [error, setError] = useState('');
  const selectedPreset = presets.find((preset) => preset.id === selectedId);
  const pending = createPreset.isPending || updatePreset.isPending || deletePreset.isPending;
  const clearEditor = () => {
    setSelectedId(null);
    setName('');
    setCc('');
    setError('');
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!name.trim()) {
      setError(isAr ? 'أدخل اسمًا للقائمة.' : 'Enter a name for this list.');
      return;
    }
    if (!cc.trim() || !isValidCcInput(cc)) {
      setError(isAr ? 'تحقق من عناوين البريد في خانة النسخة إلى.' : 'Check the CC email addresses.');
      return;
    }
    setError('');
    const data = { name: name.trim(), cc };
    const onSuccess = (result: CcPreset) => {
      void client.invalidateQueries({ queryKey: getListAdminCcPresetsQueryKey() });
      setSelectedId(result.id);
      setName(result.name);
      setCc(result.cc);
      setError('');
      onSaved();
    };
    const onError = () => setError(isAr
      ? 'تعذّر حفظ القائمة. تحقق من عدم تكرار الاسم وحاول مرة أخرى.'
      : 'The list could not be saved. Check that its name is unique and try again.');
    if (selectedId === null) {
      createPreset.mutate({ data }, {
        onSuccess,
        onError,
      });
    } else {
      updatePreset.mutate({ id: selectedId, data }, {
        onSuccess,
        onError,
      });
    }
  };

  const remove = () => {
    if (!selectedPreset) return;
    const confirmed = window.confirm(isAr
      ? `هل تريد حذف قائمة «${selectedPreset.name}»؟`
      : `Delete “${selectedPreset.name}”?`);
    if (!confirmed) return;
    deletePreset.mutate({ id: selectedPreset.id }, {
      onSuccess: () => {
        void client.invalidateQueries({ queryKey: getListAdminCcPresetsQueryKey() });
        clearEditor();
        onSaved();
      },
      onError: () => setError(isAr ? 'تعذّر حذف القائمة. حاول مرة أخرى.' : 'The list could not be deleted. Please try again.'),
    });
  };

  return <section className="mt-5 rounded-2xl border border-border bg-card p-6 sm:p-8" data-testid="panel-cc-presets">
    <p className="text-[10px] font-semibold uppercase tracking-[.17em] text-accent">{isAr ? 'قوائم النسخة إلى' : 'CC LISTS'}</p>
    <h2 className={`mt-1 text-xl font-semibold ${isAr ? 'font-arabic' : ''}`}>{isAr ? 'قوائم مستلمين محفوظة' : 'Saved recipient lists'}</h2>
    <p className={`mt-2 text-sm leading-6 text-muted-foreground ${isAr ? 'font-arabic' : ''}`}>{isAr ? 'أنشئ قوائم بأسماء واضحة لجماهير مختلفة. اختر قائمة أو ابدأ دون مستلمين في CC، ويمكنك تعديل العناوين قبل الإرسال.' : 'Create named lists for different audiences. Choose a list or start with no CC recipients; addresses remain editable before sending.'}</p>
    {loading ? <div className="mt-5"><LoadingLine label={isAr ? 'جارٍ تحميل القوائم…' : 'Loading saved lists…'} /></div>
      : loadError ? <div className="mt-4"><ErrorLine language={language} onRetry={onRetry} /></div>
        : <div className="mt-5 grid gap-5 md:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
          <div>
            <button type="button" onClick={clearEditor} className={`mb-2 w-full rounded-xl border px-3 py-2.5 text-start text-xs font-semibold ${selectedId === null ? 'border-primary/40 bg-primary/5 text-primary' : 'border-border hover:bg-secondary'}`} data-testid="button-new-cc-preset">
              <Plus size={14} className="me-2 inline" />{isAr ? 'إنشاء قائمة جديدة' : 'Create a new list'}
            </button>
            {presets.length ? <ul className="space-y-2" data-testid="list-cc-presets">
              {presets.map((preset) => <li key={preset.id}>
                <button type="button" onClick={() => { setSelectedId(preset.id); setName(preset.name); setCc(preset.cc); setError(''); }} className={`w-full rounded-xl border px-3 py-2.5 text-start ${selectedId === preset.id ? 'border-primary/40 bg-primary/5' : 'border-border hover:bg-secondary'}`} data-testid={`button-edit-cc-preset-${preset.id}`}>
                  <span className="block text-xs font-semibold">{preset.name}</span>
                  <span className="mt-1 block truncate text-[10px] text-muted-foreground">{preset.cc || (isAr ? 'بدون مستلمين' : 'No recipients')}</span>
                </button>
              </li>)}
            </ul> : <p className="rounded-xl border border-dashed border-border px-3 py-4 text-xs text-muted-foreground">{isAr ? 'لا توجد قوائم محفوظة بعد.' : 'No saved lists yet.'}</p>}
          </div>
          <form onSubmit={submit} className="rounded-xl border border-border bg-background p-4">
            <h3 className="text-sm font-semibold">{selectedId === null ? (isAr ? 'قائمة جديدة' : 'New list') : (isAr ? 'تعديل القائمة' : 'Edit list')}</h3>
            <label className="mt-4 block">
              <span className="mb-1.5 block text-xs font-medium">{isAr ? 'اسم القائمة' : 'List name'}</span>
              <input value={name} onChange={(event) => { setName(event.target.value); setError(''); }} required maxLength={100} className="h-11 w-full rounded-xl border border-input bg-card px-3 text-sm" data-testid="input-cc-preset-name" />
            </label>
            <CcAddressField value={cc} onChange={(value) => { setCc(value); setError(''); }} language={language} testId="input-cc-preset-recipients" className="mt-4" maxLength={2000} />
            {error && <p className="mt-2 text-xs text-destructive" role="alert" data-testid="status-cc-preset-error">{error}</p>}
            <div className="mt-4 flex flex-wrap justify-end gap-2">
              {selectedPreset && <button type="button" onClick={remove} disabled={pending} className="inline-flex items-center gap-1.5 rounded-lg border border-destructive/25 px-3 py-2 text-xs font-semibold text-destructive disabled:opacity-50" data-testid="button-delete-cc-preset"><Trash2 size={13} />{isAr ? 'حذف' : 'Delete'}</button>}
              <button type="submit" disabled={pending} className="rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-50" data-testid="button-save-cc-preset">
                {pending ? (isAr ? 'جارٍ الحفظ…' : 'Saving…') : selectedId === null ? (isAr ? 'حفظ القائمة' : 'Save list') : (isAr ? 'حفظ التغييرات' : 'Save changes')}
              </button>
            </div>
          </form>
        </div>}
  </section>;
}

function TeamAccessPanel({
  language,
  admins,
  onInviteSuccess,
  onRetrySuccess,
}: {
  language: Language;
  admins: AdminAccessEntry[];
  onInviteSuccess: () => void;
  onRetrySuccess: () => void;
}) {
  const isAr = language === 'ar';
  const invite = useInvitePortalAdmin();
  const retryInvite = useRetryPortalAdminInvitation();
  const [email, setEmail] = useState('');
  const [inviteCc, setInviteCc] = useState('');
  const [retryCc, setRetryCc] = useState('');
  const [retryTarget, setRetryTarget] = useState('');
  const [error, setError] = useState('');
  const [retryError, setRetryError] = useState<{ email: string; message: string } | null>(null);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError('');
    const normalizedEmail = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail) || normalizedEmail.length > 320) {
      setError(isAr ? 'أدخل عنوان بريد إلكتروني صحيحًا.' : 'Enter a valid email address.');
      return;
    }
    if (!isValidCcInput(inviteCc)) {
      setError(isAr ? 'تحقق من عناوين البريد في خانة النسخة إلى.' : 'Check the CC email addresses.');
      return;
    }
    invite.mutate(
      { data: { email: normalizedEmail, cc: inviteCc } },
      {
        onSuccess: () => {
          setEmail('');
          setInviteCc('');
          onInviteSuccess();
        },
        onError: (cause) => {
          const status = (cause as { status?: number }).status;
          if (status === 400) {
            setError(isAr ? 'أدخل عنوان بريد إلكتروني صحيحًا.' : 'Enter a valid email address.');
          } else if (status === 409) {
            setError(isAr ? 'هذا البريد لديه صلاحية مسؤول أو دعوة قائمة بالفعل.' : 'This address already has administrator access or a pending invitation.');
          } else {
            setError(isAr ? 'تعذّر إرسال الدعوة. تحقق من الإعدادات وحاول مرة أخرى.' : 'The invitation could not be delivered. Check the setup and try again.');
          }
        },
      },
    );
  };

  const retryInvitation = (address: string) => {
    if (!isValidCcInput(retryCc)) {
      setRetryError({ email: address, message: isAr ? 'تحقق من عناوين البريد في خانة النسخة إلى.' : 'Check the CC email addresses.' });
      return;
    }
    setRetryError(null);
    retryInvite.mutate(
      { data: { email: address, cc: retryCc } },
      {
        onSuccess: () => { setRetryTarget(''); setRetryCc(''); onRetrySuccess(); },
        onError: (cause) => {
          const status = (cause as { status?: number }).status;
          const message = status === 409
            ? (isAr ? 'لا يمكن إعادة إرسال هذه الدعوة الآن. حدّث القائمة للتحقق من حالتها.' : 'This invitation can no longer be retried. Refresh the list to check its status.')
            : (isAr ? 'تعذّر إرسال الدعوة الجديدة. يرجى المحاولة مرة أخرى.' : 'The fresh invitation could not be delivered. Please try again.');
          setRetryError({ email: address, message });
        },
      },
    );
  };

  return <section className="page-in max-w-3xl pt-7" data-testid="panel-admin-team-access">
    <div className="rounded-2xl border border-border bg-card p-6 sm:p-8">
      <div className="flex items-start gap-4">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-secondary text-primary"><ShieldCheck size={19} /></span>
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[.17em] text-accent">{isAr ? 'صلاحيات الفريق' : 'TEAM PERMISSIONS'}</p>
          <h2 className={`mt-1 text-xl font-semibold ${isAr ? 'font-arabic' : ''}`}>{isAr ? 'إدارة وصول المسؤولين' : 'Manage administrator access'}</h2>
          <p className={`mt-2 text-sm leading-6 text-muted-foreground ${isAr ? 'font-arabic' : ''}`}>{isAr ? 'أرسل دعوة بالبريد الإلكتروني لمن يحتاج إلى إدارة جلسات البرنامج. تُمنح الصلاحية بعد قبول الدعوة وتأكيد البريد نفسه.' : 'Invite teammates who need to manage program sessions. Access is granted after they accept and verify the invited email address.'}</p>
        </div>
      </div>

      <form onSubmit={submit} className="mt-6 grid items-end gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]" noValidate>
        <label className="min-w-0 flex-1">
          <span className="mb-1.5 block text-xs font-medium">{isAr ? 'البريد الإلكتروني للمسؤول' : 'Administrator email'}</span>
          <input
            type="email"
            name="email"
            autoComplete="email"
            maxLength={320}
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder={isAr ? 'name@example.com' : 'name@example.com'}
            className="h-11 w-full rounded-xl border border-input bg-background px-3 text-sm"
            data-testid="input-admin-invite-email"
          />
        </label>
        <CcPresetField value={inviteCc} onChange={setInviteCc} language={language} testId="input-admin-invite-cc" />
        <button
          type="submit"
          disabled={invite.isPending}
          className="portal-button inline-flex h-11 shrink-0 items-center justify-center gap-2 self-end rounded-xl bg-primary px-5 text-xs font-semibold text-primary-foreground disabled:opacity-50"
          data-testid="button-admin-invite"
        >
          {invite.isPending ? <LoaderCircle size={15} className="animate-spin" /> : <Plus size={15} />}
          {invite.isPending ? (isAr ? 'جارٍ إرسال الدعوة…' : 'Sending invitation…') : (isAr ? 'إرسال دعوة' : 'Send invitation')}
        </button>
      </form>
      {error && <p className="mt-3 text-xs text-destructive" role="alert" data-testid="status-admin-invite-error">{error}</p>}

      <div className="mt-8 border-t border-border pt-6">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h3 className={`text-sm font-semibold ${isAr ? 'font-arabic' : ''}`}>{isAr ? 'المسؤولون' : 'Administrators'}</h3>
            <p className="mt-1 text-xs text-muted-foreground">{isAr ? 'لا يمكن إزالة وصول المسؤولين النشطين من هذه الصفحة.' : 'Active administrator access cannot be removed from this page.'}</p>
          </div>
          <span className="rounded-full bg-secondary px-2.5 py-1 font-mono text-[10px] text-muted-foreground">{admins.length}</span>
        </div>
        {admins.length === 0
          ? <div className="mt-5 rounded-xl border border-dashed border-border p-5 text-center text-sm text-muted-foreground">{isAr ? 'لا يوجد مسؤولون لعرضهم.' : 'No administrators to show.'}</div>
          : <ul className="mt-4 divide-y divide-border" data-testid="list-admin-team">
            {admins.map((admin) => <li key={admin.email} className="py-4 first:pt-0 last:pb-0">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex min-w-0 items-center gap-3">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-secondary text-primary"><Mail size={15} /></span>
                  <div className="min-w-0">
                    <p className="break-all text-sm font-medium">{admin.email}</p>
                    {admin.bootstrapOwner && <p className="mt-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">{isAr ? 'المسؤول الأساسي المحمي' : 'Protected bootstrap owner'}</p>}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <RemovePortalMember staff={admin} language={language} />
                  <span className={`inline-flex w-fit items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-semibold ${admin.status === 'active' ? 'bg-emerald-50 text-emerald-700' : admin.invitationStatus === 'expired' ? 'bg-destructive/10 text-destructive' : 'bg-amber-50 text-amber-800'}`} data-testid={`status-admin-${admin.status}`}>
                    <span className="h-1.5 w-1.5 rounded-full bg-current" />
                    {admin.status === 'active'
                      ? (isAr ? 'نشط' : 'Active')
                      : admin.invitationStatus === 'expired'
                        ? (isAr ? 'انتهت صلاحية الدعوة' : 'Invitation expired')
                        : admin.invitationStatus === 'accepted'
                          ? (isAr ? 'قُبلت؛ يلزم تأكيد البريد' : 'Accepted; verify email')
                          : admin.invitationStatus === 'revoked'
                            ? (isAr ? 'الدعوة غير متاحة' : 'Invitation unavailable')
                            : (isAr ? 'الدعوة صالحة بانتظار القبول' : 'Invitation pending · valid')}
                  </span>
                  {admin.status === 'pending' && admin.invitationStatus === 'expired' && retryTarget !== admin.email && <button
                    type="button"
                    onClick={() => { setRetryTarget(admin.email); setRetryCc(''); setRetryError(null); }}
                    disabled={retryInvite.isPending}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-2 text-[10px] font-semibold hover:bg-secondary disabled:opacity-50"
                    data-testid={`button-retry-admin-invitation-${admin.email}`}
                  >
                    {retryInvite.isPending ? <LoaderCircle size={13} className="animate-spin" /> : <Send size={13} />}
                    {isAr ? 'إعادة إرسال الدعوة' : 'Send fresh invitation'}
                  </button>}
                </div>
              </div>
              {retryTarget === admin.email && <div className="mt-3 grid gap-3 rounded-xl border border-border bg-background p-3 sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:items-end">
                <CcPresetField value={retryCc} onChange={setRetryCc} language={language} testId={`input-admin-retry-cc-${admin.email}`} />
                <button type="button" onClick={() => retryInvitation(admin.email)} disabled={retryInvite.isPending} className="rounded-lg bg-primary px-3 py-2 text-[10px] font-semibold text-primary-foreground disabled:opacity-50" data-testid={`button-confirm-admin-retry-${admin.email}`}>{isAr ? 'إرسال الدعوة' : 'Send invitation'}</button>
                <button type="button" onClick={() => { setRetryTarget(''); setRetryCc(''); setRetryError(null); }} className="rounded-lg border border-border px-3 py-2 text-[10px] font-semibold" data-testid={`button-cancel-admin-retry-${admin.email}`}>{isAr ? 'إلغاء' : 'Cancel'}</button>
              </div>}
              {retryError?.email === admin.email && <p className="mt-2 text-xs text-destructive" role="alert" data-testid={`status-admin-retry-error-${admin.email}`}>{retryError.message}</p>}
            </li>)}
          </ul>}
      </div>
    </div>
  </section>;
}

function SessionEditor({ session, language, pending, onClose, onSubmit }: { session: Session | null; language: Language; pending: boolean; onClose: () => void; onSubmit: (event: FormEvent<HTMLFormElement>) => void }) {
  const isAr = language === 'ar';
  const selectedSessionLocation = PORTAL_GOVERNORATES.find((governorate) =>
    governorate.en.toLocaleLowerCase() === session?.cityEn?.trim().toLocaleLowerCase() ||
    governorate.ar === session?.cityAr?.trim(),
  );
  const [selectedGovernorates, setSelectedGovernorates] = useState<string[]>(() => {
    if (session?.targetGovernorates?.length) return session.targetGovernorates;
    if (session?.allGovernorates) return PORTAL_GOVERNORATES.map((item) => item.en);
    return selectedSessionLocation ? [selectedSessionLocation.en] : [];
  });
  const [governorateError, setGovernorateError] = useState(false);
  const allGovernorates = selectedGovernorates.length === PORTAL_GOVERNORATES.length;
  const [publicLinkEnabled, setPublicLinkEnabled] = useState(session?.publicLinkEnabled ?? false);
  const selectedGovernorateLabels = selectedGovernorates.map((target) => {
    const match = PORTAL_GOVERNORATES.find((item) => item.en === target);
    return isAr ? match?.ar ?? target : match?.en ?? target;
  });
  const handleEditorSubmit = (event: FormEvent<HTMLFormElement>) => {
    if (selectedGovernorates.length === 0) {
      event.preventDefault();
      setGovernorateError(true);
      return;
    }
    setGovernorateError(false);
    onSubmit(event);
  };
  const [accessEmailGroupIds, setAccessEmailGroupIds] = useState<number[]>(
    session?.accessEmailGroupIds ?? [],
  );
  const [reminderEnabled, setReminderEnabled] = useState(session?.reminderEnabled ?? false);
  const [reminderEmailGroupIds, setReminderEmailGroupIds] = useState<number[]>(
    session?.reminderEmailGroupIds?.length
      ? session.reminderEmailGroupIds
      : session?.reminderEmailGroupId
        ? [session.reminderEmailGroupId]
        : [],
  );
  const [reminderCc, setReminderCc] = useState(session?.reminderCc ?? '');
  const emailGroups = useListAdminEmailGroups({
    query: { queryKey: getListAdminEmailGroupsQueryKey(), staleTime: 60_000 },
  });
  return createPortal(<div className="fixed inset-0 z-50 flex items-center justify-center bg-foreground/40 p-4 backdrop-blur-[2px]" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="max-h-[92dvh] w-full max-w-2xl overflow-y-auto rounded-[1.5rem] border border-border bg-background p-6 shadow-2xl sm:p-8" role="dialog" aria-modal="true" aria-labelledby="session-editor-title">
      <div className="mb-6 flex items-start justify-between"><div><p className="text-[10px] font-semibold uppercase tracking-[.18em] text-accent">{isAr ? 'تفاصيل البرنامج' : 'PROGRAM DETAILS'}</p><h2 id="session-editor-title" className={`mt-2 text-2xl font-semibold tracking-[-.05em] ${isAr ? 'font-arabic' : ''}`}>{session ? (isAr ? 'تعديل الجلسة' : 'Edit session') : (isAr ? 'إنشاء جلسة' : 'Create a session')}</h2></div><button onClick={onClose} className="rounded-full p-2 text-muted-foreground hover:bg-secondary" aria-label={isAr ? 'إغلاق محرر الجلسة' : 'Close session editor'} data-testid="button-close-session-editor"><X size={18} /></button></div>
       <form onSubmit={handleEditorSubmit} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block"><span className="mb-1.5 block text-xs font-medium">Title · English</span><input name="titleEn" required defaultValue={session?.titleEn || ''} className="h-11 w-full rounded-xl border border-input bg-card px-3 text-sm" /></label>
          <label className="block" dir="rtl"><span className="mb-1.5 block text-xs font-medium font-arabic">العنوان · العربية</span><input name="titleAr" required defaultValue={session?.titleAr || ''} className="font-arabic h-11 w-full rounded-xl border border-input bg-card px-3 text-sm" /></label>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block"><span className="mb-1.5 block text-xs font-medium">Description · English</span><textarea name="descriptionEn" rows={3} defaultValue={session?.descriptionEn || ''} className="w-full rounded-xl border border-input bg-card px-3 py-2.5 text-sm" /></label>
          <label className="block" dir="rtl"><span className="mb-1.5 block text-xs font-medium font-arabic">الوصف · العربية</span><textarea name="descriptionAr" rows={3} defaultValue={session?.descriptionAr || ''} className="font-arabic w-full rounded-xl border border-input bg-card px-3 py-2.5 text-sm" /></label>
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <label className="block"><span className="mb-1.5 block text-xs font-medium">{isAr ? 'التاريخ' : 'Date'}</span><input type="date" name="sessionDate" required defaultValue={session?.sessionDate || ''} className="h-11 w-full rounded-xl border border-input bg-card px-3 text-sm" /></label>
          <label className="block"><span className="mb-1.5 block text-xs font-medium">{isAr ? 'وقت البدء (اختياري)' : 'Start time (optional)'}</span><input type="time" name="startTime" step="60" defaultValue={session?.startTime?.slice(0, 5) || ''} className="h-11 w-full rounded-xl border border-input bg-card px-3 text-sm" /></label>
          <label className="block"><span className="mb-1.5 block text-xs font-medium">{isAr ? 'وقت الانتهاء (اختياري)' : 'End time (optional)'}</span><input type="time" name="endTime" step="60" defaultValue={session?.endTime?.slice(0, 5) || ''} className="h-11 w-full rounded-xl border border-input bg-card px-3 text-sm" /></label>
        </div>
        <fieldset className="rounded-xl border border-border bg-secondary/35 p-4">
          <legend className="px-1 text-xs font-semibold">{isAr ? 'محافظات الجلسة' : 'Session governorates'}</legend>
          <label className="mb-3 flex items-start gap-3 rounded-lg border border-border bg-background/70 p-3 text-xs font-semibold">
            <input
              type="checkbox"
              checked={allGovernorates}
              onChange={(event) => setSelectedGovernorates(event.target.checked ? PORTAL_GOVERNORATES.map((item) => item.en) : [])}
              className="mt-0.5 h-4 w-4 accent-primary"
              data-testid="checkbox-session-all-governorates"
            />
            <span>{isAr ? 'اختيار المحافظات الأربع' : 'Select all four governorates'}</span>
          </label>
          <div className="grid gap-2 sm:grid-cols-2">
            {PORTAL_GOVERNORATES.map((governorate) => (
              <label key={governorate.en} className="flex items-center gap-2 rounded-lg border border-border bg-background px-3 py-2.5 text-xs">
                <input
                  type="checkbox"
                  name="targetGovernorates"
                  value={governorate.en}
                  checked={selectedGovernorates.includes(governorate.en)}
                  onChange={(event) => setSelectedGovernorates((current) =>
                    event.target.checked
                      ? [...current, governorate.en]
                      : current.filter((value) => value !== governorate.en),
                  )}
                  className="h-4 w-4 accent-primary"
                  data-testid={`checkbox-session-governorate-${governorate.en.toLowerCase().replaceAll(' ', '-')}`}
                />
                <span>{governorate.en} · {governorate.ar}</span>
              </label>
            ))}
          </div>
          <p className="mt-3 text-[10px] leading-5 text-muted-foreground">
            {isAr
              ? `المحدد: ${selectedGovernorateLabels.length ? selectedGovernorateLabels.join('، ') : 'لا توجد محافظة'}. اختر محافظة واحدة على الأقل؛ سيظهر الموقع وفقًا لاختيارك.`
              : `Selected: ${selectedGovernorateLabels.length ? selectedGovernorateLabels.join(', ') : 'none'}. Choose at least one; the session location will follow your selection.`}
          </p>
          {governorateError && <p role="alert" className="mt-2 text-xs text-destructive">{isAr ? 'اختر محافظة واحدة على الأقل قبل الحفظ.' : 'Choose at least one governorate before saving.'}</p>}
        </fieldset>
        <div className="rounded-xl border border-border bg-secondary/35 p-4">
          {emailGroups.isError
            ? <p className="mb-2 text-xs text-destructive">{isAr ? 'تعذّر تحميل المجموعات؛ أعد المحاولة قبل الحفظ.' : 'Could not load email groups. Retry before saving.'}</p>
            : null}
          <EmailGroupMultiSelect
            groups={emailGroups.data ?? []}
            selectedIds={accessEmailGroupIds}
            onChange={setAccessEmailGroupIds}
            language={language}
            disabled={pending || emailGroups.isLoading || emailGroups.isError}
            name="accessEmailGroupIds"
            purpose="session-access"
            testId="session-access-email-groups"
          />
          <p className="mt-2 text-[10px] leading-5 text-muted-foreground">
            {isAr
              ? 'عند إيقاف الرابط العام، يجب أن يكون المشارك معتمدًا ومتحققًا من بريده، وعضوًا في مجموعة محددة ومن المحافظات المختارة. جهات الاتصال الخارجية تحتاج إلى التسجيل والموافقة.'
              : 'When public-link access is off, participants must be approved, email-verified, in a selected group, and from a selected governorate. External contacts must register and be approved.'}
          </p>
        </div>
        <label className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50/70 p-4 text-sm font-semibold text-amber-950">
          <input
            type="checkbox"
            name="publicLinkEnabled"
            checked={publicLinkEnabled}
            onChange={(event) => setPublicLinkEnabled(event.target.checked)}
            className="mt-0.5 h-4 w-4 accent-primary"
            data-testid="checkbox-session-public-link"
          />
          <span>
            {isAr ? 'السماح لأي شخص لديه رابط الجلسة بالدخول' : 'Anyone with the session link can open it'}
            <span className="mt-1 block text-[10px] font-normal leading-5 text-amber-900/80">
              {isAr
                ? 'لا يلزم التسجيل أو الموافقة أو الانتماء إلى محافظة أو مجموعة. إرسال بريد عن الجلسة يفتح الرابط تلقائيًا، ويمكن إعادة توجيهه.'
                : 'No registration, approval, governorate, or group membership is required. Sending a session email opens the link automatically; recipients can forward it.'}
            </span>
          </span>
        </label>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block"><span className="mb-1.5 block text-xs font-medium">{isAr ? 'طريقة الحضور' : 'Delivery type'}</span><select name="deliveryType" defaultValue={session?.deliveryType || ''} className="h-11 w-full rounded-xl border border-input bg-card px-3 text-sm"><option value="">{isAr ? 'غير محدد' : 'Not specified'}</option><option value="online">{isAr ? 'عن بُعد' : 'Online'}</option><option value="in-person">{isAr ? 'حضوري' : 'In person'}</option></select></label>
          <span className="hidden sm:block" />
        </div>
        <div className="rounded-xl border border-border bg-secondary/35 p-4">
          <label className="flex items-center gap-3 text-sm font-semibold">
            <input type="checkbox" name="reminderEnabled" checked={reminderEnabled} onChange={(event) => setReminderEnabled(event.target.checked)} className="h-4 w-4 accent-primary" />
            {isAr ? 'جدولة تذكير بالبريد قبل الجلسة' : 'Schedule an email reminder before this session'}
          </label>
          <label className="mt-4 block max-w-xs">
            <span className="mb-1.5 block text-xs font-medium">{isAr ? 'موعد إرسال التذكير' : 'Send reminder'}</span>
            <select name="reminderLeadMinutes" defaultValue={String(session?.reminderLeadMinutes ?? 1440)} disabled={!reminderEnabled} className="h-11 w-full rounded-xl border border-input bg-card px-3 text-sm disabled:opacity-50">
              <option value="60">{isAr ? 'قبل ساعة' : '1 hour before'}</option>
              <option value="1440">{isAr ? 'قبل يوم' : '1 day before'}</option>
              <option value="2880">{isAr ? 'قبل يومين' : '2 days before'}</option>
              <option value="10080">{isAr ? 'قبل أسبوع' : '1 week before'}</option>
            </select>
          </label>
          <div className="mt-4">
            {emailGroups.isError
              ? <p className="mb-2 text-xs text-destructive">{isAr ? 'تعذّر تحميل المجموعات. أعد المحاولة قبل الحفظ.' : 'Could not load email groups. Retry before saving.'}</p>
              : emailGroups.isLoading
                ? <p className="mb-2 text-xs text-muted-foreground">{isAr ? 'جارٍ تحميل المجموعات…' : 'Loading email groups…'}</p>
                : null}
            <EmailGroupMultiSelect
              groups={emailGroups.data ?? []}
              selectedIds={reminderEmailGroupIds}
              onChange={setReminderEmailGroupIds}
              language={language}
              disabled={!reminderEnabled || emailGroups.isLoading || emailGroups.isError}
              name="reminderEmailGroupIds"
              testId="scheduled-reminder-email-groups"
            />
            <p className="mt-2 text-[10px] leading-5 text-muted-foreground">
              {isAr
                ? `يُرسل التذكير إلى المشاركين المؤهلين في ${selectedGovernorateLabels.join('، ') || 'المحافظات المحددة'} وإلى المجموعات المحددة.`
                : `The reminder goes to eligible participants in ${selectedGovernorateLabels.join(', ') || 'the selected governorates'} plus the selected groups.`}
            </p>
          </div>
          <CcPresetField value={reminderCc} onChange={setReminderCc} language={language} testId="input-scheduled-reminder-cc" className="mt-4" name="reminderCc" maxLength={2000} />
          <p className="mt-1 text-[10px] text-muted-foreground">{isAr ? 'تُضاف هذه العناوين تلقائيًا إلى التذكيرات المجدولة.' : 'These addresses are automatically CC’d on scheduled reminders.'}</p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block"><span className="mb-1.5 block text-xs font-medium">Venue · English</span><input name="venueEn" defaultValue={session?.venueEn || ''} className="h-11 w-full rounded-xl border border-input bg-card px-3 text-sm" /></label>
          <label className="block" dir="rtl"><span className="mb-1.5 block text-xs font-medium font-arabic">المكان · العربية</span><input name="venueAr" defaultValue={session?.venueAr || ''} className="font-arabic h-11 w-full rounded-xl border border-input bg-card px-3 text-sm" /></label>
        </div>
        <div className="space-y-3">
          <label className="block"><span className="mb-1.5 block text-xs font-medium">{isAr ? 'رابط اجتماع Zoom (اختياري)' : 'Zoom meeting link (optional)'}</span><input type="url" name="zoomUrl" defaultValue={session?.zoomUrl || ''} maxLength={2048} placeholder="https://us02web.zoom.us/j/…" dir="ltr" className="h-11 w-full rounded-xl border border-input bg-white px-3 text-sm text-black" data-testid="input-session-zoom-url" /></label>
          <label className="flex items-start gap-3 rounded-xl border border-border bg-secondary/35 p-4 text-sm font-semibold">
            <input type="checkbox" name="showZoomLinkImmediately" defaultChecked={session?.showZoomLinkImmediately ?? false} className="mt-0.5 h-4 w-4 accent-primary" data-testid="checkbox-show-zoom-link-immediately" />
            <span>
              {isAr ? 'إظهار رابط Zoom للمشاركين الآن' : 'Show the Zoom link to participants now'}
              <span className="mt-1 block text-[10px] font-normal leading-5 text-muted-foreground">
                {isAr
                  ? `يظهر الرابط للمشاركين المعتمدين في ${selectedGovernorateLabels.join('، ') || 'المحافظات المحددة'} فور الحفظ، ويختفي عند انتهاء الجلسة. يلزم تحديد وقت انتهاء؛ وإلا يبقى مخفيًا.`
                  : `The link appears to approved participants in ${selectedGovernorateLabels.join(', ') || 'the selected governorates'} as soon as you save, and disappears when the session ends. An end time is required; otherwise it stays hidden.`}
              </span>
            </span>
          </label>
          <p className="text-[10px] leading-5 text-muted-foreground">
            {isAr
              ? 'عند إيقاف الخيار، يظهر الرابط تلقائيًا قبل 5 دقائق من البداية وحتى نهاية الجلسة.'
              : 'When this option is off, the link appears automatically five minutes before the session and remains available until it ends.'}
          </p>
        </div>
        <label className="block"><span className="mb-1.5 block text-xs font-medium">{isAr ? 'رابط تسجيل Google Drive (اختياري)' : 'Google Drive recording URL (optional)'}</span><input type="url" name="recordingUrl" defaultValue={session?.recordingUrl || ''} placeholder="https://drive.google.com/file/d/…" className="h-11 w-full rounded-xl border border-input bg-card px-3 text-sm" /><span className="mt-1 block text-[10px] text-muted-foreground">{isAr ? 'تأكد من إتاحة الرابط للمشاركين.' : 'Make sure participants have permission to view the file.'}</span></label>
        <div className="flex justify-end gap-3 border-t border-border pt-5"><button type="button" onClick={onClose} className="rounded-xl px-4 py-2.5 text-xs font-semibold text-muted-foreground hover:bg-secondary">{isAr ? 'إلغاء' : 'Cancel'}</button><button disabled={pending} className="portal-button rounded-xl bg-primary px-5 py-2.5 text-xs font-semibold text-primary-foreground" data-testid="button-save-session">{pending ? (isAr ? 'جارٍ الحفظ…' : 'Saving…') : (isAr ? 'حفظ الجلسة' : 'Save session')}</button></div>
      </form>
    </section>
  </div>, document.body);
}

function ReminderFailureWarning({ failures, language, onReview }: {
  failures: AdminReminderFailure[];
  language: Language;
  onReview?: () => void;
}) {
  if (failures.length === 0) return null;
  const isAr = language === 'ar';
  return <section className="mb-5 rounded-2xl border border-red-200 bg-red-50 p-4 text-red-900 sm:p-5" role="alert" data-testid="admin-reminder-failures">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-start gap-3">
        <AlertTriangle size={18} className="mt-0.5 shrink-0 text-red-700" />
        <div>
          <h2 className="text-sm font-semibold">{isAr ? 'توجد تذكيرات مجدولة فاشلة' : 'Scheduled reminders need attention'}</h2>
          <p className="mt-1 text-xs text-red-800">{isAr ? `هناك ${failures.length} جلسات قادمة لديها رسائل تذكير فاشلة.` : `${failures.length} upcoming ${failures.length === 1 ? 'session has' : 'sessions have'} failed reminder deliveries.`}</p>
        </div>
      </div>
      {onReview && <button type="button" onClick={onReview} className="rounded-lg border border-red-300 px-3 py-2 text-xs font-semibold text-red-800 hover:bg-red-100" data-testid="button-review-reminder-failures">{isAr ? 'عرض الجلسات' : 'Review sessions'}</button>}
    </div>
    <ul className="mt-3 max-h-64 divide-y divide-red-200 overflow-y-auto border-t border-red-200" data-testid="admin-reminder-failure-list">
      {failures.map((failure) => <li key={failure.sessionId} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs" data-testid={`admin-reminder-failure-${failure.sessionId}`}>
        <div className="min-w-0">
          <p className="truncate font-semibold">{isAr ? failure.titleAr : failure.titleEn}</p>
          <p className="mt-0.5 text-red-800">{formatDate(failure.startsAt, language)}</p>
        </div>
        <span className="shrink-0 rounded-full bg-white/80 px-2.5 py-1 font-semibold text-red-800">{isAr ? `${failure.failedCount} تذكير فاشل` : `${failure.failedCount} ${failure.failedCount === 1 ? 'failed reminder' : 'failed reminders'}`}</span>
      </li>)}
    </ul>
  </section>;
}

function csvCell(value: string): string {
  const safeValue = /^[\u0000-\u0020]*[=+\-@]/.test(value) ? `'${value}` : value;
  return `"${safeValue.replace(/"/g, '""')}"`;
}

function FailedRecipientsExportButton({ sessionId, send, language }: {
  sessionId: number;
  send: AnnouncementResult;
  language: Language;
}) {
  const isAr = language === 'ar';
  const [notice, setNotice] = useState('');
  const failedRecipients = useGetAdminAnnouncementFailedRecipients(sessionId, send.sendId, {
    query: { enabled: false, retry: false },
  });

  const download = async () => {
    setNotice('');
    const result = await failedRecipients.refetch();
    if (result.isError || !result.data) {
      setNotice(isAr ? 'تعذّر تصدير المستلمين. حاول مرة أخرى.' : 'Could not export recipients. Please try again.');
      return;
    }
    if (result.data.length === 0) {
      setNotice(isAr ? 'لا يوجد مستلمون فشل إرسالهم لتصديرهم.' : 'There are no failed recipients to export.');
      return;
    }

    const rows = [
      ['Recipient name', 'Email', 'Announcement type', 'Status'],
      ...result.data.map((recipient: FailedAnnouncementRecipient) => [
        recipient.name ?? '',
        recipient.email,
        recipient.kind === 'reminder' ? 'Reminder' : 'Recording announcement',
        'Failed',
      ]),
    ];
    const csv = `\uFEFF${rows.map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`;
    const file = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(file);
    const link = document.createElement('a');
    link.href = url;
    link.download = `announcement-${send.sendId}-failed-recipients.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
    setNotice(isAr ? 'تم تنزيل ملف المستلمين الفاشلين.' : 'Failed recipients downloaded.');
  };

  return <div className="flex flex-wrap items-center gap-2">
    <button
      type="button"
      onClick={() => void download()}
      disabled={failedRecipients.isFetching}
      className="inline-flex items-center gap-1 rounded-lg border border-border px-2 py-1 text-[9px] font-semibold text-foreground hover:bg-secondary disabled:opacity-50"
      data-testid={`button-export-failed-announcement-${send.sendId}`}
    >
      <Download size={11} />
      {failedRecipients.isFetching
        ? (isAr ? 'جارٍ التصدير…' : 'Exporting…')
        : (isAr ? 'تصدير الفاشلين' : 'Export failed')}
    </button>
    {notice && <span role="status" className="text-[9px] text-muted-foreground">{notice}</span>}
  </div>;
}

function AnnouncementStatusPanel({ session, language, expanded, onToggle }: {
  session: Session;
  language: Language;
  expanded: boolean;
  onToggle: () => void;
}) {
  const isAr = language === 'ar';
  const [showPreviousSends, setShowPreviousSends] = useState(false);
  const status = useGetAdminSessionAnnouncementStatus(session.id, {
    query: {
      queryKey: getGetAdminSessionAnnouncementStatusQueryKey(session.id),
      enabled: expanded,
    },
  });
  const statusLabel = (value: AnnouncementResult['deliveries'][number]['status']) =>
    value === 'sent'
      ? (isAr ? 'تم الإرسال' : 'Sent')
      : value === 'failed'
        ? (isAr ? 'فشل الإرسال' : 'Failed')
        : (isAr ? 'قيد الإرسال' : 'Pending');
  const statusStyle = {
    pending: 'bg-amber-50 text-amber-800',
    sent: 'bg-emerald-50 text-emerald-700',
    failed: 'bg-red-50 text-red-700',
  };
  const latestByKind = new Map<AnnouncementResult['kind'], AnnouncementResult>();
  for (const send of status.data ?? []) {
    if (!latestByKind.has(send.kind)) latestByKind.set(send.kind, send);
  }
  const latestSends = [...latestByKind.values()];
  const previousSends = (status.data ?? []).filter(
    (send) => latestByKind.get(send.kind)?.sendId !== send.sendId,
  );
  const renderSend = (send: AnnouncementResult, isLatest: boolean) =>
    <section key={send.sendId} className={`rounded-xl border p-3 ${isLatest ? 'border-primary/30 bg-card' : 'border-border bg-background/70'}`} data-testid={`announcement-send-${send.sendId}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[.1em]">{send.kind === 'reminder' ? (isAr ? 'تذكير' : 'Reminder') : (isAr ? 'إعلان التسجيل' : 'Recording announcement')}</p>
          <p className="mt-0.5 text-[10px] text-muted-foreground">{formatDate(String(send.sentAt), language)}</p>
        </div>
        <div className="flex flex-wrap items-center gap-1">
          {isLatest && <span className="rounded-full bg-primary/10 px-2 py-1 text-[9px] font-semibold text-primary">{isAr ? 'الأحدث' : 'Latest'}</span>}
          <span className="rounded-full bg-emerald-50 px-2 py-1 text-[9px] font-semibold text-emerald-700">{isAr ? `تم الإرسال: ${send.sent}` : `Sent: ${send.sent}`}</span>
          <span className="rounded-full bg-red-50 px-2 py-1 text-[9px] font-semibold text-red-700">{isAr ? `فشل: ${send.failed}` : `Failed: ${send.failed}`}</span>
          {send.pending > 0 && <span className="rounded-full bg-amber-50 px-2 py-1 text-[9px] font-semibold text-amber-800">{isAr ? `قيد الإرسال: ${send.pending}` : `Pending: ${send.pending}`}</span>}
          {send.failed > 0 && <FailedRecipientsExportButton sessionId={session.id} send={send} language={language} />}
        </div>
      </div>
      {send.deliveries.length > 0
        ? <ul className="mt-2 max-h-40 space-y-1 overflow-y-auto border-t border-border pt-2" data-testid={`announcement-recipient-list-${send.sendId}`}>
            {send.deliveries.map((delivery, index) => <li key={`${delivery.email}-${index}`} className="flex items-start justify-between gap-3 text-[10px]">
              <div className="min-w-0">
                <p className="truncate text-muted-foreground">{delivery.name || delivery.email}{delivery.name ? ` · ${delivery.email}` : ''}</p>
                {delivery.status === 'failed' && delivery.failureReason && <p className="mt-0.5 text-red-700">{delivery.failureReason}</p>}
              </div>
              <span className={`shrink-0 rounded-full px-2 py-0.5 font-semibold ${statusStyle[delivery.status]}`}>{statusLabel(delivery.status)}</span>
            </li>)}
          </ul>
        : <p className="mt-2 border-t border-border pt-2 text-[10px] text-muted-foreground">{isAr ? 'لم يكن هناك مستلمون.' : 'There were no recipients.'}</p>}
    </section>;
  return <div className="mt-3">
    <button
      type="button"
      aria-expanded={expanded}
      onClick={onToggle}
      className="inline-flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-1.5 text-[10px] font-semibold text-muted-foreground hover:bg-secondary"
      data-testid={`button-announcement-status-${session.id}`}
    >
      <Mail size={12} />
      {isAr ? 'نتائج الإعلانات' : 'Announcement results'}
      {expanded ? <ChevronRight size={12} className="rotate-90" /> : <ChevronRight size={12} />}
    </button>
    {expanded && <div className="mt-2 space-y-2" data-testid={`panel-announcement-status-${session.id}`}>
      {status.isLoading
        ? <p className="text-[10px] text-muted-foreground">{isAr ? 'جارٍ تحميل نتائج الإعلانات…' : 'Loading announcement results…'}</p>
        : status.isError
          ? <div className="flex items-center gap-2 text-[10px] text-destructive"><span>{isAr ? 'تعذّر تحميل نتائج الإعلانات.' : 'Announcement results could not be loaded.'}</span><button type="button" onClick={() => void status.refetch()} className="font-semibold underline">{isAr ? 'إعادة المحاولة' : 'Retry'}</button></div>
          : !status.data?.length
            ? <p className="text-[10px] text-muted-foreground">{isAr ? 'لم تُرسل إعلانات لهذه الجلسة بعد.' : 'No announcements have been sent for this session yet.'}</p>
            : <div className="space-y-3">
                <div className="space-y-2" data-testid={`latest-announcement-sends-${session.id}`}>
                  <p className="text-[10px] font-semibold text-muted-foreground">{isAr ? 'أحدث الإرسالات' : 'Latest sends'}</p>
                  {latestSends.map((send) => renderSend(send, true))}
                </div>
                {previousSends.length > 0 && <div>
                  <button
                    type="button"
                    aria-expanded={showPreviousSends}
                    onClick={() => setShowPreviousSends((current) => !current)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-1.5 text-[10px] font-semibold text-muted-foreground hover:bg-secondary"
                    data-testid={`button-previous-announcement-sends-${session.id}`}
                  >
                    {isAr ? `الإرسالات السابقة (${previousSends.length})` : `Previous sends (${previousSends.length})`}
                    <ChevronRight size={12} className={showPreviousSends ? 'rotate-90' : ''} />
                  </button>
                  {showPreviousSends && <div className="mt-2 space-y-2" data-testid={`previous-announcement-sends-${session.id}`}>
                    {previousSends.map((send) => renderSend(send, false))}
                  </div>}
                </div>}
              </div>}
    </div>}
  </div>;
}

function ReminderStatusPanel({ session, language }: { session: Session; language: Language }) {
  const isAr = language === 'ar';
  const queryClient = useQueryClient();
  const [retryNotice, setRetryNotice] = useState('');
  const [showRetryPrompt, setShowRetryPrompt] = useState(false);
  const [retryCc, setRetryCc] = useState('');
  const [retryCcError, setRetryCcError] = useState('');
  const status = useGetAdminSessionReminderStatus(session.id, {
    query: {
      queryKey: getGetAdminSessionReminderStatusQueryKey(session.id),
      refetchInterval: 60_000,
    },
  });
  const retryFailed = useRetryAdminSessionReminders();
  const sendRetry = () => {
    if (!isValidCcInput(retryCc)) {
      setRetryCcError(isAr ? 'تحقق من عناوين البريد في خانة النسخة إلى.' : 'Check the CC email addresses.');
      return;
    }
    retryFailed.mutate({ id: session.id, data: { cc: retryCc } }, {
      onSuccess: (result) => {
        setRetryNotice(isAr
          ? `اكتملت إعادة المحاولة. أُرسل ${result.sentCount} وبقي ${result.failedCount} فاشلًا.`
          : `Retry finished. ${result.sentCount} sent; ${result.failedCount} still failed.`);
        setShowRetryPrompt(false);
        setRetryCc('');
        queryClient.setQueryData(getGetAdminSessionReminderStatusQueryKey(session.id), result);
        void queryClient.invalidateQueries({ queryKey: getGetAdminSessionReminderStatusQueryKey(session.id) });
        void queryClient.invalidateQueries({ queryKey: getListAdminReminderFailuresQueryKey() });
      },
      onError: () => setRetryNotice(isAr
        ? 'تعذّرت إعادة المحاولة. يرجى المحاولة مرة أخرى.'
        : 'Could not retry failed reminders. Please try again.'),
    });
  };
  if (status.isLoading) return <p className="mt-3 text-[11px] text-muted-foreground">{isAr ? 'جارٍ تحميل حالة التذكير…' : 'Loading reminder status…'}</p>;
  if (status.isError || !status.data) return <p className="mt-3 text-[11px] text-destructive">{isAr ? 'تعذّر تحميل حالة التذكير.' : 'Reminder status could not be loaded.'}</p>;
  const data = status.data;
  const statusLabels = {
    pending: isAr ? 'بانتظار الإرسال' : 'Pending',
    sent: isAr ? 'تم الإرسال' : 'Sent',
    failed: isAr ? 'فشل الإرسال' : 'Failed',
  };
  const countStyles = {
    pending: 'bg-amber-50 text-amber-800',
    sent: 'bg-emerald-50 text-emerald-700',
    failed: 'bg-red-50 text-red-700',
  };
  const localizedFailureReason = (reason: string | null) => {
    if (!reason || !isAr) return reason;
    const translations: Record<string, string> = {
      'Delivery was interrupted by a server restart. You can retry it.': 'توقف الإرسال بسبب إعادة تشغيل الخادم. يمكنك إعادة المحاولة.',
      'Gmail email is not configured. Ask a project owner to check the setup.': 'إعداد Gmail غير مكتمل. اطلب من مالك المشروع مراجعة الإعدادات.',
      'Connect a Gmail mailbox before retrying.': 'اربط صندوق بريد Gmail قبل إعادة المحاولة.',
      'Gmail access may have expired. Reconnect the mailbox and retry.': 'قد يكون الوصول إلى Gmail قد انتهى. أعد ربط صندوق البريد ثم حاول مجددًا.',
      'Gmail could not send this reminder. Check the connected mailbox and retry.': 'تعذّر على Gmail إرسال التذكير. تحقق من صندوق البريد المرتبط ثم حاول مجددًا.',
      'Gmail could not send this reminder. Check the Gmail connection and retry.': 'تعذّر على Gmail إرسال التذكير. تحقق من اتصال Gmail ثم حاول مجددًا.',
    };
    return translations[reason] ?? reason;
  };
  const dueText = data.scheduledFor
    ? formatDate(String(data.scheduledFor), language)
    : (isAr ? 'غير محدد' : 'Not set');
  return <div className="mt-3 rounded-xl border border-border bg-background/70 p-3" data-testid={`status-reminders-${session.id}`}>
    <p className="text-[10px] font-semibold uppercase tracking-[.12em] text-muted-foreground">{isAr ? 'التذكير المجدول' : 'SCHEDULED REMINDER'}</p>
    <p className="mt-1 text-xs text-muted-foreground">{isAr ? `موعد الإرسال: ${dueText}` : `Scheduled for ${dueText}`}</p>
    <div className="mt-2 flex flex-wrap gap-1.5">
      {(['pending', 'sent', 'failed'] as const).map((key) => <span key={key} className={`rounded-full px-2 py-1 text-[10px] font-semibold ${countStyles[key]}`} data-testid={`reminder-count-${key}-${session.id}`}>{statusLabels[key]}: {data[`${key}Count`]}</span>)}
    </div>
    {data.deliveries.length > 0 && <ul className="mt-2 max-h-32 space-y-1 overflow-y-auto border-t border-border pt-2">
       {data.deliveries.map((delivery) => <li key={delivery.email} className="flex items-start justify-between gap-3 text-[10px]">
        <div className="min-w-0">
           <p className="truncate text-muted-foreground">{delivery.name ? `${delivery.name} · ` : ''}{delivery.email}</p>
           {delivery.status === 'failed' && delivery.failureReason && <p className={`mt-0.5 text-red-700 ${isAr ? 'font-arabic' : ''}`} data-testid={`reminder-failure-reason-${delivery.email}`}>{localizedFailureReason(delivery.failureReason)}</p>}
        </div>
        <span className={`shrink-0 rounded-full px-2 py-0.5 font-semibold ${countStyles[delivery.status]}`}>{statusLabels[delivery.status]}</span>
      </li>)}
    </ul>}
    {data.failedCount > 0 && <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2">
      <button
        type="button"
        onClick={() => { setRetryCc(''); setRetryCcError(''); setShowRetryPrompt(true); }}
        disabled={retryFailed.isPending}
        className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 px-2.5 py-1.5 text-[10px] font-semibold text-red-700 hover:bg-red-50 disabled:cursor-wait disabled:opacity-60"
        data-testid={`button-retry-reminders-${session.id}`}
      >
        {retryFailed.isPending && <LoaderCircle size={12} className="animate-spin" />}
        {isAr ? `إعادة إرسال الفاشل (${data.failedCount})` : `Retry failed (${data.failedCount})`}
      </button>
      {showRetryPrompt && <div className="mt-3 w-full rounded-xl border border-border bg-card p-3" data-testid={`panel-retry-reminders-cc-${session.id}`}>
        <p className="mb-3 text-xs font-semibold">{isAr ? 'إعادة إرسال التذكيرات الفاشلة' : 'Retry failed reminders'}</p>
        <CcPresetField value={retryCc} onChange={(value) => { setRetryCc(value); setRetryCcError(''); }} language={language} testId={`input-retry-reminders-cc-${session.id}`} />
        {retryCcError && <p role="alert" className="mt-2 text-[10px] text-destructive">{retryCcError}</p>}
        <div className="mt-3 flex justify-end gap-2">
          <button type="button" onClick={() => setShowRetryPrompt(false)} disabled={retryFailed.isPending} className="rounded-lg border border-border px-3 py-1.5 text-[10px] font-semibold">{isAr ? 'إلغاء' : 'Cancel'}</button>
          <button type="button" onClick={sendRetry} disabled={retryFailed.isPending} className="rounded-lg bg-primary px-3 py-1.5 text-[10px] font-semibold text-primary-foreground disabled:opacity-50" data-testid={`button-confirm-retry-reminders-${session.id}`}>{retryFailed.isPending ? (isAr ? 'جارٍ الإرسال…' : 'Sending…') : (isAr ? 'تأكيد الإرسال' : 'Confirm and send')}</button>
        </div>
      </div>}
      {retryNotice && <span role="status" className="text-[10px] text-muted-foreground" data-testid={`status-retry-reminders-${session.id}`}>{retryNotice}</span>}
    </div>}
  </div>;
}

function AnnouncementConfirm({ session, kind, language, pending, onCancel, onConfirm }: {
  session: Session;
  kind: 'reminder' | 'recording';
  language: Language;
  pending: boolean;
  onCancel: () => void;
  onConfirm: (cc: string, emailGroupIds: number[]) => void;
}) {
  const [cc, setCc] = useState('');
  const [ccError, setCcError] = useState('');
  const [emailGroupIds, setEmailGroupIds] = useState<number[]>([]);
  const isAr = language === 'ar';
  const emailGroups = useListAdminEmailGroups({
    query: {
      queryKey: getListAdminEmailGroupsQueryKey(),
      enabled: true,
    },
  });
  const countParams = {
    sessionId: session.id,
    ...(emailGroupIds.length ? { emailGroupIds } : {}),
  };
  const recipientCountQuery = useGetAdminSessionAnnouncementRecipientCount(countParams, {
    query: { queryKey: getGetAdminSessionAnnouncementRecipientCountQueryKey(countParams) },
  });
  const recipientCount = recipientCountQuery.data?.recipientCount ?? null;
  const countLoading = recipientCountQuery.isLoading || recipientCountQuery.isFetching;
  const countUnavailable = recipientCountQuery.isError;
  const hasSelectedGroup = emailGroupIds.length > 0;
  const confirm = () => {
    if (!isValidCcInput(cc)) {
      setCcError(isAr ? 'تحقق من عناوين البريد في خانة النسخة إلى.' : 'Check the CC email addresses.');
      return;
    }
    onConfirm(cc, emailGroupIds);
  };
  const recipientMessage = countLoading
    ? (isAr ? 'جارٍ التحقق من عدد المستلمين لهذه الجلسة…' : 'Checking the recipient count for this session…')
    : recipientCount === 0 && !countUnavailable
      ? (isAr
        ? 'لا يوجد مستلمون لهذه الجلسة، لذلك لن يُرسل أي بريد. تحقق من المجموعة والمشاركين المؤهلين.'
        : 'There are no recipients for this session, so no emails will be sent. Check the selected group and eligible participants.')
    : recipientCount !== null && !countUnavailable
      ? (isAr
        ? hasSelectedGroup
          ? `سيُرسل هذا البريد إلى ${recipientCount} مستلمًا فريدًا من المجموعات المحددة والمشاركين المؤهلين لهذه الجلسة، بعد إزالة التكرار.`
          : `سيُرسل هذا البريد إلى ${recipientCount} من المشاركين المؤهلين للوصول إلى هذه الجلسة.`
        : hasSelectedGroup
          ? `This email will go to ${recipientCount} unique recipients from the selected groups and session-eligible participants, with duplicates removed.`
          : `This email will be sent to ${recipientCount} eligible participant${recipientCount === 1 ? '' : 's'} with access to this session.`)
      : (isAr
        ? hasSelectedGroup
          ? `تعذّر تحميل العدد الدقيق. سيصل البريد إلى المجموعات المحددة والمشاركين الذين تمت الموافقة عليهم والتحقق من بريدهم ${sessionAudienceDescription(session, language)}.`
          : `تعذّر تحميل العدد الدقيق. سيصل البريد فقط إلى المشاركين الذين تمت الموافقة عليهم والتحقق من بريدهم ${sessionAudienceDescription(session, language)}.`
        : hasSelectedGroup
          ? `The exact count could not be loaded. The email will go to the selected groups and approved, verified participants ${sessionAudienceDescription(session, language)}.`
          : `The exact count could not be loaded. The email will only go to approved, verified participants ${sessionAudienceDescription(session, language)}.`);
  return createPortal(<div className="fixed inset-0 z-[60] flex items-center justify-center bg-foreground/40 p-4 backdrop-blur-[2px]">
    <section className="max-h-[calc(100dvh-2rem)] w-full max-w-md overflow-y-auto rounded-[1.5rem] border border-border bg-background p-6 shadow-2xl sm:p-8" role="alertdialog" aria-modal="true" aria-labelledby="announcement-title">
      <span className="flex h-11 w-11 items-center justify-center rounded-lg bg-[#fff1f2] text-primary">{kind === 'reminder' ? <Bell size={18} /> : <Send size={18} />}</span>
      <h2 id="announcement-title" className={`mt-5 text-xl font-semibold tracking-[-.04em] ${isAr ? 'font-arabic' : ''}`}>{kind === 'reminder' ? (isAr ? 'إرسال تذكير بالبريد؟' : 'Send a session reminder?') : (isAr ? 'إرسال إعلان التسجيل؟' : 'Announce the recording?')}</h2>
      <p role={countLoading || countUnavailable ? 'status' : undefined} className={`mt-3 text-sm leading-6 text-muted-foreground ${isAr ? 'font-arabic' : ''}`}>{recipientMessage}</p>
       <p className={`mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-950 ${isAr ? 'font-arabic' : ''}`} data-testid="text-session-email-public-access-warning">
         {isAr
           ? 'بعد نجاح إرسال بريد واحد على الأقل، يمكن لأي شخص لديه رابط الجلسة فتح هذه الجلسة فقط، حتى إذا تمت إعادة توجيه الرابط.'
           : 'After at least one email is sent, anyone with the session link can open this session only, including people who receive a forwarded link.'}
       </p>
      <div className="mt-4 rounded-xl bg-secondary/70 p-4"><p className="text-[10px] font-semibold uppercase tracking-[.14em] text-muted-foreground">{isAr ? 'الجلسة' : 'SESSION'}</p><p className="mt-1 text-sm font-semibold">{isAr ? session.titleAr : session.titleEn}</p><p className="mt-1 text-xs text-muted-foreground">{formatSessionSchedule(session, language)}</p></div>
      <div className="mt-4">
        {emailGroups.isError
          ? <p className="mb-2 text-xs text-destructive">{isAr ? 'تعذّر تحميل المجموعات؛ يمكنك الإرسال إلى المشاركين المؤهلين فقط.' : 'Email groups could not be loaded; you can still send to eligible participants.'}</p>
          : emailGroups.isLoading
            ? <p className="mb-2 text-xs text-muted-foreground">{isAr ? 'جارٍ تحميل المجموعات…' : 'Loading email groups…'}</p>
            : null}
        <EmailGroupMultiSelect
          groups={emailGroups.data ?? []}
          selectedIds={emailGroupIds}
          onChange={setEmailGroupIds}
          language={language}
          disabled={pending || emailGroups.isLoading || emailGroups.isError}
          testId="announcement-email-groups"
        />
      </div>
      <CcPresetField value={cc} onChange={(value) => { setCc(value); setCcError(''); }} language={language} testId="input-announcement-cc" className="mt-4" />
      {ccError && <p role="alert" className="mt-2 text-xs text-destructive">{ccError}</p>}
      <p className={`mt-4 text-xs leading-5 text-muted-foreground ${isAr ? 'font-arabic' : ''}`}>{isAr ? 'يرجى التأكد من المحتوى والمستلمين قبل الإرسال. لا يمكن التراجع عن الإرسال.' : 'Please review the session and recipients before sending. This action cannot be undone.'}</p>
      <div className="mt-6 flex justify-end gap-3"><button onClick={onCancel} disabled={pending} className="rounded-xl px-4 py-2.5 text-xs font-semibold text-muted-foreground hover:bg-secondary">{isAr ? 'إلغاء' : 'Cancel'}</button><button onClick={confirm} disabled={pending || countLoading || (recipientCount === 0 && !countUnavailable)} className="portal-button inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-xs font-semibold text-primary-foreground disabled:cursor-wait disabled:opacity-60" data-testid="button-confirm-announcement">{pending || countLoading ? <LoaderCircle size={14} className="animate-spin" /> : <Send size={14} />}{pending ? (isAr ? 'جارٍ الإرسال…' : 'Sending…') : countLoading ? (isAr ? 'جارٍ التحقق…' : 'Checking recipients…') : recipientCount === 0 && !countUnavailable ? (isAr ? 'لا يوجد مستلمون' : 'No recipients') : (isAr ? 'تأكيد الإرسال' : 'Confirm and send')}</button></div>
    </section>
  </div>, document.body);
}

function ParticipantAccessInviteConfirm({ person, resend, language, pending, onCancel, onConfirm }: {
  person: Participant; resend: boolean; language: Language; pending: boolean;
  onCancel: () => void; onConfirm: (cc: string) => void;
}) {
  const [cc, setCc] = useState('');
  const [error, setError] = useState('');
  const isAr = language === 'ar';
  const confirm = () => {
    if (!isValidCcInput(cc)) {
      setError(isAr ? 'تحقق من عناوين البريد في خانة النسخة إلى.' : 'Check the CC email addresses.');
      return;
    }
    onConfirm(cc);
  };
  return createPortal(<div className="fixed inset-0 z-[60] flex items-center justify-center bg-foreground/40 p-4 backdrop-blur-[2px]">
    <section className="w-full max-w-md rounded-[1.5rem] border border-border bg-background p-6 shadow-2xl sm:p-8" role="alertdialog" aria-modal="true" aria-labelledby="participant-invite-title">
      <h2 id="participant-invite-title" className={`text-xl font-semibold ${isAr ? 'font-arabic' : ''}`}>{resend ? (isAr ? 'إعادة إرسال رابط المشارك؟' : 'Resend participant access link?') : (isAr ? 'الموافقة وإرسال الرابط؟' : 'Approve and send access link?')}</h2>
      <p className="mt-3 text-sm text-muted-foreground">{person.name} · {person.email}</p>
      <CcPresetField value={cc} onChange={(value) => { setCc(value); setError(''); }} language={language} testId="input-participant-invite-cc" className="mt-4" />
      {error && <p role="alert" className="mt-2 text-xs text-destructive">{error}</p>}
      <div className="mt-6 flex justify-end gap-3">
        <button type="button" onClick={onCancel} disabled={pending} className="rounded-xl px-4 py-2.5 text-xs font-semibold text-muted-foreground hover:bg-secondary">{isAr ? 'إلغاء' : 'Cancel'}</button>
        <button type="button" onClick={confirm} disabled={pending} className="portal-button inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-xs font-semibold text-primary-foreground" data-testid="button-confirm-participant-invite">
          {pending ? <LoaderCircle size={14} className="animate-spin" /> : <Send size={14} />}{pending ? (isAr ? 'جارٍ الإرسال…' : 'Sending…') : (isAr ? 'تأكيد وإرسال' : 'Confirm and send')}
        </button>
      </div>
    </section>
  </div>, document.body);
}

function AuthPage({ mode }: { mode: 'sign-in' | 'sign-up' }) {
  const { language, toggleLanguage, dir } = useLanguage();
  const isArabic = language === 'ar';
  return <PageFrame language={language} onToggle={toggleLanguage} dir={dir}><div className="mx-auto flex min-h-[70dvh] max-w-6xl items-center justify-center px-5 py-12">
    <div className="hidden max-w-md flex-1 pr-12 md:block"><p className="text-[10px] font-semibold uppercase tracking-[.2em] text-primary">JUSOOR · TEAM</p><h1 className={`mt-4 text-5xl font-extrabold leading-tight tracking-[-.07em] ${isArabic ? 'font-arabic' : ''}`}>{isArabic ? mode === 'sign-in' ? 'سعداء بعودتك.' : 'حسابات الفريق بالدعوة فقط.' : mode === 'sign-in' ? 'Good to have you back.' : 'Team accounts are invitation-only.'}</h1><p className={`mt-5 text-sm leading-7 text-muted-foreground ${isArabic ? 'font-arabic' : ''}`}>{isArabic ? mode === 'sign-in' ? 'مساحة هادئة لفريق البرنامج لإعداد الجلسات ومساندة المشاركين.' : 'أنشئ حساب الفريق باستخدام دعوة أرسلها مسؤول البرنامج.' : mode === 'sign-in' ? 'A thoughtful home for the people who make every session possible.' : 'Create your team account using an invitation from a program administrator.'}</p></div>
    <div
      className="rounded-3xl border border-border bg-card p-2 shadow-xl"
      onContextMenuCapture={(event) => {
        if (
          event.target instanceof HTMLImageElement &&
          new URL(event.target.currentSrc || event.target.src).pathname.endsWith('/jusoor-mark.png')
        ) {
          event.preventDefault();
        }
      }}
    >
      {mode === 'sign-in' ? <SignIn routing="path" path={`${basePath}/sign-in`} signUpUrl={`${basePath}/sign-up`} /> : <SignUp routing="path" path={`${basePath}/sign-up`} signInUrl={`${basePath}/sign-in`} />}
    </div>
  </div></PageFrame>;
}

function ClerkCacheInvalidator() {
  const { addListener } = useClerk();
  const client = useQueryClient();
  const previousUserId = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    const unsubscribe = addListener(({ user }) => {
      const userId = user?.id ?? null;
      if (previousUserId.current !== undefined && previousUserId.current !== userId) client.clear();
      previousUserId.current = userId;
    });
    return unsubscribe;
  }, [addListener, client]);
  return null;
}

function ClerkRouter() {
  const [, setLocation] = useLocation();
  const [language, setLanguage] = useState<Language>(() => localStorage.getItem('portal-language') === 'ar' ? 'ar' : 'en');
  useEffect(() => {
    const onLanguageChange = () => setLanguage(localStorage.getItem('portal-language') === 'ar' ? 'ar' : 'en');
    window.addEventListener('portal-language-change', onLanguageChange);
    return () => window.removeEventListener('portal-language-change', onLanguageChange);
  }, []);
  const stripBase = (path: string) => basePath && path.startsWith(basePath)
    ? path.slice(basePath.length) || '/'
    : path;
  const localization = language === 'ar'
    ? {
      ...arSA,
      signIn: {
        ...arSA.signIn,
        start: { ...(arSA.signIn?.start ?? {}), title: 'دخول فريق جسور', subtitle: 'سجّل الدخول لمتابعة جلسات البرنامج.' },
      },
      signUp: {
        ...arSA.signUp,
        start: { ...(arSA.signUp?.start ?? {}), title: 'اقبل دعوتك', subtitle: 'يتطلب إنشاء حساب للفريق دعوة من أحد مسؤولي البرنامج.' },
      },
    }
    : {
      ...enUS,
      signIn: {
        ...enUS.signIn,
        start: { ...(enUS.signIn?.start ?? {}), title: 'Sign in to Jusoor', subtitle: 'Sign in to manage program sessions.' },
      },
      signUp: {
        ...enUS.signUp,
        start: { ...(enUS.signUp?.start ?? {}), title: 'Accept your invitation', subtitle: 'An invitation from a program administrator is required to create a team account.' },
      },
    };
  return <ClerkProvider
    publishableKey={clerkPubKey}
    proxyUrl={clerkProxyUrl}
    appearance={clerkAppearance}
    signInUrl={`${basePath}/sign-in`}
    signUpUrl={`${basePath}/sign-up`}
    localization={localization}
    routerPush={(to) => setLocation(stripBase(to))}
    routerReplace={(to) => setLocation(stripBase(to), { replace: true })}
  >
    <ClerkCacheInvalidator />
    <Router />
  </ClerkProvider>;
}

function Router() {
  const [location] = useLocation();
  return <ErrorBoundary resetKey={location}><ParticipantVerificationHandler /><Switch>
    <Route path="/" component={HomePage} />
    <Route path="/sessions/:id" component={SessionPage} />
    <Route path="/admin" component={AdminGate} />
    <Route path="/sign-in/*?" component={() => <AuthPage mode="sign-in" />} />
    <Route path="/sign-up/*?" component={() => <AuthPage mode="sign-up" />} />
    <Route component={NotFoundPage} />
  </Switch></ErrorBoundary>;
}

function ParticipantVerificationHandler() {
  const verify = useVerifyParticipantAccess();
  const [status, setStatus] = useState<'verifying' | 'success' | 'error' | null>(null);
  useEffect(() => {
    const url = new URL(window.location.href);
    const token = url.searchParams.get('verify');
    if (!token) return;
    url.searchParams.delete('verify');
    window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
    setStatus('verifying');
    verify.mutate({ data: { token } }, {
      onSuccess: (result) => {
        localStorage.setItem(
          'session-portal-participant',
          JSON.stringify({ ...result.participant, accessToken: result.accessToken }),
        );
        window.dispatchEvent(new Event('session-portal-participant-change'));
        setStatus('success');
      },
      onError: () => setStatus('error'),
    });
  }, []);

  if (!status) return null;
  const language: Language = localStorage.getItem('portal-language') === 'ar' ? 'ar' : 'en';
  const message = status === 'verifying'
    ? (language === 'ar' ? 'جارٍ تأكيد بريدك الإلكتروني…' : 'Verifying your email…')
    : status === 'success'
      ? copy[language].verifySuccess
      : copy[language].verifyFailure;
  return <div className="fixed left-1/2 top-4 z-[100] w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 rounded-xl border border-border bg-card px-4 py-3 text-center text-sm shadow-lg" role="status">{message}</div>;
}

function PortalApp() {
  return <QueryClientProvider client={queryClient}><TooltipProvider>
    <WouterRouter base={basePath}><ClerkRouter /></WouterRouter>
    <Toaster />
  </TooltipProvider></QueryClientProvider>;
}

export default PortalApp;
