'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import getSupabase from '@/lib/supabaseClient';
import toast from 'react-hot-toast';
import { Shield, RefreshCw } from 'lucide-react';

// ---- глобалка для Electron ----
declare global {
  interface Window {
    posCloseShift?: () => Promise<{ penalty_total: number } | null>;
    system?: {
      getTerminal?: () => Promise<string>;
      shutdown?: () => Promise<void>;
    };
  }
}

type OpenRes = {
  session_id: string | null;
  error: string | null;
};

export default function PosLoginPage() {
  const supabase = getSupabase();
  const router = useRouter();

  const [login, setLogin] = useState(''); // логин сотрудника
  const [pin, setPin] = useState(''); // PIN филиала
  const [terminalCode, setTerminalCode] = useState(''); // код терминала (SK-01 / KB-01)
  const [terminalId, setTerminalId] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);

  /* =========================
   * 1) Автоопределение терминала (Electron / localStorage)
   * ========================= */
  useEffect(() => {
    (async () => {
      try {
        const codeFromDevice: string | undefined =
          (window as any).system?.getTerminal
            ? await (window as any).system.getTerminal()
            : undefined;

        const fromStorage = localStorage.getItem('pos_terminal_code') || '';

        const code = codeFromDevice || fromStorage || '';

        if (code) {
          setTerminalCode(code);
        } else {
          setTerminalCode('');
        }
      } catch {
        setTerminalCode('');
      }
    })();
  }, []);

  /* =========================
   * 2) По коду → ищем id терминала (для отображения / тех-режима)
   * ========================= */
  useEffect(() => {
    if (!terminalCode) {
      setTerminalId(null);
      return;
    }

    (async () => {
      const { data, error } = await supabase
        .from('terminals')
        .select('id, is_active, is_enabled')
        .eq('terminal_code', terminalCode)
        .maybeSingle();

      if (error || !data) {
        console.warn('Не найден терминал по коду:', terminalCode, error);
        setTerminalId(null);
        return;
      }

      if (data.is_active === false || data.is_enabled === false) {
        console.warn('Терминал неактивен или выключен:', terminalCode);
        setTerminalId(null);
        return;
      }

      setTerminalId(data.id);
      localStorage.setItem('pos_terminal_code', terminalCode);
    })();
  }, [terminalCode, supabase]);

  /* =========================
   * 3) Подбор терминала по ЛОГИНУ (через v_employee_logins)
   *    Здесь мы определяем филиал сотрудника и активный терминал ЭТОГО филиала.
   * ========================= */
  async function resolveTerminalForLogin(
    currentLogin: string,
  ): Promise<number | null> {
    const trimmed = currentLogin.trim();

    if (!trimmed) {
      toast.error('Введите логин сотрудника.');
      return null;
    }

    // 3.1. Ищем логин во вьюхе v_employee_logins
    const { data: emp, error: empErr } = await supabase
      .from('v_employee_logins')
      .select('employee_id, branch_id, is_active')
      .eq('login', trimmed)
      .maybeSingle();

    if (empErr || !emp) {
      console.error('Ошибка/нет логина в v_employee_logins:', empErr);
      toast.error('Сотрудник с таким логином не найден.');
      return null;
    }

    if (emp.is_active === false) {
      toast.error('Этот логин отключён.');
      return null;
    }

    const branchId = emp.branch_id;
    if (!branchId) {
      toast.error('У этого логина не указан филиал (branch_id).');
      return null;
    }

    // 3.2. Ищем активные терминалы этого филиала
    const { data: terms, error: termErr } = await supabase
      .from('terminals')
      .select('id, terminal_code, is_active, is_enabled, branch_id')
      .eq('branch_id', branchId)
      .eq('is_active', true)
      .eq('is_enabled', true);

    if (termErr) {
      console.error('Ошибка поиска терминала для логина:', termErr);
      toast.error('Ошибка поиска терминала для этого логина.');
      return null;
    }

    if (!terms || terms.length === 0) {
      toast.error('Для филиала этого сотрудника нет активных терминалов.');
      return null;
    }

    // Если несколько — берём первый и честно предупреждаем.
    const chosen = terms[0];

    if (terms.length > 1) {
      toast((t) => (
        <span>
          Найдено несколько терминалов филиала, выбран{' '}
          <b>{chosen.terminal_code}</b>.
        </span>
      ));
    }

    // Обновляем UI / localStorage под выбранный терминал
    setTerminalCode(chosen.terminal_code);
    setTerminalId(chosen.id);
    localStorage.setItem('pos_terminal_code', chosen.terminal_code);

    return chosen.id;
  }

  /* =========================
   * 4) Логин: вызов fn_pos_open_by_branch
   *    Филиал определяется по логину → терминал по филиалу → RPC.
   * ========================= */
  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();

    const trimmedLogin = login.trim();
    const trimmedPin = pin.trim();

    if (!trimmedLogin) {
      toast.error('Введите логин сотрудника.');
      return;
    }
    if (trimmedPin.length < 4) {
      toast.error('Введите PIN (4 цифры).');
      return;
    }

    setLoading(true);
    try {
      // 4.1. Сначала по логину находим филиал и терминал этого филиала
      const resolvedTerminalId = await resolveTerminalForLogin(trimmedLogin);
      if (!resolvedTerminalId) {
        // Ошибки уже показали: просто выходим, finally снимет loading
        return;
      }

      // 4.2. Открываем смену через RPC
      const { data, error } = await supabase.rpc('fn_pos_open_by_branch', {
        p_login: trimmedLogin,
        p_pin: trimmedPin,
        p_terminal_id: resolvedTerminalId,
      });

      if (error) {
        console.error('RPC fn_pos_open_by_branch error:', error);
        toast.error('Ошибка входа (fn_pos_open_by_branch).');
        return;
      }

      const res = data as OpenRes | null;

      if (!res) {
        toast.error('Пустой ответ от fn_pos_open_by_branch.');
        return;
      }

      // Обрабатываем коды ошибок из функции
      if (res.error && res.error !== 'already_open') {
        switch (res.error) {
          case 'employee_not_found':
            toast.error('Сотрудник с таким логином не найден.');
            break;
          case 'login_inactive':
            toast.error('Этот логин отключён.');
            break;
          case 'branch_not_found':
            toast.error('Филиал для этого сотрудника не найден.');
            break;
          case 'branch_inactive':
            toast.error('Этот филиал выключен.');
            break;
          case 'invalid_pin':
            toast.error('Неверный PIN филиала.');
            break;
          case 'terminal_not_found':
            toast.error('Терминал не найден или не принадлежит этому филиалу.');
            break;
          case 'terminal_inactive':
            toast.error('Терминал выключен или заблокирован.');
            break;
          default:
            toast.error(res.error);
        }
        return;
      }

      // Вариант "already_open" тоже ок — переиспользуем сессию
      if (res.session_id) {
        // Храним именно UUID из user_sessions.id
        sessionStorage.setItem('pos_session_id', String(res.session_id));
      } else {
        sessionStorage.removeItem('pos_session_id');
      }

      router.replace('/new-order');
    } catch (err: any) {
      console.error('Ошибка при входе в кассу:', err);
      toast.error('Ошибка входа. Попробуйте ещё раз.');
    } finally {
      setLoading(false);
    }
  }

  /* =========================
   * 5) Глобальный helper для закрытия смены
   * ========================= */
  useEffect(() => {
    async function closeShiftAndShutdown() {
      const raw = sessionStorage.getItem('pos_session_id');
      const sessionId = raw || null;

      if (!sessionId) {
        toast.error('Смена не активна.');
        return null;
      }

      try {
        const { data, error } = await supabase.rpc('fn_logout_and_close', {
          p_session_id: sessionId,
          p_reason: 'user',
        } as any);

        if (error) throw error;

        sessionStorage.removeItem('pos_session_id');

        const row = Array.isArray(data) ? data[0] : (data as any);
        const penalty = Number(row?.penalty_total ?? 0);

        toast.success(
          `Смена закрыта. Штраф: ${new Intl.NumberFormat('ru-RU').format(
            penalty,
          )} сом`,
        );

        try {
          await window.system?.shutdown?.();
        } catch {
          // на вебе просто игнор
        }

        return { penalty_total: penalty };
      } catch (e: any) {
        console.error(e);
        toast.error(e?.message || 'Не удалось закрыть смену');
        return null;
      }
    }

    window.posCloseShift = closeShiftAndShutdown;
    return () => {
      delete window.posCloseShift;
    };
  }, [supabase]);

  /* =========================
   * 6) UI
   * ========================= */
  return (
    <div className="min-h-[100dvh] grid place-items-center bg-[radial-gradient(ellipse_at_top,rgba(59,130,246,.12),transparent_60%)]">
      <div className="w-full max-w-md rounded-2xl border border-white/60 bg-white/90 backdrop-blur-xl shadow-[0_16px_48px_rgba(31,38,135,0.16)] p-6">
        <div className="mb-4 flex items-center gap-3">
          <div className="grid h-10 w-10 place-items-center rounded-xl bg-indigo-600 text-white shadow">
            <Shield className="h-5 w-5" />
          </div>
          <div>
            <div className="text-xl font-semibold bg-gradient-to-r from-sky-600 to-indigo-600 bg-clip-text text-transparent">
              Вход в кассу
            </div>
            <div className="text-xs text-slate-500">
              Логин + PIN · окно 08:45–18:30
            </div>
          </div>
        </div>

        <form onSubmit={handleLogin} className="space-y-4">
          {/* Логин */}
          <div>
            <div className="mb-1 text-sm text-slate-600">Логин сотрудника</div>
            <input
              value={login}
              onChange={(e) => setLogin(e.currentTarget.value)}
              placeholder="например, gulzat"
              autoComplete="username"
              className="w-full rounded-xl border border-slate-300 bg-white/85 px-3.5 py-2.5 outline-none focus:ring-2 focus:ring-sky-200"
            />
          </div>

          {/* Терминал (read-only + кнопка обновить) */}
          <div>
            <div className="mb-1 text-sm text-slate-600">Терминал</div>
            <div className="flex gap-2">
              <input
                className="w-full rounded-xl border border-slate-300 bg-white/85 px-3.5 py-2.5 outline-none focus:ring-2 focus:ring-sky-200"
                value={terminalCode || '— не определён —'}
                readOnly
              />
              <button
                type="button"
                className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white/85 px-3.5 py-2.5 text-[14px] hover:bg-white"
                onClick={() => {
                  (async () => {
                    try {
                      const code: string | undefined =
                        (window as any).system?.getTerminal
                          ? await (window as any).system.getTerminal()
                          : undefined;
                      if (code) {
                        setTerminalCode(code);
                      } else {
                        toast.error('Устройство не вернуло код терминала.');
                      }
                    } catch {
                      toast.error(
                        'Не удалось запросить код терминала у устройства.',
                      );
                    }
                  })();
                }}
              >
                <RefreshCw className="h-4 w-4" />
                Обновить
              </button>
            </div>
          </div>

          {/* PIN */}
          <div>
            <div className="mb-1 text-sm text-slate-600">PIN (4 цифры)</div>
            <input
              inputMode="numeric"
              autoComplete="one-time-code"
              value={pin}
              onChange={(e) =>
                setPin(e.currentTarget.value.replace(/[^\d]/g, ''))
              }
              placeholder="Введите PIN филиала"
              className="w-full rounded-xl border border-slate-300 bg-white/85 px-3.5 py-2.5 outline-none focus:ring-2 focus:ring-sky-200"
            />
          </div>

          <button
            type="submit"
            disabled={loading || pin.length < 4 || !login.trim()}
            className="w-full rounded-xl py-3 text-white disabled:opacity-50
                       bg-gradient-to-r from-sky-600 to-indigo-600 hover:from-sky-500 hover:to-indigo-500"
          >
            {loading ? 'Открываем…' : 'Войти и открыть смену'}
          </button>
        </form>

        <div className="mt-4 text-center text-xs text-slate-500">
          После входа вы будете перенаправлены на «Новый заказ».
        </div>
      </div>
    </div>
  );
}
