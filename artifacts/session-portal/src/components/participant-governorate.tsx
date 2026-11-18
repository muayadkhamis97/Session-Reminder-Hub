import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  getListParticipantsQueryKey,
  useUpdateParticipantGovernorate,
  type Participant,
} from '@workspace/api-client-react';

const SYRIAN_GOVERNORATES = [
  { en: 'Aleppo', ar: 'حلب' },
  { en: 'Damascus', ar: 'دمشق' },
  { en: 'Rural Damascus', ar: 'ريف دمشق' },
  { en: 'Homs', ar: 'حمص' },
] as const;

export function ParticipantGovernorate({
  person, language,
}: { person: Participant; language: 'en' | 'ar' }) {
  const mutation = useUpdateParticipantGovernorate();
  const queryClient = useQueryClient();
  const [error, setError] = useState(false);
  const isAr = language === 'ar';
  const currentGovernorate = person.governorate?.trim().toLocaleLowerCase();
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
      {SYRIAN_GOVERNORATES.map((governorate) => {
        const isCurrentGovernorate = currentGovernorate === governorate.en.toLocaleLowerCase()
          || currentGovernorate === governorate.ar.toLocaleLowerCase();
        const value = isCurrentGovernorate ? person.governorate! : governorate.en;
        return <option key={governorate.en} value={value}>{isAr ? governorate.ar : governorate.en}</option>;
      })}
    </select>
    {mutation.isPending && <span role="status">{isAr ? 'جارٍ الحفظ…' : 'Saving…'}</span>}
    {error && <span role="alert" className="text-destructive">{isAr ? 'تعذّر الحفظ. حاول مجدداً.' : 'Could not save. Try again.'}</span>}
  </label>;
}
