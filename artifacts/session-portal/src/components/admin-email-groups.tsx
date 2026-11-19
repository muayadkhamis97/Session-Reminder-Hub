import { useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle, Check, ChevronRight, History, Mail, Plus, RotateCcw, Search, Send, Trash2, Users, X,
} from 'lucide-react';
import {
  getGetAdminEmailGroupSendQueryKey,
  getGetAdminEmailGroupQueryKey,
  getGetAdminGmailStatusQueryKey,
  getListAdminEmailGroupSendsQueryKey,
  getListAdminEmailGroupsQueryKey,
  getListParticipantsQueryKey,
  useAddAdminEmailGroupMember,
  useBulkAddAdminEmailGroupMembers,
  useCreateAdminEmailGroup,
  useDeleteAdminEmailGroup,
  useGetAdminEmailGroup,
  useGetAdminEmailGroupSend,
  useGetAdminGmailStatus,
  useListAdminEmailGroupSends,
  useListAdminEmailGroups,
  useListParticipants,
  useRemoveAdminEmailGroupMember,
  useRetryAdminEmailGroupSend,
  useSendAdminEmailGroup,
  useUpdateAdminEmailGroup,
  type EmailGroupMember,
} from '@workspace/api-client-react';
import { BulkAddAdminEmailGroupMembersBody } from '@workspace/api-zod';
import { CcPresetField } from '@/components/cc-preset-field';
import { isValidCcInput } from '@/components/cc-address-field';

type Language = 'en' | 'ar';
type Copy = {
  title: string; intro: string; groups: string; create: string; groupName: string;
  createGroup: string; cancel: string; noGroups: string; noGroupsBody: string;
  selectGroup: string; members: string; memberCount: string; participant: string;
  manual: string; addParticipant: string; chooseParticipant: string; addEmail: string;
  email: string; add: string; search: string; noParticipants: string; noMembers: string;
  subject: string; message: string; compose: string; send: string; sending: string;
  mailboxReady: string; mailboxMissing: string; mailboxUnconfigured: string;
  sendConfirmTitle: string; sendConfirmBody: string; confirmSend: string;
  cancelSend: string; total: string; sent: string; failed: string; result: string;
  duplicate: string; duplicateBody: string; invalidEmail: string; required: string;
  rename: string; delete: string; remove: string; save: string; retry: string;
  loadError: string; created: string; saved: string; deleted: string; memberAdded: string;
  memberRemoved: string; sendError: string; memberError: string; groupError: string;
  createdAt: string; recipients: string; emptySend: string;
  history: string; historyIntro: string; noHistory: string; historyLoadError: string;
  historyDetails: string; historyClose: string; statusSent: string; statusFailed: string;
  statusPending: string; historyGroup: string; historyDate: string;
  retryFailedGroup: string; retryingGroup: string; retryUnavailable: string;
  retryGroupResult: (sent: number, failed: number) => string; retryGroupError: string;
  bulkTitle: string; bulkHelp: string; bulkInputLabel: string; bulkPlaceholder: string;
  bulkUpload: string; bulkReview: string; bulkAdd: string; bulkClear: string;
  bulkNew: string; bulkRegistered: string; bulkExisting: string; bulkRepeated: string;
  bulkInvalid: string; bulkTooMany: string; bulkResult: (added: number, skipped: number) => string;
  bulkSaveError: string;
};

