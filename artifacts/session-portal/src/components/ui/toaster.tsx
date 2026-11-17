import {
  Toast,
  ToastClose,
  ToastDescription,
  ToastProvider,
  ToastTitle,
  ToastViewport,
} from '@/components/ui/toast';
import { useToast } from '@/hooks/use-toast';
import { usePortalLanguage } from '@/hooks/use-portal-language';

export function Toaster() {
  const { toasts } = useToast();
  const language = usePortalLanguage();

  return (
    <ToastProvider>
      {toasts.map(function ({ id, title, description, action, ...props }) {
        return (
          <Toast key={id} {...props}>
            <div className="grid gap-1">
              {title && <ToastTitle>{title}</ToastTitle>}
              {description && (
                <ToastDescription>{description}</ToastDescription>
              )}
            </div>
            {action}
            <ToastClose aria-label={language === 'ar' ? 'إغلاق الإشعار' : 'Dismiss notification'} />
          </Toast>
        );
      })}
      <ToastViewport />
    </ToastProvider>
  );
}
