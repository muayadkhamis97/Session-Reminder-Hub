import { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Download, FileSpreadsheet, Upload } from 'lucide-react';
import {
  getListParticipantsQueryKey,
  useImportParticipantGovernorates,
  type Participant,
  type Session,
} from '@workspace/api-client-react';

type Language = 'en' | 'ar';
type Assignment = { email: string; governorate: string };
type PreviewRow = Assignment & { line: number; error?: string; current?: string | null };

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const input = text.replace(/^\uFEFF/, '');
  for (let index = 0; index < input.length; index++) {
    const char = input[index];
    if (char === '"') {
      if (quoted && input[index + 1] === '"') {
        cell += '"';
        index++;
      } else quoted = !quoted;
    } else if (char === ',' && !quoted) {
      row.push(cell.trim());
      cell = '';
    } else if ((char === '\n' || char === '\r') && !quoted) {
      if (char === '\r' && input[index + 1] === '\n') index++;
      row.push(cell.trim());
      if (row.some(Boolean)) rows.push(row);
      row = [];
      cell = '';
    } else cell += char;
  }
  if (quoted) throw new Error('The CSV contains an unclosed quote.');
  row.push(cell.trim());
  if (row.some(Boolean)) rows.push(row);
  return rows;
}

const normalize = (value: string) => value.trim().toLocaleLowerCase();