const text: Record<Language, Copy> = {
  en: {
    title: 'Email groups', intro: 'Keep trusted recipient lists ready for the next program update.',
    groups: 'Your groups', create: 'New group', groupName: 'Group name', createGroup: 'Create group',
    cancel: 'Cancel', noGroups: 'No email groups yet', noGroupsBody: 'Create a group to bring the right participants together.',
    selectGroup: 'Choose a group to manage its recipients and send an update.',
    members: 'Recipients', memberCount: 'recipients', participant: 'Registered participant', manual: 'Manual address',
    addParticipant: 'Add a participant', chooseParticipant: 'Choose a registered participant',
    addEmail: 'Add an email address', email: 'Email address', add: 'Add recipient',
    search: 'Search participants', noParticipants: 'No participants match this search.',
    noMembers: 'This group has no recipients yet.', subject: 'Subject', message: 'Plain-text message',
    compose: 'Compose an email', send: 'Review and send', sending: 'Sending separately to each recipient…',
    mailboxReady: 'Gmail is connected', mailboxMissing: 'Connect Gmail before sending.',
    mailboxUnconfigured: 'Gmail is not configured for this workspace.',
    sendConfirmTitle: 'Send this message?', sendConfirmBody: 'This message will be sent individually to each recipient in this group.',
    confirmSend: 'Send email', cancelSend: 'Review message', total: 'Total', sent: 'Sent', failed: 'Failed',
    result: 'Send report', duplicate: 'Address already in this group',
    duplicateBody: 'This recipient is already listed. No change was made.',
    invalidEmail: 'Enter a valid email address.', required: 'Complete the group name, subject, and message.',
    rename: 'Rename', delete: 'Delete group', remove: 'Remove', save: 'Save changes', retry: 'Try again',
    loadError: 'We could not load email groups.', created: 'Group created.', saved: 'Group name updated.',
    deleted: 'Group deleted.', memberAdded: 'Recipient added.', memberRemoved: 'Recipient removed.',
    sendError: 'The message could not be sent. Please try again.', memberError: 'Recipient change failed. Please try again.',
    groupError: 'The group could not be saved. Please try again.', createdAt: 'Created',
    recipients: 'Group members receive separate emails and cannot see one another’s addresses. Addresses entered in CC are visible to every recipient.', emptySend: 'Add at least one recipient before composing.',
    history: 'Past sends', historyIntro: 'Review group messages and individual delivery outcomes.',
    noHistory: 'No group emails have been sent yet.', historyLoadError: 'We could not load send history.',
    historyDetails: 'Recipient outcomes', historyClose: 'Hide recipients', statusSent: 'Sent',
    statusFailed: 'Failed', statusPending: 'Pending', historyGroup: 'Group', historyDate: 'Sent',
    retryFailedGroup: 'Retry failed recipients', retryingGroup: 'Retrying failed recipients…',
    retryUnavailable: 'This older send has no saved message content, so it cannot be retried.',
    retryGroupResult: (sent, failed) => `Retry complete: ${sent} sent, ${failed} still failed.`,
    retryGroupError: 'Could not retry failed recipients. Please try again.',
    bulkTitle: 'Add many recipients', bulkHelp: 'Paste email addresses or upload a CSV. Review every row before saving.',
    bulkInputLabel: 'Paste emails or CSV rows', bulkPlaceholder: 'name@example.com, another@example.com',
    bulkUpload: 'Choose CSV file', bulkReview: 'Preview recipients', bulkAdd: 'Add selected recipients',
    bulkClear: 'Clear list', bulkNew: 'Will be added as a manual contact',
    bulkRegistered: 'Registered participant will be matched', bulkExisting: 'Already in this group',
    bulkRepeated: 'Repeated in this import', bulkInvalid: 'Invalid email address',
    bulkTooMany: 'A maximum of 500 unique addresses can be added at once.',
    bulkResult: (added, skipped) => `${added} recipient${added === 1 ? '' : 's'} added; ${skipped} already in the group.`,
    bulkSaveError: 'Could not add these recipients. Review the preview and try again.',
  },
  ar: {
    title: 'مجموعات البريد الإلكتروني', intro: 'احتفظ بقوائم موثوقة من المستلمين لتحديثات البرنامج القادمة.',
    groups: 'مجموعاتك', create: 'مجموعة جديدة', groupName: 'اسم المجموعة', createGroup: 'إنشاء المجموعة',
    cancel: 'إلغاء', noGroups: 'لا توجد مجموعات بريد بعد', noGroupsBody: 'أنشئ مجموعة لجمع المشاركين المناسبين.',
    selectGroup: 'اختر مجموعة لإدارة مستلميها وإرسال تحديث.',
    members: 'المستلمون', memberCount: 'مستلمون', participant: 'مشارك مسجّل', manual: 'عنوان يدوي',
    addParticipant: 'إضافة مشارك', chooseParticipant: 'اختر مشاركًا مسجّلًا',
    addEmail: 'إضافة عنوان بريد', email: 'عنوان البريد الإلكتروني', add: 'إضافة مستلم',
    search: 'البحث عن مشاركين', noParticipants: 'لا يوجد مشاركون يطابقون البحث.',
    noMembers: 'لا يوجد مستلمون في هذه المجموعة بعد.', subject: 'الموضوع', message: 'نص الرسالة',
    compose: 'كتابة رسالة', send: 'مراجعة وإرسال', sending: 'جارٍ الإرسال لكل مستلم على حدة…',
    mailboxReady: 'Gmail متصل', mailboxMissing: 'اربط Gmail قبل الإرسال.',
    mailboxUnconfigured: 'لم يتم إعداد Gmail في مساحة العمل هذه.',
    sendConfirmTitle: 'إرسال هذه الرسالة؟', sendConfirmBody: 'ستُرسل الرسالة بشكل منفصل إلى كل مستلم في هذه المجموعة.',
    confirmSend: 'إرسال البريد', cancelSend: 'مراجعة الرسالة', total: 'الإجمالي', sent: 'تم الإرسال', failed: 'تعذّر الإرسال',
    result: 'تقرير الإرسال', duplicate: 'العنوان موجود في هذه المجموعة',
    duplicateBody: 'هذا المستلم مدرج بالفعل. لم يتم إجراء أي تغيير.',
    invalidEmail: 'أدخل عنوان بريد إلكتروني صحيحًا.', required: 'أكمل اسم المجموعة والموضوع والرسالة.',
    rename: 'إعادة تسمية', delete: 'حذف المجموعة', remove: 'إزالة', save: 'حفظ التغييرات', retry: 'إعادة المحاولة',
    loadError: 'تعذّر تحميل مجموعات البريد الإلكتروني.', created: 'تم إنشاء المجموعة.', saved: 'تم تحديث اسم المجموعة.',
    deleted: 'تم حذف المجموعة.', memberAdded: 'تمت إضافة المستلم.', memberRemoved: 'تمت إزالة المستلم.',
    sendError: 'تعذّر إرسال الرسالة. يرجى المحاولة مرة أخرى.', memberError: 'تعذّر تحديث المستلم. يرجى المحاولة مرة أخرى.',
    groupError: 'تعذّر حفظ المجموعة. يرجى المحاولة مرة أخرى.', createdAt: 'تاريخ الإنشاء',
    recipients: 'يتلقى أعضاء المجموعة رسائل منفصلة، ولا تظهر لهم عناوين بعضهم. أما العناوين المُضافة في خانة النسخة إلى (CC)، فتكون مرئية لجميع المستلمين.', emptySend: 'أضف مستلمًا واحدًا على الأقل قبل كتابة الرسالة.',
    history: 'سجل الإرسال', historyIntro: 'راجع رسائل المجموعات ونتائج التسليم لكل مستلم.',
    noHistory: 'لم يتم إرسال رسائل للمجموعات بعد.', historyLoadError: 'تعذّر تحميل سجل الإرسال.',
    historyDetails: 'نتائج المستلمين', historyClose: 'إخفاء المستلمين', statusSent: 'تم الإرسال',
    statusFailed: 'فشل الإرسال', statusPending: 'قيد الانتظار', historyGroup: 'المجموعة', historyDate: 'تاريخ الإرسال',
    retryFailedGroup: 'إعادة إرسال العناوين المتعثرة', retryingGroup: 'جارٍ إعادة إرسال العناوين المتعثرة…',
    retryUnavailable: 'لا يحتوي هذا الإرسال القديم على محتوى محفوظ، لذلك لا يمكن إعادة إرساله.',
    retryGroupResult: (sent, failed) => `اكتملت المحاولة: أُرسل إلى ${sent} وتعذّر إلى ${failed}.`,
    retryGroupError: 'تعذّرت إعادة إرسال العناوين المتعثرة. يرجى المحاولة مرة أخرى.',
    bulkTitle: 'إضافة عدة مستلمين', bulkHelp: 'الصق عناوين البريد أو ارفع ملف CSV. راجع كل صف قبل الحفظ.',
    bulkInputLabel: 'الصق العناوين أو صفوف CSV', bulkPlaceholder: 'name@example.com, another@example.com',
    bulkUpload: 'اختيار ملف CSV', bulkReview: 'معاينة المستلمين', bulkAdd: 'إضافة المستلمين المحددين',
    bulkClear: 'مسح القائمة', bulkNew: 'سيُضاف كجهة اتصال يدوية',
    bulkRegistered: 'سيتم ربطه بمشارك مسجّل', bulkExisting: 'موجود بالفعل في هذه المجموعة',
    bulkRepeated: 'مكرر في هذه القائمة', bulkInvalid: 'عنوان بريد غير صالح',
    bulkTooMany: 'يمكن إضافة 500 عنوان فريد كحد أقصى في المرة الواحدة.',
    bulkResult: (added, skipped) => `تمت إضافة ${added} مستلم. ${skipped} موجودون بالفعل في المجموعة.`,
    bulkSaveError: 'تعذّرت إضافة المستلمين. راجع المعاينة وحاول مرة أخرى.',
  },
};

