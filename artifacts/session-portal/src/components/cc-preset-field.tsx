import { useMemo } from 'react';
import {
  getListAdminCcPresetsQueryKey,
  useListAdminCcPresets,
} from '@workspace/api-client-react';
import { CcAddressField } from '@/components/cc-address-field';

type Language = 'en' | 'ar';

export function CcPresetField({
  value,
  onChange,
  language,
  testId,
  className = '',
  name = 'cc',
  maxLength = 2000,
}: {
  value: string;
  onChange: (value: string) => void;
  language: Language;
  testId: string;
  className?: string;
  name?: string;
  maxLength?: number;
}) {
  const isAr = language === 'ar';
  const presets = useListAdminCcPresets({
    query: {
      queryKey: getListAdminCcPresetsQueryKey(),
      staleTime: 60_000,
    },
  });
  const selected = useMemo(() => {
    if (!value) return '';
    const match = presets.data?.find((preset) => preset.cc === value);
    return match ? String(match.id) : 'custom';
  }, [presets.data, value]);

  return <div className={className}>
    <label className="mb-3 block">
      <span className="mb-1.5 block text-xs font-medium">{isAr ? 'قائمة محفوظة' : 'Saved CC list'}</span>
      <select
        value={selected}
        onChange={(event) => {
          if (!event.target.value) onChange('');
          else if (event.target.value !== 'custom') {
            const preset = presets.data?.find((item) => String(item.id) === event.target.value);
            if (preset) onChange(preset.cc);
          }
        }}
        disabled={presets.isLoading || presets.isError}
        className="h-11 w-full rounded-xl border border-input bg-card px-3 text-sm disabled:opacity-60"
        data-testid={`${testId}-preset`}
      >
        <option value="">{isAr ? 'بدون مستلمين في CC' : 'No CC recipients'}</option>
        {presets.data?.map((preset) => <option key={preset.id} value={String(preset.id)}>{preset.name}</option>)}
        {selected === 'custom' && <option value="custom">{isAr ? 'عناوين مخصصة' : 'Custom recipients'}</option>}
      </select>
      {presets.isError && <span className="mt-1 block text-[10px] text-destructive" role="alert">
        {isAr ? 'تعذّر تحميل القوائم المحفوظة.' : 'Saved CC lists could not be loaded.'}
        <button type="button" className="ms-1 underline" onClick={() => void presets.refetch()}>{isAr ? 'إعادة المحاولة' : 'Try again'}</button>
      </span>}
    </label>
    <CcAddressField
      value={value}
      onChange={onChange}
      language={language}
      testId={testId}
      name={name}
      maxLength={maxLength}
    />
  </div>;
}
