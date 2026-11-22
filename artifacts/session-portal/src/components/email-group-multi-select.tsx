import type { EmailGroup } from '@workspace/api-client-react';

export function EmailGroupMultiSelect({
  groups,
  selectedIds,
  onChange,
  language,
  disabled = false,
  name,
  testId,
  purpose = 'recipients',
}: {
  groups: EmailGroup[];
  selectedIds: number[];
  onChange: (ids: number[]) => void;
  language: 'en' | 'ar';
  disabled?: boolean;
  name?: string;
  testId: string;
  purpose?: 'recipients' | 'session-access';
}) {
  const isAr = language === 'ar';
  const isSessionAccess = purpose === 'session-access';
  const allSelected = groups.length > 0 && groups.every((group) => selectedIds.includes(group.id));
  const toggleGroup = (id: number, checked: boolean) => {
    onChange(checked
      ? [...new Set([...selectedIds, id])]
      : selectedIds.filter((selectedId) => selectedId !== id));
  };

  return <fieldset disabled={disabled} className="min-w-0">
    <legend className="mb-2 text-xs font-medium">{isAr
      ? isSessionAccess ? 'مجموعات المشاركين المسموح لهم بحضور الجلسة (اختياري)' : 'مجموعات البريد الإضافية (اختياري)'
      : isSessionAccess ? 'Groups allowed to access this session (optional)' : 'Additional email groups (optional)'}</legend>
    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={() => onChange(groups.map((group) => group.id))}
          disabled={disabled || !groups.length || allSelected}
          className="text-[10px] font-semibold text-primary underline-offset-2 hover:underline disabled:cursor-not-allowed disabled:opacity-50"
          data-testid={`${testId}-select-all`}
        >
          {isAr ? 'تحديد كل المجموعات' : 'Select all groups'}
        </button>
        {selectedIds.length > 0 && <button
          type="button"
          onClick={() => onChange([])}
          disabled={disabled}
          className="text-[10px] font-semibold text-muted-foreground underline-offset-2 hover:underline disabled:opacity-50"
          data-testid={`${testId}-clear`}
        >
          {isAr ? 'مسح التحديد' : 'Clear'}
        </button>}
      </div>
    </div>
    {groups.length === 0
      ? <p className="rounded-lg border border-dashed border-border px-3 py-3 text-xs text-muted-foreground">{isAr ? 'أنشئ مجموعة من تبويب مجموعات البريد أولاً.' : 'Create an email group in the Email groups tab first.'}</p>
      : <div className="max-h-40 space-y-1 overflow-y-auto rounded-xl border border-border bg-card p-2" data-testid={testId}>
        {groups.map((group) => <label key={group.id} className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-2 text-xs hover:bg-secondary/60 has-[:disabled]:cursor-not-allowed">
          <input
            type="checkbox"
            name={name}
            value={group.id}
            checked={selectedIds.includes(group.id)}
            onChange={(event) => toggleGroup(group.id, event.target.checked)}
            className="h-4 w-4 shrink-0 accent-primary"
            data-testid={`${testId}-group-${group.id}`}
          />
          <span className="min-w-0 flex-1 truncate">{group.name}</span>
          <span className="shrink-0 text-[10px] text-muted-foreground">{group.memberCount} {isAr ? 'مستلم' : 'recipients'}</span>
        </label>)}
      </div>}
    <p className="mt-1.5 text-[10px] leading-4 text-muted-foreground">
      {isSessionAccess
        ? selectedIds.length === 0
          ? (isAr ? 'من دون تحديد مجموعات، يمكن للمشاركين المؤهلين في المحافظة رؤية الجلسة.' : 'With no groups selected, session access follows the governorate rule only.')
          : (isAr
            ? `يمكن للمشاركين الأعضاء في مجموعة واحدة على الأقل من ${selectedIds.length} مجموعة محددة رؤية الجلسة، مع استمرار تطبيق شرط المحافظة.`
            : `${selectedIds.length} group${selectedIds.length === 1 ? '' : 's'} selected. Members of any selected group can access, subject to the governorate rule.`)
        : selectedIds.length === 0
          ? (isAr ? 'لن تُضاف مجموعات؛ سيصل البريد إلى المشاركين المؤهلين فقط.' : 'No groups selected; only session-eligible participants will receive the email.')
          : (isAr
            ? `تم تحديد ${selectedIds.length} مجموعة. تُضاف إلى المشاركين المؤهلين، وتُحذف العناوين المكررة.`
            : `${selectedIds.length} group${selectedIds.length === 1 ? '' : 's'} selected. Added to eligible participants; duplicate addresses are removed.`)}
    </p>
  </fieldset>;
}
