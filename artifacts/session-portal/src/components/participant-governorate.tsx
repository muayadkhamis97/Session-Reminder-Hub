import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  getListParticipantsQueryKey,
  useUpdateParticipantGovernorate,
  type Participant,
  type Session,
} from '@workspace/api-client-react';

const SYRIAN_GOVERNORATES = [
  { en: 'Aleppo', ar: 'حلب' },
  { en: 'Damascus', ar: 'دمشق' },
  { en: 'Rural Damascus', ar: 'ريف دمشق' },
  { en: 'Homs', ar: 'حمص' },
  { en: 'Hama', ar: 'حماة' },
  { en: 'Latakia', ar: 'اللاذقية' },
  { en: 'Tartus', ar: 'طرطوس' },
  { en: 'Idlib', ar: 'إدلب' },
  { en: 'Deir ez-Zor', ar: 'دير الزور' },
  { en: 'Raqqa', ar: 'الرقة' },
  { en: 'Hasakah', ar: 'الحسكة' },
  { en: 'Daraa', ar: 'درعا' },
  { en: 'As-Suwayda', ar: 'السويداء' },
  { en: 'Quneitra', ar: 'القنيطرة' },
] as const;

export function ParticipantGovernorate({
  person, sessions, language,
}: { person: Participant; sessions: Session[]; language: 'en' | 'ar' }) {
  const mutation = useUpdateParticipantGovernorate();
  const queryClient = useQueryClient();
  const [error, setError] = useState(false);
  const isAr = language === 'ar';
  const choices = new Map<string, { value: string; label: string }>();
  const aliases = new Map<string, string>();
  for (const governorate of SYRIAN_GOVERNORATES) {
    const key = governorate.en.toLocaleLowerCase();
    choices.set(key, {
      value: governorate.en,
      label: isAr ? governorate.ar : governorate.en,
    });
    aliases.set(key, key);
    aliases.set(governorate.ar.toLocaleLowerCase(), key);
  }
  for (const session of sessions) {
    const en = session.cityEn?.trim() || '';
    const ar = session.cityAr?.trim() || '';
    const key = aliases.get(en.toLocaleLowerCase()) || aliases.get(ar.toLocaleLowerCase()) || en.toLocaleLowerCase() || ar.toLocaleLowerCase();
    const value = en || ar;
    if (!value) continue;
    if (!choices.has(key)) {
      choices.set(key, {
        value,
        label: (isAr ? ar : en) || value,
      });
    }
    if (en) aliases.set(en.toLocaleLowerCase(), key);
    if (ar) aliases.set(ar.toLocaleLowerCase(), key);
  }
  if (person.governorate) {
    const current = person.governorate.trim();
    const key = aliases.get(current.toLocaleLowerCase());
    if (key && choices.has(key)) {
      choices.get(key)!.value = current;
    } else {
      choices.set(current.toLocaleLowerCase(), { value: current, label: current });
    }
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
      {[...choices].sort(([, a], [, b]) => a.label.localeCompare(b.label)).map(([key, choice]) =>
        <option key={key} value={choice.value}>{choice.label}</option>)}
    </select>
    {mutation.isPending && <span role="status">{isAr ? 'جارٍ الحفظ…' : 'Saving…'}</span>}
    {error && <span role="alert" className="text-destructive">{isAr ? 'تعذّر الحفظ. حاول مجدداً.' : 'Could not save. Try again.'}</span>}
  </label>;
}
