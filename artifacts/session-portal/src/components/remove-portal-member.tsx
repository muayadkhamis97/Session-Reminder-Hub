import { useState } from 'react';
import { useUser } from '@clerk/react';
import { useQueryClient } from '@tanstack/react-query';
import { Trash2 } from 'lucide-react';
import {
  useRemovePortalParticipant,
  useRemovePortalStaff,
  type AdminAccessEntry,
} from '@workspace/api-client-react';

type Props = { language: 'en' | 'ar' } & (
  { staff: AdminAccessEntry; participant?: never } |
  { participant: { id: number; name: string }; staff?: never }
);

export function RemovePortalMember(props: Props) {
  const { user } = useUser();
  const queryClient = useQueryClient();
  const removeParticipant = useRemovePortalParticipant();
  const removeStaff = useRemovePortalStaff();
  const [error, setError] = useState('');
  const isAr = props.language === 'ar';
  const staff = props.staff;
  const participant = props.participant;
  const protectedStaff = staff && (
    staff.bootstrapOwner ||
    staff.email.toLowerCase() === user?.primaryEmailAddress?.emailAddress.toLowerCase()
  );
  if (protectedStaff) return null;

  const remove = async () => {
    const message = staff
      ? (isAr
        ? `إزالة صلاحية المسؤول لـ ${staff.email}؟ سيفقد الوصول لإدارة البوابة. لن يُحذف حساب تسجيل الدخول.`
        : `Remove administrator access for ${staff.email}? They will lose portal management access. Their sign-in account will not be deleted.`)
      : (isAr
        ? `حذف المشارك ${participant!.name} نهائياً؟ سيُحذف التسجيل وسجل المشاهدة والتذكيرات وعضويات مجموعات البريد، وستتوقف روابط دخوله الحالية. ستبقى سجلات رسائل البريد السابقة. لا يمكن التراجع.`
        : `Permanently remove ${participant!.name}? This deletes their registration, viewing history, reminders and email-group memberships, and disables their current access links. Past email delivery receipts will remain. This cannot be undone.`);
    if (!window.confirm(message)) return;
    setError('');
    try {
      if (staff) await removeStaff.mutateAsync({ email: encodeURIComponent(staff.email) });
      else await removeParticipant.mutateAsync({ id: participant!.id });
      await queryClient.invalidateQueries();
    } catch {
      setError(isAr ? 'تعذّرت الإزالة. أعد تحميل القائمة وحاول مجدداً.' : 'Could not remove. Reload the list and try again.');
    }
  };
  const pending = removeParticipant.isPending || removeStaff.isPending;
  return <div>
    <button type="button"
      data-testid={staff ? `button-remove-staff-${staff.email}` : `button-remove-participant-${participant!.id}`}
      disabled={pending}
      onClick={() => void remove()}
      className="inline-flex items-center gap-1.5 rounded-lg border border-destructive/30 px-3 py-2 text-[11px] font-semibold text-destructive hover:bg-destructive/10 disabled:opacity-50">
      <Trash2 size={13} />{pending ? (isAr ? 'جارٍ الإزالة…' : 'Removing…') : (isAr ? 'إزالة' : 'Remove')}
    </button>
    {error && <p role="alert" className="mt-1 text-xs text-destructive">{error}</p>}
  </div>;
}
