type Language = 'en' | 'ar';

export function isValidCcInput(value: string): boolean {
  if (!value.trim()) return true;
  const addresses = value.split(/[,;\r\n]+/).map((part) => part.trim()).filter(Boolean);
  return addresses.length <= 20 &&
    addresses.every((address) => /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(address));
}

export function CcAddressField({
  value, onChange, language, testId, className = '', disabled = false, name = 'cc', maxLength,
}: {
  value: string;
  onChange: (value: string) => void;
  language: Language;
  testId: string;
  className?: string;
  disabled?: boolean;
  name?: string;
  maxLength?: number;
}) {
  const isAr = language === 'ar';
  return <label className={`block ${className}`}>
    <span className="mb-1.5 block text-xs font-medium">{isAr ? 'نسخة إلى (اختياري)' : 'CC (optional)'}</span>
    <input type="text" name={name} value={value} disabled={disabled} maxLength={maxLength} onChange={(event) => onChange(event.target.value)}
      placeholder={isAr ? 'name@example.com، other@example.com' : 'name@example.com, other@example.com'}
      dir="ltr" className="h-11 w-full rounded-xl border border-input bg-white px-3 text-sm text-black"
      aria-describedby={`${testId}-help`} data-testid={testId} />
    <span id={`${testId}-help`} className="mt-1 block text-[10px] text-muted-foreground">
      {isAr ? 'يمكن إضافة حتى 20 عنوانًا مفصولاً بفواصل أو فواصل منقوطة.' : 'Add up to 20 addresses, separated by commas or semicolons.'}
    </span>
  </label>;
}