const normalizeEmail = (email: string) => email.trim().toLocaleLowerCase();
type BulkStatus = 'invalid' | 'repeated' | 'existing' | 'registered' | 'new';
type BulkPreviewRow = { row: number; email: string; status: BulkStatus };
const bulkEmailSchema = BulkAddAdminEmailGroupMembersBody.shape.emails.element;

function readCsvRows(input: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const source = input.replace(/^\uFEFF/, '');
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    if (char === '"') {
      if (quoted && source[index + 1] === '"') {
        cell += '"';
        index += 1;
      } else {
        quoted = !quoted;
      }
    } else if (char === ',' && !quoted) {
      row.push(cell.trim());
      cell = '';
    } else if ((char === '\n' || char === '\r') && !quoted) {
      if (char === '\r' && source[index + 1] === '\n') index += 1;
      row.push(cell.trim());
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += char;
    }
  }
  if (cell.length || row.length) {
    row.push(cell.trim());
    rows.push(row);
  }
  return rows;
}

function getBulkCandidates(input: string): Array<{ row: number; email: string }> {
  const rows = readCsvRows(input);
  const firstDataRow = rows.findIndex((row) => row.some((cell) => cell.trim()));
  if (firstDataRow < 0) return [];
  const header = rows[firstDataRow].map((cell) => cell.trim().toLocaleLowerCase());
  const emailColumns = header
    .map((cell, index) => (/e-?mail|email address|بريد/.test(cell) ? index : -1))
    .filter((index) => index >= 0);
  const hasHeader = emailColumns.length > 0;
  const candidates: Array<{ row: number; email: string }> = [];
  const emailPattern = /[^\s,;<>"]+@[^\s,;<>]+\.[^\s,;<>]+/g;

  rows.forEach((cells, rowIndex) => {
    if (rowIndex < firstDataRow || (hasHeader && rowIndex === firstDataRow)) return;
    if (!cells.some((cell) => cell.trim())) return;
    const values = hasHeader
      ? emailColumns.map((column) => cells[column] ?? '')
      : cells.flatMap((cell) => {
        const matches = cell.match(emailPattern);
        return matches?.length ? matches : [cell.trim()];
      });
    values.forEach((email) => {
      if (email.trim()) candidates.push({ row: rowIndex + 1, email: email.trim() });
      else if (hasHeader) candidates.push({ row: rowIndex + 1, email: '' });
    });
  });
  return candidates;
}

export function AdminEmailGroups({ language }: { language: Language }) {
  const t = text[language];
  const isAr = language === 'ar';
  const client = useQueryClient();
  const groupsQuery = useListAdminEmailGroups({ query: { queryKey: getListAdminEmailGroupsQueryKey() } });
  const participantsQuery = useListParticipants({ query: { queryKey: getListParticipantsQueryKey() } });
  const gmail = useGetAdminGmailStatus({ query: { queryKey: getGetAdminGmailStatusQueryKey() } });
  const groups = groupsQuery.data ?? [];
  const participants = participantsQuery.data ?? [];
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [creating, setCreating] = useState(false);
  const [renameOpen, setRenameOpen] = useState(false);
  const [renameValue, setRenameValue] = useState('');
  const [newName, setNewName] = useState('');
  const [participantId, setParticipantId] = useState('');
  const [participantSearch, setParticipantSearch] = useState('');
  const [manualEmail, setManualEmail] = useState('');
  const [bulkInput, setBulkInput] = useState('');
  const [bulkPreview, setBulkPreview] = useState<BulkPreviewRow[] | null>(null);
  const [localNotice, setLocalNotice] = useState('');
  const [duplicateNotice, setDuplicateNotice] = useState(false);
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [cc, setCc] = useState('');
  const [ccError, setCcError] = useState('');
  const [confirmSend, setConfirmSend] = useState(false);
  const [sendResult, setSendResult] = useState<{ total: number; sent: number; failed: number } | null>(null);
  const [selectedSendId, setSelectedSendId] = useState<number | null>(null);
  const [retryNotice, setRetryNotice] = useState<{ sendId: number; message: string } | null>(null);

  const createGroup = useCreateAdminEmailGroup();
  const updateGroup = useUpdateAdminEmailGroup();
  const deleteGroup = useDeleteAdminEmailGroup();
  const addMember = useAddAdminEmailGroupMember();
  const bulkAddMembers = useBulkAddAdminEmailGroupMembers();
  const removeMember = useRemoveAdminEmailGroupMember();
  const sendGroup = useSendAdminEmailGroup();
  const retryGroupSend = useRetryAdminEmailGroupSend();
  const sendHistory = useListAdminEmailGroupSends({
    query: { queryKey: getListAdminEmailGroupSendsQueryKey() },
  });
  const sendHistoryDetail = useGetAdminEmailGroupSend(selectedSendId ?? 0, {
    query: {
      enabled: selectedSendId !== null,
      queryKey: getGetAdminEmailGroupSendQueryKey(selectedSendId ?? 0),
    },
  });
  const detail = useGetAdminEmailGroup(selectedId ?? 0, {
    query: { enabled: selectedId !== null, queryKey: getGetAdminEmailGroupQueryKey(selectedId ?? 0) },
  });
  const selectedGroup = detail.data?.group;
  const members = detail.data?.members ?? [];
  const memberEmails = useMemo(() => new Set(members.map((member) => normalizeEmail(member.email))), [members]);
  const availableParticipants = useMemo(
    () => participants.filter((person) => !memberEmails.has(normalizeEmail(person.email))
      && `${person.name} ${person.email}`.toLocaleLowerCase().includes(participantSearch.toLocaleLowerCase())),
    [participants, memberEmails, participantSearch],
  );
  const registeredEmails = useMemo(
    () => new Set(participants.map((person) => normalizeEmail(person.email))),
    [participants],
  );
  const bulkEligible = bulkPreview?.filter((row) => row.status === 'new' || row.status === 'registered') ?? [];
  const bulkTooMany = bulkEligible.length > 500;

  useEffect(() => {
    if (selectedId === null && groups.length > 0) setSelectedId(groups[0].id);
    if (selectedId !== null && groups.length > 0 && !groups.some((group) => group.id === selectedId)) {
      setSelectedId(groups[0].id);
    }
    if (groups.length === 0 && selectedId !== null) setSelectedId(null);
  }, [groups, selectedId]);

  const invalidateGroupData = (id?: number) => {
    void client.invalidateQueries({ queryKey: getListAdminEmailGroupsQueryKey() });
    if (id !== undefined) void client.invalidateQueries({ queryKey: getGetAdminEmailGroupQueryKey(id) });
  };
  const addToGroup = (data: { participantId?: number; email?: string }) => {
    if (selectedId === null) return;
    if (data.email && memberEmails.has(normalizeEmail(data.email))) {
      setDuplicateNotice(true);
      setLocalNotice('');
      return;
    }
    setDuplicateNotice(false);
    addMember.mutate({ id: selectedId, data }, {
      onSuccess: () => {
        invalidateGroupData(selectedId);
        setLocalNotice(t.memberAdded);
        setManualEmail('');
        setParticipantId('');
      },
      onError: () => setLocalNotice(t.memberError),
    });
  };
  const addManual = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const email = manualEmail.trim();
    if (!/^\S+@\S+\.\S+$/.test(email)) {
      setLocalNotice(t.invalidEmail);
      return;
    }
    addToGroup({ email });
  };
  const previewBulk = () => {
    const seen = new Set<string>();
    setBulkPreview(getBulkCandidates(bulkInput).map(({ row, email }) => {
      const normalized = normalizeEmail(email);
      let status: BulkStatus = 'new';
      if (!bulkEmailSchema.safeParse(email).success) {
        status = 'invalid';
      } else if (seen.has(normalized)) {
        status = 'repeated';
      } else if (memberEmails.has(normalized)) {
        status = 'existing';
      } else if (registeredEmails.has(normalized)) {
        status = 'registered';
      }
      seen.add(normalized);
      return { row, email, status };
    }));
  };
  const uploadBulkCsv = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setBulkInput(await file.text());
    setBulkPreview(null);
    event.target.value = '';
  };
  const saveBulk = () => {
    if (selectedId === null || !bulkEligible.length || bulkTooMany) return;
    bulkAddMembers.mutate({
      id: selectedId,
      data: { emails: bulkEligible.map((row) => row.email) },
    }, {
      onSuccess: (result) => {
        invalidateGroupData(selectedId);
        setLocalNotice(t.bulkResult(result.addedMembers.length, result.alreadyPresent.length));
        setBulkInput('');
        setBulkPreview(null);
      },
      onError: () => setLocalNotice(t.bulkSaveError),
    });
  };
  const create = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const name = newName.trim();
    if (!name) return;
    createGroup.mutate({ data: { name } }, {
      onSuccess: (group) => {
        invalidateGroupData();
        setSelectedId(group.id);
        setNewName('');
        setCreating(false);
        setLocalNotice(t.created);
      },
      onError: () => setLocalNotice(t.groupError),
    });
  };
  const rename = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (selectedId === null || !renameValue.trim()) return;
    updateGroup.mutate({ id: selectedId, data: { name: renameValue.trim() } }, {
      onSuccess: () => {
        invalidateGroupData(selectedId);
        setRenameOpen(false);
        setLocalNotice(t.saved);
      },
      onError: () => setLocalNotice(t.groupError),
    });
  };
  const removeGroup = () => {
    if (!selectedGroup || selectedId === null) return;
    const confirmed = window.confirm(isAr
      ? `هل تريد حذف مجموعة «${selectedGroup.name}»؟ لا يمكن التراجع عن هذا الإجراء.`
      : `Delete “${selectedGroup.name}”? This cannot be undone.`);
    if (!confirmed) return;
    const oldId = selectedId;
    deleteGroup.mutate({ id: oldId }, {
      onSuccess: () => {
        invalidateGroupData(oldId);
        setSelectedId(null);
        setLocalNotice(t.deleted);
      },
      onError: () => setLocalNotice(t.groupError),
    });
  };
  const remove = (member: EmailGroupMember) => {
    if (selectedId === null) return;
    removeMember.mutate({ id: selectedId, memberId: member.id }, {
      onSuccess: () => {
        invalidateGroupData(selectedId);
        setLocalNotice(t.memberRemoved);
      },
      onError: () => setLocalNotice(t.memberError),
    });
  };
  const send = () => {
    if (selectedId === null || !subject.trim() || !body.trim()) return;
    if (!isValidCcInput(cc)) {
      setCcError(isAr ? 'تحقق من عناوين البريد في خانة النسخة إلى.' : 'Check the CC email addresses.');
      return;
    }
    sendGroup.mutate({ id: selectedId, data: { subject: subject.trim(), body: body.trim(), cc } }, {
      onSuccess: (result) => {
        invalidateGroupData(selectedId);
        void client.invalidateQueries({ queryKey: getListAdminEmailGroupSendsQueryKey() });
        setSendResult(result);
        setSelectedSendId(result.sendId);
        setConfirmSend(false);
        setSubject('');
        setBody('');
        setCc('');
        setCcError('');
      },
      onError: () => {
        setConfirmSend(false);
        setLocalNotice(t.sendError);
      },
    });
  };
  const retryFailedGroupRecipients = (sendId: number) => {
    setRetryNotice(null);
    retryGroupSend.mutate({ id: sendId }, {
      onSuccess: (result) => {
        void client.invalidateQueries({ queryKey: getListAdminEmailGroupSendsQueryKey() });
        void client.invalidateQueries({ queryKey: getGetAdminEmailGroupSendQueryKey(sendId) });
        setRetryNotice({
          sendId,
          message: t.retryGroupResult(result.sent, result.failed),
        });
      },
      onError: () => setRetryNotice({ sendId, message: t.retryGroupError }),
    });
  };

  const fieldClass = 'h-11 w-full rounded-xl border border-input bg-background px-3.5 text-sm placeholder:text-muted-foreground/70';
  const buttonClass = 'inline-flex items-center justify-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-xs font-semibold text-primary-foreground transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50';
  const secondaryButton = 'inline-flex items-center justify-center gap-2 rounded-xl border border-border px-3.5 py-2.5 text-xs font-semibold text-foreground transition hover:bg-secondary disabled:opacity-50';

  if (groupsQuery.isLoading) return <div className="page-in grid gap-4 pt-7 lg:grid-cols-[300px_1fr]">
    <div className="h-80 animate-pulse rounded-2xl bg-secondary" />
    <div className="h-[520px] animate-pulse rounded-2xl bg-secondary" />
  </div>;
  if (groupsQuery.isError) return <div className="page-in rounded-2xl border border-destructive/25 bg-card p-6" role="alert">
    <p className="font-semibold">{t.loadError}</p>
    <button className="mt-3 text-xs font-semibold text-primary underline underline-offset-4" onClick={() => void groupsQuery.refetch()} data-testid="button-retry-email-groups">{t.retry}</button>
  </div>;

  return <section className="page-in pt-7" dir={isAr ? 'rtl' : 'ltr'} data-testid="panel-admin-email-groups">
    <div className="mb-5 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
      <div>
        <p className="text-[10px] font-semibold uppercase tracking-[.19em] text-accent">{isAr ? 'التواصل مع المشاركين' : 'PARTICIPANT COMMUNICATION'}</p>
        <h2 className={`mt-2 text-2xl font-semibold tracking-[-.05em] ${isAr ? 'font-arabic' : ''}`}>{t.title}</h2>
        <p className={`mt-2 max-w-xl text-sm leading-6 text-muted-foreground ${isAr ? 'font-arabic' : ''}`}>{t.intro}</p>
      </div>
      <button className={buttonClass} onClick={() => { setCreating(true); setNewName(''); }} data-testid="button-create-email-group">
        <Plus size={15} />{t.create}
      </button>
    </div>

    {creating && <form onSubmit={create} className="mb-5 flex flex-col gap-3 rounded-2xl border border-primary/20 bg-card p-4 sm:flex-row sm:items-end" data-testid="form-create-email-group">
      <label className="min-w-0 flex-1"><span className="mb-1.5 block text-xs font-semibold text-muted-foreground">{t.groupName}</span>
        <input autoFocus maxLength={100} required value={newName} onChange={(event) => setNewName(event.target.value)} className={fieldClass} data-testid="input-new-email-group-name" />
      </label>
      <div className="flex gap-2">
        <button className={buttonClass} disabled={createGroup.isPending} data-testid="button-save-new-email-group">{createGroup.isPending ? '…' : t.createGroup}</button>
        <button type="button" className={secondaryButton} onClick={() => setCreating(false)} data-testid="button-cancel-new-email-group">{t.cancel}</button>
      </div>
    </form>}

    {localNotice && <div className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-primary/20 bg-[#fff1f2] px-4 py-3 text-xs text-primary" role="status" data-testid="status-email-group-notice">
      <span>{localNotice}</span><button aria-label={isAr ? 'إغلاق' : 'Dismiss'} onClick={() => setLocalNotice('')} data-testid="button-dismiss-email-group-notice"><X size={14} /></button>
    </div>}
    {duplicateNotice && <div className="mb-4 flex items-start gap-2 rounded-xl border border-amber-300/60 bg-amber-50 px-4 py-3 text-xs text-amber-900" role="alert" data-testid="status-email-group-duplicate">
      <AlertTriangle size={15} className="mt-0.5 shrink-0" /><span><strong>{t.duplicate}.</strong> {t.duplicateBody}</span>
      <button className="ms-auto" aria-label={isAr ? 'إغلاق' : 'Dismiss'} onClick={() => setDuplicateNotice(false)}><X size={14} /></button>
    </div>}

    {groups.length === 0 ? <div className="flex min-h-[250px] flex-col items-center justify-center rounded-[1.4rem] border border-dashed border-border bg-card/60 px-6 py-12 text-center" data-testid="empty-email-groups">
      <span className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-secondary text-primary"><Users size={20} /></span>
      <h3 className="font-semibold">{t.noGroups}</h3><p className="mt-2 max-w-sm text-sm leading-6 text-muted-foreground">{t.noGroupsBody}</p>
      <button onClick={() => setCreating(true)} className={`${buttonClass} mt-5`}><Plus size={14} />{t.create}</button>
    </div> : <div className="grid items-start gap-5 lg:grid-cols-[290px_minmax(0,1fr)]">
      <aside className="rounded-2xl border border-border bg-card p-3" aria-label={t.groups}>
        <div className="flex items-center justify-between px-2 pb-2 pt-1"><p className="text-[10px] font-semibold uppercase tracking-[.16em] text-muted-foreground">{t.groups}</p><span className="font-mono text-[10px] text-muted-foreground">{groups.length.toString().padStart(2, '0')}</span></div>
        <div className="space-y-1">
          {groups.map((group) => <button key={group.id} onClick={() => {
            setSelectedId(group.id); setLocalNotice(''); setDuplicateNotice(false); setSendResult(null); setSubject(''); setBody('');
          }} className={`w-full rounded-xl p-3 text-start transition ${group.id === selectedId ? 'bg-primary text-primary-foreground' : 'hover:bg-secondary'}`} data-testid={`button-select-email-group-${group.id}`}>
            <span className="flex items-center justify-between gap-2"><span className="truncate text-sm font-semibold">{group.name}</span><ChevronRight size={14} className={isAr ? 'rotate-180' : ''} /></span>
            <span className={`mt-1.5 flex items-center gap-1.5 text-[10px] ${group.id === selectedId ? 'text-primary-foreground/70' : 'text-muted-foreground'}`}><Users size={12} />{group.memberCount} {t.memberCount}</span>
          </button>)}
        </div>
      </aside>

      <div className="min-w-0">
        {!selectedGroup ? <div className="rounded-2xl border border-border bg-card p-8 text-sm text-muted-foreground">{t.selectGroup}</div>
          : <div className="space-y-5">
            <div className="rounded-2xl border border-border bg-card p-5 sm:p-6" data-testid={`panel-email-group-${selectedGroup.id}`}>
              <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
                <div className="min-w-0">
                  <p className="text-[10px] font-semibold uppercase tracking-[.16em] text-accent">{t.created} · {new Intl.DateTimeFormat(isAr ? 'ar' : 'en', { month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(selectedGroup.createdAt))}</p>
                  <h3 className={`mt-2 break-words text-xl font-semibold tracking-[-.04em] ${isAr ? 'font-arabic' : ''}`}>{selectedGroup.name}</h3>
                  <p className="mt-1.5 flex items-center gap-1.5 text-xs text-muted-foreground"><Users size={13} />{members.length} {t.memberCount}</p>
                </div>
                <div className="flex gap-2">
                  <button className={secondaryButton} onClick={() => { setRenameValue(selectedGroup.name); setRenameOpen(true); }} data-testid={`button-rename-email-group-${selectedGroup.id}`}>{t.rename}</button>
                  <button className="inline-flex items-center gap-1.5 rounded-xl border border-destructive/25 px-3.5 py-2.5 text-xs font-semibold text-destructive transition hover:bg-destructive/5 disabled:opacity-50" onClick={removeGroup} disabled={deleteGroup.isPending} data-testid={`button-delete-email-group-${selectedGroup.id}`}><Trash2 size={13} />{t.delete}</button>
                </div>
              </div>

              <div className="mt-5 grid gap-4 border-t border-border pt-5 xl:grid-cols-2">
                <div className="rounded-xl bg-background p-4">
                  <label className="mb-2 block text-xs font-semibold">{t.addParticipant}</label>
                  <div className="relative mb-2">
                    <Search size={14} className={`absolute top-1/2 -translate-y-1/2 text-muted-foreground ${isAr ? 'right-3' : 'left-3'}`} />
                    <input value={participantSearch} onChange={(event) => setParticipantSearch(event.target.value)} placeholder={t.search} className={`${fieldClass} ${isAr ? 'pr-9' : 'pl-9'}`} data-testid="input-search-group-participants" />
                  </div>
                  {participantsQuery.isError ? <button className="text-xs font-semibold text-primary underline" onClick={() => void participantsQuery.refetch()}>{t.retry}</button>
                    : <div className="flex gap-2">
                      <select value={participantId} onChange={(event) => setParticipantId(event.target.value)} className={`${fieldClass} min-w-0`} aria-label={t.chooseParticipant} data-testid="select-email-group-participant">
                        <option value="">{participantsQuery.isLoading ? '…' : t.chooseParticipant}</option>
                        {availableParticipants.map((person) => <option key={person.id} value={person.id}>{person.name} · {person.email}</option>)}
                      </select>
                      <button className={buttonClass} disabled={!participantId || addMember.isPending} onClick={() => addToGroup({ participantId: Number(participantId) })} data-testid="button-add-group-participant">{addMember.isPending ? '…' : <Plus size={14} />}</button>
                    </div>}
                  {availableParticipants.length === 0 && !participantsQuery.isLoading && participants.length > 0 && <p className="mt-2 text-[10px] text-muted-foreground">{t.noParticipants}</p>}
                </div>
                <form onSubmit={addManual} className="rounded-xl bg-background p-4">
                  <label className="mb-2 block text-xs font-semibold" htmlFor="manual-group-email">{t.addEmail}</label>
                  <div className="flex gap-2">
                    <input id="manual-group-email" type="email" required maxLength={320} value={manualEmail} onChange={(event) => setManualEmail(event.target.value)} placeholder={t.email} className={`${fieldClass} min-w-0`} data-testid="input-manual-group-email" />
                    <button className={buttonClass} disabled={addMember.isPending} data-testid="button-add-manual-group-email">{addMember.isPending ? '…' : <Plus size={14} />}</button>
                  </div>
                </form>
                <div className="rounded-xl bg-background p-4 xl:col-span-2" data-testid="panel-bulk-email-group-members">
                  <h4 className="text-xs font-semibold">{t.bulkTitle}</h4>
                  <p className="mt-1 text-[11px] leading-5 text-muted-foreground">{t.bulkHelp}</p>
                  <label className="mt-3 block">
                    <span className="mb-1.5 block text-xs font-medium text-muted-foreground">{t.bulkInputLabel}</span>
                    <textarea
                      value={bulkInput}
                      onChange={(event) => { setBulkInput(event.target.value); setBulkPreview(null); }}
                      placeholder={t.bulkPlaceholder}
                      rows={4}
                      className="w-full resize-y rounded-xl border border-input bg-background px-3.5 py-3 text-sm leading-6 placeholder:text-muted-foreground/70"
                      data-testid="textarea-bulk-email-group-members"
                    />
                  </label>
                  <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
                    <label className={`${secondaryButton} cursor-pointer`}>
                      <input type="file" accept=".csv,text/csv" onChange={uploadBulkCsv} className="sr-only" data-testid="input-bulk-email-group-csv" />
                      {t.bulkUpload}
                    </label>
                    <button type="button" className={secondaryButton} disabled={!bulkInput.trim()} onClick={previewBulk} data-testid="button-preview-bulk-email-group-members">{t.bulkReview}</button>
                    {bulkPreview && <button type="button" className={secondaryButton} onClick={() => { setBulkInput(''); setBulkPreview(null); }}>{t.bulkClear}</button>}
                  </div>
                  {bulkPreview && <div className="mt-4" data-testid="preview-bulk-email-group-members">
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
                      <span>{bulkPreview.length} {t.memberCount}</span>
                      {bulkTooMany && <span className="text-destructive" role="alert">{t.bulkTooMany}</span>}
                    </div>
                    <div className="max-h-64 overflow-auto rounded-lg border border-border">
                      <table className="w-full text-start text-xs">
                        <thead className="sticky top-0 bg-secondary/80 text-muted-foreground">
                          <tr><th className="px-3 py-2 font-semibold">{isAr ? 'الصف' : 'Row'}</th><th className="px-3 py-2 font-semibold">{t.email}</th><th className="px-3 py-2 font-semibold">{isAr ? 'الحالة' : 'Status'}</th></tr>
                        </thead>
                        <tbody className="divide-y divide-border">
                          {bulkPreview.map((row, index) => {
                            const statusCopy: Record<BulkStatus, string> = {
                              new: t.bulkNew, registered: t.bulkRegistered, existing: t.bulkExisting,
                              repeated: t.bulkRepeated, invalid: t.bulkInvalid,
                            };
                            const statusStyle = row.status === 'invalid' || row.status === 'repeated' || row.status === 'existing'
                              ? 'text-amber-800' : 'text-emerald-700';
                            return <tr key={`${row.row}-${row.email}-${index}`}>
                              <td className="px-3 py-2 font-mono text-muted-foreground">{row.row}</td>
                              <td className="max-w-[15rem] break-all px-3 py-2">{row.email || '—'}</td>
                              <td className={`px-3 py-2 ${statusStyle}`}>{statusCopy[row.status]}</td>
                            </tr>;
                          })}
                          {bulkPreview.length === 0 && <tr><td colSpan={3} className="px-3 py-4 text-center text-muted-foreground">{t.noMembers}</td></tr>}
                        </tbody>
                      </table>
                    </div>
                    <button
                      type="button"
                      className={`${buttonClass} mt-3`}
                      disabled={!bulkEligible.length || bulkTooMany || bulkAddMembers.isPending || participantsQuery.isLoading}
                      onClick={saveBulk}
                      data-testid="button-add-bulk-email-group-members"
                    >
                      {bulkAddMembers.isPending ? '…' : `${t.bulkAdd} (${bulkEligible.length})`}
                    </button>
                  </div>}
                </div>
              </div>

              <div className="mt-5 overflow-hidden rounded-xl border border-border">
                <div className="flex items-center justify-between bg-secondary/60 px-4 py-3">
                  <h4 className="text-xs font-semibold">{t.members}</h4><span className="font-mono text-[10px] text-muted-foreground">{members.length}</span>
                </div>
                {detail.isLoading ? <div className="space-y-2 p-4"><div className="h-10 animate-pulse rounded-lg bg-secondary" /><div className="h-10 animate-pulse rounded-lg bg-secondary" /></div>
                  : detail.isError ? <div className="p-4 text-xs text-destructive" role="alert">{t.loadError}<button className="ms-2 underline" onClick={() => void detail.refetch()}>{t.retry}</button></div>
                    : members.length === 0 ? <p className="px-4 py-6 text-center text-xs text-muted-foreground">{t.noMembers}</p>
                      : <div className="divide-y divide-border">
                        {members.map((member) => <div key={member.id} className="flex items-center justify-between gap-3 px-4 py-3" data-testid={`row-email-group-member-${member.id}`}>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="truncate text-xs font-semibold">{member.name || member.email}</span>
                              <span className="rounded-full bg-secondary px-2 py-0.5 text-[9px] font-medium text-muted-foreground">{member.source === 'participant' ? t.participant : t.manual}</span>
                            </div>
                            <span className="mt-1 block break-all text-[11px] text-muted-foreground">{member.email}</span>
                          </div>
                          <button className="shrink-0 rounded-lg p-2 text-muted-foreground transition hover:bg-destructive/10 hover:text-destructive disabled:opacity-40" onClick={() => remove(member)} disabled={removeMember.isPending} aria-label={`${t.remove} ${member.email}`} title={t.remove} data-testid={`button-remove-group-member-${member.id}`}><X size={14} /></button>
                        </div>)}
                      </div>}
              </div>
            </div>

            <div className="overflow-hidden rounded-2xl border border-border bg-card" data-testid="panel-email-group-compose">
              <div className="flex items-start justify-between gap-4 border-b border-border px-5 py-4 sm:px-6">
                <div><p className="text-[10px] font-semibold uppercase tracking-[.16em] text-accent">{isAr ? 'رسالة للمجموعة' : 'MESSAGE THIS GROUP'}</p><h3 className="mt-1 text-lg font-semibold">{t.compose}</h3></div>
                <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1.5 text-[10px] font-semibold ${gmail.data?.connected ? 'bg-emerald-50 text-emerald-800' : 'bg-secondary text-muted-foreground'}`}>
                  {gmail.data?.connected && <Check size={12} />}{gmail.isLoading ? '…' : gmail.data?.connected ? t.mailboxReady : gmail.data?.configured === false ? t.mailboxUnconfigured : t.mailboxMissing}
                </span>
              </div>
              <div className="space-y-4 px-5 py-5 sm:px-6">
                {!gmail.data?.connected && <p className="rounded-lg border border-border bg-background px-3 py-2.5 text-xs text-muted-foreground">{gmail.data?.configured === false ? t.mailboxUnconfigured : t.mailboxMissing}</p>}
                <label className="block"><span className="mb-1.5 block text-xs font-semibold">{t.subject}</span><input value={subject} maxLength={200} onChange={(event) => setSubject(event.target.value)} className={fieldClass} data-testid="input-email-group-subject" /></label>
                <label className="block"><span className="mb-1.5 block text-xs font-semibold">{t.message}</span><textarea value={body} maxLength={20000} onChange={(event) => setBody(event.target.value)} rows={7} className="w-full resize-y rounded-xl border border-input bg-background px-3.5 py-3 text-sm leading-6 placeholder:text-muted-foreground/70" data-testid="textarea-email-group-message" /></label>
                <div className="flex flex-col justify-between gap-3 border-t border-border pt-4 sm:flex-row sm:items-center">
                  <p className="text-[11px] leading-5 text-muted-foreground">{members.length ? t.recipients : t.emptySend}</p>
                  <button className={buttonClass} disabled={!gmail.data?.connected || detail.isLoading || detail.isError || !members.length || !subject.trim() || !body.trim() || sendGroup.isPending} onClick={() => { setCc(''); setCcError(''); setSendResult(null); setConfirmSend(true); }} data-testid="button-review-send-email-group">
                    <Send size={14} />{t.send}
                  </button>
                </div>
                {sendGroup.isPending && <div className="rounded-lg bg-secondary px-3 py-2.5 text-xs text-muted-foreground" role="status">{t.sending}</div>}
                {sendResult && <div className="rounded-xl border border-border bg-background p-4" role="status" data-testid="status-email-group-send-result">
                  <p className="mb-3 text-xs font-semibold">{t.result}</p><div className="grid grid-cols-3 gap-2">
                    {[{ key: 'total', label: t.total, value: sendResult.total }, { key: 'sent', label: t.sent, value: sendResult.sent }, { key: 'failed', label: t.failed, value: sendResult.failed }].map((item) =>
                      <div key={item.key} className="rounded-lg bg-card p-3"><p className="text-[10px] text-muted-foreground">{item.label}</p><p className={`mt-1 font-mono text-xl font-semibold ${item.key === 'failed' && item.value > 0 ? 'text-destructive' : ''}`}>{item.value}</p></div>)}
                  </div>
                </div>}
              </div>
            </div>
          </div>}
      </div>
    </div>}

    <section className="mt-6 overflow-hidden rounded-2xl border border-border bg-card" data-testid="panel-email-group-send-history">
      <div className="flex items-start gap-3 border-b border-border px-5 py-4 sm:px-6">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-secondary text-primary"><History size={17} /></span>
        <div>
          <h3 className={`text-base font-semibold ${isAr ? 'font-arabic' : ''}`}>{t.history}</h3>
          <p className={`mt-1 text-xs leading-5 text-muted-foreground ${isAr ? 'font-arabic' : ''}`}>{t.historyIntro}</p>
        </div>
      </div>
      {sendHistory.isLoading ? <div className="space-y-2 p-4" aria-label={t.history}>
        <div className="h-14 animate-pulse rounded-lg bg-secondary" /><div className="h-14 animate-pulse rounded-lg bg-secondary" />
      </div> : sendHistory.isError ? <div className="p-5 text-xs text-destructive" role="alert">
        {t.historyLoadError}<button className="ms-2 font-semibold underline" onClick={() => void sendHistory.refetch()}>{t.retry}</button>
      </div> : !sendHistory.data?.length ? <p className="px-5 py-8 text-center text-xs text-muted-foreground">{t.noHistory}</p>
        : <div className="divide-y divide-border">
          {sendHistory.data.map((item) => <div key={item.id} className="px-4 py-3 sm:px-5" data-testid={`row-email-group-send-history-${item.id}`}>
            <button
              type="button"
              className="flex w-full flex-col gap-3 text-start sm:flex-row sm:items-center sm:justify-between"
              aria-expanded={selectedSendId === item.id}
              onClick={() => setSelectedSendId(selectedSendId === item.id ? null : item.id)}
              data-testid={`button-email-group-send-history-${item.id}`}
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold">{item.subject}</span>
                <span className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
                  <span>{t.historyGroup}: {item.groupName}</span>
                  <span>{t.historyDate}:</span>
                  <time dateTime={item.sentAt}>{new Intl.DateTimeFormat(isAr ? 'ar' : 'en', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(item.sentAt))}</time>
                </span>
              </span>
              <span className="flex flex-wrap items-center gap-2 text-[10px] font-medium">
                <span className="rounded-full bg-secondary px-2.5 py-1">{t.total}: {item.total}</span>
                <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-emerald-800">{t.sent}: {item.sent}</span>
                <span className={`rounded-full px-2.5 py-1 ${item.failed ? 'bg-destructive/10 text-destructive' : 'bg-secondary text-muted-foreground'}`}>{t.failed}: {item.failed}</span>
                {item.pending > 0 && <span className="rounded-full bg-amber-50 px-2.5 py-1 text-amber-800">{t.statusPending}: {item.pending}</span>}
              </span>
            </button>
            {selectedSendId === item.id && <div className="mt-3 rounded-xl border border-border bg-background p-3 sm:p-4" data-testid={`details-email-group-send-history-${item.id}`}>
              {sendHistoryDetail.isLoading ? <div className="h-12 animate-pulse rounded-lg bg-secondary" />
                : sendHistoryDetail.isError ? <p className="text-xs text-destructive" role="alert">{t.historyLoadError}<button className="ms-2 underline" onClick={() => void sendHistoryDetail.refetch()}>{t.retry}</button></p>
                  : sendHistoryDetail.data ? <>
                    <div className="mb-3 flex items-center justify-between gap-3">
                      <p className="text-xs font-semibold">{t.historyDetails} · {sendHistoryDetail.data.recipients.length}</p>
                      <div className="flex items-center gap-3">
                        {sendHistoryDetail.data.failed > 0 && sendHistoryDetail.data.body !== null
                          && <button
                            type="button"
                            className="inline-flex items-center gap-1.5 rounded-lg border border-primary/25 px-2.5 py-1.5 text-[10px] font-semibold text-primary transition hover:bg-primary/5 disabled:cursor-not-allowed disabled:opacity-50"
                            onClick={() => retryFailedGroupRecipients(item.id)}
                            disabled={retryGroupSend.isPending}
                            data-testid={`button-retry-email-group-send-${item.id}`}
                          >
                            <RotateCcw size={12} />
                            {retryGroupSend.isPending ? t.retryingGroup : t.retryFailedGroup}
                          </button>}
                        <button type="button" className="text-[10px] font-semibold text-primary underline" onClick={() => setSelectedSendId(null)}>{t.historyClose}</button>
                      </div>
                    </div>
                    {sendHistoryDetail.data.failed > 0 && sendHistoryDetail.data.body === null
                      && <p className="mb-3 text-[11px] text-muted-foreground" role="note">{t.retryUnavailable}</p>}
                    {retryNotice?.sendId === item.id && <p className="mb-3 text-[11px] text-muted-foreground" role="status" data-testid={`status-retry-email-group-send-${item.id}`}>{retryNotice.message}</p>}
                    <ul className="divide-y divide-border rounded-lg border border-border">
                      {sendHistoryDetail.data.recipients.map((recipient, index) => <li key={`${recipient.email}-${index}`} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-xs" data-testid={`row-email-group-send-recipient-${index}`}>
                        <span className="break-all">{recipient.email}</span>
                        <span className={`rounded-full px-2 py-1 text-[10px] font-semibold ${recipient.status === 'sent' ? 'bg-emerald-50 text-emerald-800' : recipient.status === 'failed' ? 'bg-destructive/10 text-destructive' : 'bg-amber-50 text-amber-800'}`}>
                          {recipient.status === 'sent' ? t.statusSent : recipient.status === 'failed' ? t.statusFailed : t.statusPending}
                        </span>
                      </li>)}
                    </ul>
                  </> : null}
            </div>}
          </div>)}
        </div>}
    </section>

    {renameOpen && <div className="fixed inset-0 z-50 flex items-center justify-center bg-foreground/30 p-4" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setRenameOpen(false); }}>
      <form onSubmit={rename} className="w-full max-w-md rounded-2xl border border-border bg-card p-6 shadow-xl" role="dialog" aria-modal="true" aria-labelledby="email-group-rename-title">
        <h3 id="email-group-rename-title" className="text-lg font-semibold">{t.rename}</h3>
        <label className="mt-4 block"><span className="mb-1.5 block text-xs font-semibold text-muted-foreground">{t.groupName}</span><input autoFocus value={renameValue} maxLength={100} required onChange={(event) => setRenameValue(event.target.value)} className={fieldClass} data-testid="input-rename-email-group" /></label>
        <div className="mt-5 flex justify-end gap-2"><button type="button" className={secondaryButton} onClick={() => setRenameOpen(false)}>{t.cancel}</button><button className={buttonClass} disabled={updateGroup.isPending} data-testid="button-save-email-group-name">{t.save}</button></div>
      </form>
    </div>}

    {confirmSend && <div className="fixed inset-0 z-50 flex items-center justify-center bg-foreground/30 p-4" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setConfirmSend(false); }}>
      <div className="w-full max-w-lg rounded-2xl border border-border bg-card p-6 shadow-xl" role="dialog" aria-modal="true" aria-labelledby="email-send-confirm-title" data-testid="dialog-confirm-email-send">
        <div className="flex items-start gap-3"><span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-secondary text-primary"><Mail size={18} /></span><div>
          <h3 id="email-send-confirm-title" className="text-lg font-semibold">{t.sendConfirmTitle}</h3>
          <p className="mt-1 text-sm leading-6 text-muted-foreground">{t.sendConfirmBody}</p>
        </div></div>
        <div className="mt-5 rounded-xl border border-border bg-background p-4">
          <p className="text-[10px] font-semibold uppercase tracking-[.12em] text-muted-foreground">{selectedGroup?.name} · {members.length} {t.memberCount}</p>
          <p className="mt-3 break-words text-sm font-semibold">{subject}</p>
          <p className="mt-2 max-h-28 overflow-y-auto whitespace-pre-wrap text-xs leading-5 text-muted-foreground">{body}</p>
        </div>
        <CcPresetField value={cc} onChange={(value) => { setCc(value); setCcError(''); }} language={language} testId="input-email-group-cc" className="mt-4" />
        {ccError && <p role="alert" className="mt-2 text-xs text-destructive">{ccError}</p>}
        <p className="mt-3 text-[11px] text-muted-foreground">{t.recipients}</p>
        <div className="mt-5 flex flex-col-reverse justify-end gap-2 sm:flex-row">
          <button className={secondaryButton} onClick={() => setConfirmSend(false)} data-testid="button-cancel-email-send">{t.cancelSend}</button>
          <button className={buttonClass} onClick={send} disabled={sendGroup.isPending} data-testid="button-confirm-email-send"><Send size={14} />{sendGroup.isPending ? t.sending : t.confirmSend}</button>
        </div>
      </div>
    </div>}
  </section>;
}
