'use client';

import { useEffect, useState } from 'react';
import { useRouter, usePathname } from 'next/navigation';

export function getPosSessionId(): number | null {
  if (typeof window === 'undefined') return null;
  const raw = sessionStorage.getItem('pos_session_id');
  return raw ? Number(raw) : null;
}

export function usePosSessionGuard() {
  const router = useRouter();
  const pathname = usePathname();
  const [sessionId, setSessionId] = useState<number | null>(null);

  useEffect(() => {
    const sid = getPosSessionId();
    setSessionId(sid);
    // Разрешаем только /pos/login без сессии
    if (!sid && pathname !== '/pos/login') {
      router.replace('/pos/login');
    }
  }, [router, pathname]);

  return sessionId;
}