export function BulkGovernorateImport({
  participants, sessions, language,
}: { participants: Participant[]; sessions: Session[]; language: Language }) {
  const isAr = language === 'ar';
  const queryClient = useQueryClient();
  const mutation = useImportParticipantGovernorates();
  const [rows, setRows] = useState<PreviewRow[]>([]);
  const [fileName, setFileName] = useState('');
  const [message, setMessage] = useState('');

  const governorates = useMemo(() => {
    const names = new Map<string, { canonical: string; label: string }>();
    for (const session of sessions) {
      const canonical = session.cityEn?.trim() || session.cityAr?.trim();
      if (!canonical) continue;
      names.set(normalize(canonical), { canonical, label: isAr ? session.cityAr?.trim() || canonical : canonical });
      if (session.cityAr?.trim()) {
        names.set(normalize(session.cityAr), { canonical, label: isAr ? session.cityAr.trim() : canonical });
      }
    }
    return names;
  }, [sessions, isAr]);

  const validRows = rows.filter((row) => !row.error);
  const errorRows = rows.filter((row) => row.error);

  const downloadTemplate = () => {
    const content = '\uFEFFemail / البريد الإلكتروني,governorate / المحافظة\r\n';
    const url = URL.createObjectURL(new Blob([content], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'participant-governorates-template.csv';
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleFile = async (file?: File) => {
    setRows([]);
    setMessage('');
    setFileName(file?.name ?? '');
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      setMessage(isAr ? 'يجب ألا يتجاوز حجم الملف 5 ميغابايت.' : 'The file must be 5 MB or smaller.');
      return;
    }
    if (!file.name.toLowerCase().endsWith('.csv')) {
      setMessage(isAr ? 'ارفع ملف CSV. يمكن فتح القالب في Excel أو Google Sheets ثم حفظه بصيغة CSV.' : 'Upload a CSV file. Open the template in Excel or Google Sheets, then save it as CSV.');
      return;
    }
    try {
      const parsed = parseCsv(await file.text());
      if (parsed.length < 2) {
        setMessage(isAr ? 'أضف صفاً واحداً على الأقل بعد عناوين الأعمدة.' : 'Add at least one participant row below the headers.');
        return;
      }
      const header = parsed[0].map(normalize);
      const emailIndex = header.findIndex((value) => value.includes('email') || value.includes('البريد'));
      const governorateIndex = header.findIndex((value) => value.includes('governorate') || value.includes('المحافظة'));
      if (emailIndex < 0 || governorateIndex < 0 || emailIndex === governorateIndex) {
        setMessage(isAr
          ? 'يجب أن يحتوي الصف الأول على عمود email وعمود governorate (أو البريد الإلكتروني والمحافظة).'
          : 'The first row must include email and governorate columns.');
        return;
      }
      const emails = parsed.slice(1).map((cells) => normalize(cells[emailIndex] ?? '')).filter(Boolean);
      const counts = new Map<string, number>();
      for (const email of emails) counts.set(email, (counts.get(email) ?? 0) + 1);
      const participantsByEmail = new Map(participants.map((person) => [normalize(person.email), person]));
      const previews = parsed.slice(1).map((cells, index): PreviewRow => {
        const email = (cells[emailIndex] ?? '').trim();
        const rawGovernorate = (cells[governorateIndex] ?? '').trim();
        const participant = participantsByEmail.get(normalize(email));
        const normalizedGovernorate = governorates.get(normalize(rawGovernorate));
        let error: string | undefined;
        if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) error = isAr ? 'بريد إلكتروني غير صالح' : 'Invalid email';
        else if (counts.get(normalize(email))! > 1) error = isAr ? 'البريد مكرر في الملف' : 'Duplicate email in file';
        else if (!participant) error = isAr ? 'المشارك غير موجود في البوابة' : 'Participant not found in portal';
        else if (!rawGovernorate || !normalizedGovernorate) error = isAr ? 'المحافظة غير موجودة في جدول الجلسات' : 'Governorate not found in session list';
        return {
          line: index + 2,
          email,
          governorate: normalizedGovernorate?.canonical ?? rawGovernorate,
          current: participant?.governorate,
          error,
        };
      }).filter((row) => row.email || row.governorate);
      if (previews.length > 500) {
        setMessage(isAr ? 'يسمح بتحميل 500 مشارك كحد أقصى في كل مرة.' : 'You can import up to 500 participants at a time.');
        return;
      }
      setRows(previews);
      if (!previews.length) setMessage(isAr ? 'لا توجد صفوف مشاركين في الملف.' : 'No participant rows found in the file.');
    } catch {
      setMessage(isAr ? 'تعذّر قراءة ملف CSV. تحقق من الملف وحاول مجدداً.' : 'Could not read the CSV. Check the file and try again.');
    }
  };

  const applyAssignments = () => {
    mutation.mutate({ data: { assignments: validRows.map(({ email, governorate }) => ({ email, governorate })) } }, {
      onSuccess: (result) => {
        void queryClient.invalidateQueries({ queryKey: getListParticipantsQueryKey() });
        setMessage(isAr ? `تم تحديث ${result.updated} مشارك.` : `Updated ${result.updated} participant assignments.`);
        setRows([]);
        setFileName('');
      },
      onError: () => setMessage(isAr
        ? 'لم يتم حفظ أي صف. أعد تحميل قائمة المشاركين وتحقق من عناوين البريد والمحافظات.'
        : 'No rows were saved. Refresh the participant list and check the emails and governorates.'),
    });
  };

  return <section className="mb-6 rounded-2xl border border-border bg-card p-4 sm:p-5" data-testid="panel-bulk-governorate-import">
    <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-secondary text-primary"><FileSpreadsheet size={18} /></span>
        <div>
          <h3 className="text-sm font-semibold">{isAr ? 'تعيين المحافظات من ملف' : 'Assign governorates from a sheet'}</h3>
          <p className="mt-1 max-w-2xl text-xs leading-5 text-muted-foreground">
            {isAr
              ? 'نزّل القالب، أضف بريد كل مشارك ومحافظته، واحفظه بصيغة CSV. عناوين الأعمدة بالعربية أو الإنجليزية مقبولة. راجع المعاينة قبل الحفظ؛ لن يُحفظ أي صف إذا وُجد خطأ.'
              : 'Download the template, add each participant email and governorate, and save as CSV. English or Arabic headers are accepted. Review the preview before saving; any error prevents the whole batch from being applied.'}
          </p>
          <p className="mt-2 text-[10px] text-muted-foreground">
            {isAr ? 'المحافظات المتاحة: ' : 'Available governorates: '}
            {[...new Set([...governorates.values()].map((item) => item.label))].sort().join(isAr ? '، ' : ', ') || (isAr ? 'لا توجد جلسات' : 'No sessions yet')}
          </p>
        </div>
      </div>
      <button type="button" onClick={downloadTemplate} data-testid="button-download-governorate-template"
        className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg border border-border px-3 py-2 text-xs font-semibold hover:bg-secondary">
        <Download size={14} />{isAr ? 'تنزيل القالب' : 'Download template'}
      </button>
    </div>
    <div className="mt-4 flex flex-wrap items-center gap-3">
      <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground hover:opacity-90">
        <Upload size={14} />{isAr ? 'اختيار ملف CSV' : 'Choose CSV file'}
        <input type="file" accept=".csv,text/csv" className="sr-only" data-testid="input-governorate-csv" onChange={(event) => {
          const selected = event.target.files?.[0];
          void handleFile(selected);
          event.currentTarget.value = '';
        }} />
      </label>
      {fileName && <span className="text-xs text-muted-foreground" data-testid="text-governorate-file-name">{fileName}</span>}
      {message && <p role="status" className="text-xs text-muted-foreground" data-testid="status-governorate-import">{message}</p>}
    </div>
    {rows.length > 0 && <div className="mt-4">
      <p className="mb-2 text-xs font-semibold" role="status">
        {isAr ? `${validRows.length} جاهزة للحفظ، ${errorRows.length} بها أخطاء` : `${validRows.length} ready to save, ${errorRows.length} with errors`}
      </p>
      <div className="max-h-64 overflow-auto rounded-xl border border-border">
        <table className="w-full min-w-[560px] text-left text-xs">
          <thead className="sticky top-0 bg-secondary text-muted-foreground"><tr>
            <th className="px-3 py-2">{isAr ? 'البريد الإلكتروني' : 'Email'}</th>
            <th className="px-3 py-2">{isAr ? 'المحافظة الجديدة' : 'New governorate'}</th>
            <th className="px-3 py-2">{isAr ? 'المحافظة الحالية' : 'Current governorate'}</th>
            <th className="px-3 py-2">{isAr ? 'الحالة' : 'Status'}</th>
          </tr></thead>
          <tbody>{rows.map((row) => <tr key={`${row.line}-${row.email}`} className="border-t border-border" data-testid={`row-governorate-import-${row.line}`}>
            <td className="px-3 py-2">{row.email}</td>
            <td className="px-3 py-2">{governorates.get(normalize(row.governorate))?.label ?? row.governorate}</td>
            <td className="px-3 py-2">{row.current || (isAr ? 'غير معيّنة' : 'Unassigned')}</td>
            <td className={`px-3 py-2 ${row.error ? 'text-destructive' : 'text-emerald-700'}`}>{row.error || (isAr ? 'جاهز' : 'Ready')}</td>
          </tr>)}</tbody>
        </table>
      </div>
      <button type="button" onClick={applyAssignments} disabled={!validRows.length || errorRows.length > 0 || mutation.isPending}
        data-testid="button-apply-governorate-import"
        className="mt-3 inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-xs font-semibold text-primary-foreground disabled:cursor-not-allowed disabled:opacity-50">
        {mutation.isPending ? (isAr ? 'جارٍ الحفظ…' : 'Saving…') : (isAr ? `حفظ ${validRows.length} تعيين` : `Save ${validRows.length} assignments`)}
      </button>
    </div>}
  </section>;
}
