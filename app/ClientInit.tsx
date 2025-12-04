'use client';

import { useEffect } from 'react';
import getSupabase from '@/lib/supabaseClient';

export default function ClientInit() {
  useEffect(() => {
    // делаем клиент доступным в DevTools: window.__sb
    if (!(window as any).__sb) {
      (window as any).__sb = getSupabase();
    }
  }, []);

  return null;
}
