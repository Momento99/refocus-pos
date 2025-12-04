'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import getSupabase from '@/lib/supabaseClient';
import toast from 'react-hot-toast';
import { Shield, RefreshCw } from 'lucide-react';

type OpenRes = { session_id: number | null; error: string | null };

// ---- типизация глобалки для TS (не влияет на рантайм) ----
declare global {
  interface Window {
    posCloseShift?: () => Promise<{ penalty_total: number } | null>;
    system?: { getTerminal?: () => Promise<string>; shutdown?: () => Promise<void> };
  }
}

export default function PosLoginPage() {
  const supabase = getSupabase();
  const router = useRouter();

  const [login, setLogin] = useState(''); // логин сотрудника
  const [terminalCode, setTerminalCode] = useState<string>(''); // код терминала для отображения
  const [terminalId, setTerminalId] = useState<number | null>(null);
  const [pin, setPin] = useState(''); // PIN филиала
  const [loading, setLoading] = useState(false);

  // =========================
  // 1) Авто-определение терминала с устройства / из localStorage
  // =========================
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

  // =========================
  // 2) По коду → ищем id терминала (если код есть)
  // =========================
  useEffect(() => {
    if (!terminalCode) {
      setTerminalId(null);
      return;
    }

    (async () => {
      const { data, error } = await supabase
        .from('terminals')
        .select('id, branch_id, is_active, is_enabled')
        .eq('terminal_code', terminalCode)
        .maybeSingle();

      if (error || !data) {
        setTerminalId(null);
        console.error('Не удалось найти терминал по коду:', terminalCode, error);
        return;
      }
      if (!data.is_active || !data.is_enabled) {
        setTerminalId(null);
        toast.error('Этот терминал выключен или заблокирован.');
        return;
      }

      setTerminalId(data.id);
      localStorage.setItem('pos_terminal_code', terminalCode);
    })();
  }, [terminalCode, supabase]);

  // =========================
  // 3) Подбор терминала по ЛОГИНУ (через v_employee_logins)
  // =========================
  async function resolveTerminalForLogin(currentLogin: string): Promise<number | null> {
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
      console.error(empErr);
      toast.error('Сотрудник с таким логином не найден.');
      return null;
    }

    if (emp.is_active === false) {
      toast.error('Этот логин выключен.');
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
      .select('id, terminal_code, is_active, is_enabled')
      .eq('branch_id', branchId)
      .eq('is_active', true)
      .eq('is_enabled', true);

    if (termErr) {
      console.error(termErr);
      toast.error('Ошибка поиска терминала для этого логина.');
      return null;
    }

    if (!terms || terms.length === 0) {
      toast.error('Для филиала этого сотрудника нет активных терминалов.');
      return null;
    }

    let chosen = terms[0];

    if (terms.length > 1) {
      toast((t) => (
        <span>
          Найдено несколько терминалов филиала, выбран{' '}
          <b>{chosen.terminal_code}</b>.
        </span>
      ));
    }

    // фиксируем терминал в стейте и в localStorage
    setTerminalCode(chosen.terminal_code);
    setTerminalId(chosen.id);
    localStorage.setItem('pos_terminal_code', chosen.terminal_code);

    return chosen.id;
  }

  // =========================
  // 4) Логин (открытие смены)
  // =========================
  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();

    if (!login.trim()) {
      toast.error('Введите логин сотрудника.');
      return;
    }

    if (!pin.trim()) {
      toast.error('Введите PIN.');
      return;
    }

    setLoading(true);
    try {
      // ВСЕГДА подбираем терминал по логину
      const realTerminalId = await resolveTerminalForLogin(login);
      if (!realTerminalId) {
        setLoading(false);
        return;
      }

      const { data, error } = await supabase.rpc('fn_pos_open_by_branch', {
        p_pin: pin,
        p_terminal_id: realTerminalId,
      });

      if (error) throw error;
      const res = data as OpenRes;

      if (res?.error && res.error !== 'already_open') {
        if (res.error === 'invalid_pin') toast.error('Неверный PIN.');
        else if (res.error === 'pin_not_set')
          toast.error('Для филиала не задан PIN.');
        else if (res.error === 'terminal_not_found')
          toast.error('Терминал не найден.');
        else if (res.error === 'terminal_inactive')
          toast.error('Терминал выключен.');
        else toast.error(res.error);
        return;
      }

      if (res?.session_id) {
        sessionStorage.setItem('pos_session_id', String(res.session_id));
      }
      router.replace('/new-order');
    } catch (err: any) {
      const msg = String(err?.message || err || '');
      if (msg.includes('schema cache')) {
        toast.error(
          "API ещё не видит новую сигнатуру. Выполни: NOTIFY pgrst, 'reload schema';",
        );
      } else {
        toast.error('Ошибка входа');
      }
      console.error(err);
    } finally {
      setLoading(false);
    }
  }

  // =========================
  // 5) Глобальный хелпер: закрыть смену и выключить аппарат
  // =========================
  useEffect(() => {
    async function closeShiftAndShutdown() {
      const raw = sessionStorage.getItem('pos_session_id');
      const sessionId = raw ? Number(raw) : 0;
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
          // на вебе / без Electron — просто молча игнорируем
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

  // =========================
  // 6) UI
  // =========================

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
          {/* ЛОГИН */}
          <div>
            <div className="mb-1 text-sm text-slate-600">Логин сотрудника</div>
            <input
              value={login}
              onChange={(e) => setLogin(e.currentTarget.value)}
              placeholder="например, gulzat"
              autoComplete="username"
              className="w-full rounded-xl border border-slate-300 bg-white/85 px-3.5 py-2.5 outline-none focus:ring-2 focus:ring-sky-200"
            />
            <div className="mt-1 text-xs text-slate-400">
              Логин берём из v_employee_logins.
            </div>
          </div>

          {/* Терминал (read-only) */}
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
                      toast.error('Не удалось запросить код терминала у устройства.');
                    }
                  })();
                }}
              >
                <RefreshCw className="h-4 w-4" />
                Обновить
              </button>
            </div>
            {!terminalId && (
              <div className="mt-1 text-xs text-amber-600">
                Терминал не определён. При входе подберём его по логину.
              </div>
            )}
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
            <div className="mt-1 text-xs text-slate-400">
              Пока используется общий PIN филиала (по fn_pos_open_by_branch).
            </div>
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
