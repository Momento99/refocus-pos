'use client';

import { useEffect } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import getSupabase from '@/lib/supabaseClient';

export default function RequireShiftOpen() {
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    let cancelled = false;

    async function check() {
      const sessionId = sessionStorage.getItem('pos_session_id');

      // 1) Вообще нет session_id → сразу на логин
      if (!sessionId) {
        redirectToLogin();
        return;
      }

      // 2) Пробуем глянуть в user_sessions, но НЕ ломаем навигацию,
      //    если из-за RLS ничего не видим.
      try {
        const supabase = getSupabase();

        const { data, error } = await supabase
          .from('user_sessions')
          .select('id, ended_at')
          .eq('id', sessionId)
          .maybeSingle();

        if (cancelled) return;

        if (error) {
          console.warn(
            'RequireShiftOpen: ошибка/RLS при чтении user_sessions:',
            error,
          );
          // Ошибка доступа к таблице — просто живём дальше.
          return;
        }

        if (!data) {
          console.warn(
            'RequireShiftOpen: session не видна из браузера (RLS?). Оставляем как есть.',
          );
          // Сессия есть в sessionStorage, но SELECT её не видит — не выкидываем.
          return;
        }

        // 3) Сессия найдена, но уже закрыта → чистим и на логин
        if (data.ended_at) {
          sessionStorage.removeItem('pos_session_id');
          redirectToLogin();
        }
      } catch (e) {
        console.warn('RequireShiftOpen: исключение при проверке смены:', e);
        // Любая ошибка — не мешаем работе, просто лог в консоль.
      }
    }

    function redirectToLogin() {
      if (pathname.startsWith('/pos/login') || pathname === '/login') return;
      router.replace('/pos/login');
    }

    void check();

    return () => {
      cancelled = true;
    };
  }, [pathname, router]);

  return null;
}
