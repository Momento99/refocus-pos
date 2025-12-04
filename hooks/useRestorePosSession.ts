'use client';

import { useEffect, useRef } from 'react';
import getSupabase from '@/lib/supabaseClient';

type Opts = { terminalCode?: string; login?: string | null };

export function useRestorePosSession(opts?: Opts) {
  const ran = useRef(false);

  useEffect(() => {
    if (ran.current) return;         // защита от двойного вызова в StrictMode
    ran.current = true;
    if (typeof window === 'undefined') return;

    // если уже есть session_id — ничего не делаем
    const sid = sessionStorage.getItem('pos_session_id');
    if (sid) return;

    const supabase = getSupabase();

    // терминал берём из аргумента или из localStorage
    const t =
      opts?.terminalCode ||
      localStorage.getItem('pos_terminal_code') ||
      localStorage.getItem('terminal_code');

    if (!t) return;

    supabase
      .rpc('get_active_session_id', {
        p_terminal_code: t,
        p_login: opts?.login ?? null,
      })
      .then(({ data, error }) => {
        if (error) {
          console.error('get_active_session_id error', error);
          return;
        }
        const row = Array.isArray(data) ? data[0] : data;
        const existing = row?.session_id;
        if (!existing) return;

        try {
          sessionStorage.setItem('pos_session_id', String(existing));
          document.cookie = `pos_session_id=${existing}; Path=/; Max-Age=${60 * 60 * 12}; SameSite=Lax`;
          document.cookie = `pos_terminal_code=${encodeURIComponent(
            t
          )}; Path=/; Max-Age=${60 * 60 * 24 * 365}; SameSite=Lax`;
        } catch {}
      });
  }, [opts?.terminalCode, opts?.login]);
}
