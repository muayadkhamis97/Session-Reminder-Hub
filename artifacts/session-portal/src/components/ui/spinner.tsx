import { cn } from '@/lib/utils';
import { Loader2Icon } from 'lucide-react';
import { usePortalLanguage } from '@/hooks/use-portal-language';

function Spinner({ className, ...props }: React.ComponentProps<'svg'>) {
  const language = usePortalLanguage();
  return (
    <Loader2Icon
      role="status"
      aria-label={language === 'ar' ? 'جارٍ التحميل' : 'Loading'}
      className={cn('size-4 animate-spin', className)}
      {...props}
    />
  );
}

export { Spinner };
