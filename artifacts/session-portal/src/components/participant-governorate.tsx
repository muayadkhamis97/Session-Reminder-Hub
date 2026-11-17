import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  getListParticipantsQueryKey,
  useUpdateParticipantGovernorate,
  type Participant,
  type Session,
} from '@workspace/api-client-react';

export function ParticipantGovernorate({
  person, sessions, language,
}: { person: Participant; sessions: Session[]; language: 'en' | 'ar' }) {
  const mutation = useUpdateParticipantGovernorate();
  const queryClient = useQueryClient();
  const [error, setError] = useState(false);
  const isAr = language === 'ar';
  const choices = new Map<string, string>();
  for (const session of sessions) {
    const value = session.cityEn?.trim() || session.cityAr?.trim();
    if (value) choices.set(value, (isAr ? session.cityAr : session.cityEn)?.trim() || value);
  }
  if (person.governorate && !choices.has(person.governorate)) {
    choices.set(person.governorate, person.governorate);
  }
  return <label className="block min-w-0 text-xs">
    <span className="mb-1 block text-muted-foreground">{isAr ? 'المحافظة' : 'Governorate'}</span>
    <select
      aria-label={`${isAr ? 'محافظة' : 'Governorate for'} ${person.name}`}
      data-testid={`select-participant-governorate-${person.id}`}
      className="h-10 w-full rounded-lg border border-input bg-white px-2 text-black disabled:opacity-50"
      value={person.governorate || ''}
      disabled={mutation.isPending}
      onChange={(event) => {
        setError(false);
        mutation.mutate({ id: person.id, data: { governorate: event.target.value } }, {
          onSuccess: () => void queryClient.invalidateQueries({ queryKey: getListParticipantsQueryKey() }),
          onError: () => setError(true),
        });
      }}
    >
      <option value="" disabled>{isAr ? 'اختر المحافظة' : 'Choose governorate'}</option>
      {[...choices].sort(([a], [b]) => a.localeCompare(b)).map(([value, label]) =>
        <option key={value} value={value}>{label}</option>)}
    </select>
    {mutation.isPending && <span role="status">{isAr ? 'جارٍ الحفظ…' : 'Saving…'}</span>}
    {error && <span role="alert" className="text-destructive">{isAr ? 'تعذّر الحفظ. حاول مجدداً.' : 'Could not save. Try again.'}</span>}
  </label>;
}
