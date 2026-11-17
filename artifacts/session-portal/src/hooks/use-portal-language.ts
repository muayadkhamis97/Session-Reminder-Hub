import { useEffect, useState } from 'react';

export type PortalLanguage = 'en' | 'ar';

function readPortalLanguage(): PortalLanguage {
  return typeof window !== 'undefined' &&
    window.localStorage.getItem('portal-language') === 'ar'
    ? 'ar'
    : 'en';
}

export function usePortalLanguage(): PortalLanguage {
  const [language, setLanguage] = useState<PortalLanguage>(readPortalLanguage);

  useEffect(() => {
    const syncLanguage = () => setLanguage(readPortalLanguage());
    window.addEventListener('portal-language-change', syncLanguage);
    window.addEventListener('storage', syncLanguage);
    return () => {
      window.removeEventListener('portal-language-change', syncLanguage);
      window.removeEventListener('storage', syncLanguage);
    };
  }, []);

  return language;
}
