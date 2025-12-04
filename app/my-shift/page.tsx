// app/my-shift/page.tsx
'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import getSupabase from '@/lib/supabaseClient';
import TopNav from '@/components/pos/TopNav';
import {
  Loader2, RefreshCcw, Power, CheckCircle2, XCircle, Terminal as TerminalIcon,
  User2, Circle, Clock, Banknote, TrendingUp, Gift, AlertTriangle,
  PiggyBank, Percent, Info, X
} from 'lucide-react';

/* ─────────── bridge typings ─────────── */
declare global {
  interface Window {
    system?: { shutdown?: () => Promise<any> };
    electron?: { invoke?: (channel: string, payload?: any) => Promise<any> };
    api?: { shutdown?: () => Promise<any> | any };
    ipcRenderer?: { invoke?: (channel: string, payload?: any) => Promise<any> };
    __allowExit?: boolean;
  }
}

/* ─────────── helpers ─────────── */

const TZ = 'Asia/Bishkek';
type TermStatus = { ok: boolean; text: string };

const sleep = (ms: number) => new Promise(res => setTimeout(res, ms));
function cx(...a: Array<string | false | null | undefined>) { return a.filter(Boolean).join(' '); }

function fmtTs(ts?: string | null) {
  if (!ts) return '—';
  const d = new Date(ts);
  try {
    const s = new Intl.DateTimeFormat('ru-RU', {
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hour12: false, timeZone: TZ,
    }).format(d);
    const [date, time] = s.replace(',', '').split(' ');
    const [dd, mm, yyyy] = date.split('.');
    return `${yyyy}-${mm}-${dd} ${time || '00:00'}`;
  } catch {
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    const hh = String(d.getHours()).padStart(2, '0');
    const mi = String(d.getMinutes()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd} ${hh}:${mi}`;
  }
}
function fmtInt(n: number | null | undefined) {
  const v = Number(n ?? 0);
  return new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 }).format(v);
}
const fmtMoney = fmtInt;
function fmtHoursHM(n: number | null | undefined) {
  const v = Math.max(0, Number(n ?? 0));
  const totalMin = Math.round(v * 60);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return `${h} ч ${String(m).padStart(2, '0')} м`;
}
function getErrText(e: any): string | undefined {
  if (!e || typeof e !== 'object') return undefined;
  return (e.message as string)
    || (e.error_description as string)
    || (e.hint as string)
    || (e.code ? `${e.code}` : undefined)
    || (Object.keys(e).length ? JSON.stringify(e) : undefined);
}
function todayLocal(): string {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  } catch {
    const d = new Date();
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  }
}
function monthRangeLocal(d = new Date()) {
  const d1 = new Date(d.getFullYear(), d.getMonth(), 1);
  const d2 = new Date(d.getFullYear(), d.getMonth() + 1, 1);
  const pad = (n: number) => String(n).padStart(2, '0');
  const toYYYYMMDD = (x: Date) => `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`;
  return { start: toYYYYMMDD(d1), end: toYYYYMMDD(d2) };
}

/* ─────────── helpers added: normalize RPC ─────────── */
function normalizeOpenRes(data: any): { session_id?: any; error?: string | null } | null {
  if (data == null) return null;
  const rec = Array.isArray(data) ? data[0] : data;
  if (rec == null) return null;
  if (typeof rec === 'string') {
    try { return JSON.parse(rec); } catch { return null; }
  }
  return rec;
}
function toNum(x: any): number | null {
  const n = Number(x);
  return Number.isFinite(n) && n > 0 ? n : null;
}
function withinWindowBishkek(d = new Date()) {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ,
    hour12: false,
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit'
  });
  const [date, time] = fmt.format(d).replace(',', '').split(' ');
  const [Y, M, D] = date.split('-').map(Number);
  const [h, m] = time.split(':').map(Number);
  const cur = new Date(Date.UTC(Y, M - 1, D, h, m));
  const open = new Date(Date.UTC(Y, M - 1, D, 8, 45));
  const close = new Date(Date.UTC(Y, M - 1, D, 18, 30));
  return cur >= open && cur <= close;
}

/* ─────────── types ─────────── */

type SessionRow = {
  session_id: number;
  employee_id: number;
  full_name: string;
  started_at: string | null;
  ended_at: string | null;
  status: string | null;
  branch_id?: number | null;
};

type PayrollRow = {
  employee_id: number;
  full_name: string;
  hours: number;
  hour_pay: number;
  turnover: number;
  bonus: number;
  penalties: number;
  social_fund_day: number;
  income_tax_day: number;
  plan_premium: number;
  net_day: number;
  branch_id: number;
  net_month?: number | null;
};

type PenaltyDetails = {
  day: string;
  branch_id: number;
  employee_id: number;
  late_minutes: number | null;
  late_tier: number | null;
  late_amount: number | null;
  early_minutes: number | null;
  early_tier?: number | null;
  early_amount: number | null;
  afk_episodes: number | null;
  afk_amount: number | null;
  penalty_total: number | null;
};

/* ─────────── page ─────────── */

export default function MyShiftPage() {
  const supabase = getSupabase();

  const [terminal, setTerminal] = useState<string>('');
  const [termStatus, setTermStatus] = useState<TermStatus>({ ok: false, text: '—' });

  const [login, setLogin] = useState('');
  const [pin, setPin] = useState('');

  const [loadingOpen, setLoadingOpen] = useState(false);
  const [loadingClose, setLoadingClose] = useState<number | null>(null);
  const [loadingRefresh, setLoadingRefresh] = useState(false);
  const [firstLoad, setFirstLoad] = useState(true);

  const [sessions, setSessions] = useState<SessionRow[]>([]);
  const [payroll, setPayroll] = useState<PayrollRow[]>([]);

  const [terminalBranchId, setTerminalBranchId] = useState<number | null>(null);
  const [netMonthByEmp, setNetMonthByEmp] = useState<Map<number, number>>(new Map());

  const [planCfg, setPlanCfg] = useState<{ target: number; bonusEach: number } | null>(null);
  const [branchTurnoverToday, setBranchTurnoverToday] = useState<number>(0);

  const [penaltyModal, setPenaltyModal] = useState<{ open: boolean; data: PenaltyDetails | null; empName?: string }>({ open: false, data: null });

  const lastActivityRef = useRef<number>(Date.now());
  const [canShutdown, setCanShutdown] = useState<boolean>(false);

  useEffect(() => {
    try {
      const ok =
        typeof window.system?.shutdown === 'function' ||
        !!window.electron?.invoke ||
        !!window.ipcRenderer?.invoke ||
        typeof window.api?.shutdown === 'function';
      setCanShutdown(ok);
    } catch { setCanShutdown(false); }
  }, []);

  /* ─────────── terminal ─────────── */

  useEffect(() => {
    const stored =
      localStorage.getItem('pos_terminal_code') ||
      localStorage.getItem('terminal_code') ||
      'SK-01';
    setTerminal(stored);
  }, []);

  useEffect(() => {
    if (!terminal) {
      setTermStatus({ ok: false, text: 'Укажи код терминала' });
      setTerminalBranchId(null);
      return;
    }
    (async () => {
      try {
        const { data } = await supabase
          .from('terminals')
          .select('is_enabled, is_active, branch_id')
          .eq('terminal_code', terminal)
          .maybeSingle();

        if (data && (data as any).is_enabled === true && (data as any).is_active !== false) {
          setTermStatus({ ok: true, text: 'Активен' });
          setTerminalBranchId((data as any).branch_id ?? null);
        } else {
          setTermStatus({ ok: false, text: 'Выключен или не найден' });
          setTerminalBranchId(null);
        }
      } catch {
        setTermStatus({ ok: false, text: 'Ошибка проверки' });
        setTerminalBranchId(null);
      }
    })();
  }, [terminal, supabase]);

  /* ─────────── data loaders ─────────── */

  async function fetchToday(): Promise<{ s: SessionRow[]; p: PayrollRow[] }> {
    let s: SessionRow[] = [];
    let p: PayrollRow[] = [];

    // сегодняшние сессии
    try {
      const r = await supabase.rpc('app_myshift_today_sessions_v3', { p_terminal_code: terminal });
      if (!r.error && Array.isArray(r.data)) s = r.data as SessionRow[];
    } catch { }

    // базовая зарплата (старый RPC)
    try {
      const r = await supabase.rpc('app_myshift_payroll_today', { p_terminal_code: terminal });
      if (!r.error && Array.isArray(r.data)) {
        p = (r.data as any[]).map(row => ({
          employee_id: Number(row.employee_id),
          full_name: String(row.full_name ?? ''),
          hours: Number(row.hours || 0),
          hour_pay: Number(row.hour_pay || 0),
          turnover: Number(row.employee_turnover || 0),
          bonus: Number(row.bonus || 0),
          penalties: Number(row.penalties || 0),
          social_fund_day: Number(row.social_fund_day || 0),
          income_tax_day: Number(row.income_tax_day || 0),
          plan_premium: Number(row.plan_premium || 0),
          net_day: Number(row.net_day || 0),
          branch_id: Number(row.branch_id || 0),
        }));
      }
    } catch { }

    // фактические деньги из платежей
    try {
      const { data: pv } = await supabase
        .from('v_payroll_today_from_payments')
        .select('employee_id, turnover_today_from_payments, bonus_today_from_payments');

      if (Array.isArray(pv) && pv.length) {
        const byEmp = new Map<number, { t: number; b: number }>();
        for (const r of pv) {
          const eid = Number((r as any).employee_id);
          const t = Number((r as any).turnover_today_from_payments || 0);
          const b = Number((r as any).bonus_today_from_payments || 0);
          byEmp.set(eid, { t, b });
        }
        p = p.map(row => {
          const m = byEmp.get(row.employee_id);
          return m ? { ...row, turnover: m.t, bonus: m.b } : row;
        });
      }
    } catch { }

    // Часы/почасовка — из v_hours_today_bounded, фильтруем по филиалу
    try {
      let hvQuery = supabase
        .from('v_hours_today_bounded')
        .select('employee_id, hours_bounded_today, hour_pay_bounded_today, branch_id');

      if (terminalBranchId) hvQuery = hvQuery.eq('branch_id', terminalBranchId);

      const { data: hv } = await hvQuery;

      if (Array.isArray(hv) && hv.length) {
        const byEmp = new Map<number, { h: number; pay: number }>();
        for (const r of hv) {
          byEmp.set(Number((r as any).employee_id), {
            h: Number((r as any).hours_bounded_today || 0),
            pay: Number((r as any).hour_pay_bounded_today || 0),
          });
        }
        p = p.map(row => {
          const m = byEmp.get(row.employee_id);
          return m ? { ...row, hours: m.h, hour_pay: m.pay } : row;
        });
      }
    } catch { }

    // Штрафы на сегодня — берём из v_payroll_daily_fixed,
    // чтобы цифра совпадала с месячным отчётом
    try {
      const today = todayLocal();

      let dq = supabase
        .from('v_payroll_daily_fixed')
        .select('employee_id, branch_id, day, penalties')
        .eq('day', today);

      if (terminalBranchId) {
        dq = dq.eq('branch_id', terminalBranchId);
      }

      const { data: df } = await dq;

      if (Array.isArray(df) && df.length) {
        const byEmp = new Map<number, number>();

        for (const r of df as any[]) {
          const eid = Number(r.employee_id);
          const pen = Number(r.penalties || 0);
          byEmp.set(eid, pen);
        }

        p = p.map(row => {
          const pen = byEmp.get(row.employee_id);
          return pen != null ? { ...row, penalties: pen } : row;
        });
      }
    } catch {
      // не роняем экран, если вьюха временно отвалилась
    }

    // Пересчёт net_day локально (уже с обновлёнными penalties)
    p = p.map(row => ({
      ...row,
      net_day: Math.round(
        (row.hour_pay || 0)
        + (row.bonus || 0)
        - (row.penalties || 0)
        - (row.social_fund_day || 0)
        - (row.income_tax_day || 0)
        + (row.plan_premium || 0)
      ),
    }));

    return { s, p };
  }

  // MTD-нетто (для «За месяц» на карточке)
  async function fetchMonthNet(branchIdHint?: number | null): Promise<Map<number, number>> {
    const map = new Map<number, number>();
    const { start, end } = monthRangeLocal();

    try {
      const q1 = supabase
        .from('v_payroll_daily_fixed')
        .select('employee_id, branch_id, day, net_day')
        .gte('day', start).lt('day', end);
      const d1 = branchIdHint ? q1.eq('branch_id', branchIdHint) : q1;
      const { data: days } = await d1;
      for (const r of (days || [])) {
        const eid = Number((r as any).employee_id);
        const prev = map.get(eid) ?? 0;
        const add = Math.round(Number((r as any).net_day || 0));
        map.set(eid, prev + add);
      }
    } catch { }

    try {
      const q2 = supabase
        .from('v_payroll_adjustments_monthly')
        .select('employee_id, branch_id, month, adjustments_sum')
        .eq('month', start);
      const d2 = branchIdHint ? q2.eq('branch_id', branchIdHint) : q2;
      const { data: adj } = await d2;
      for (const r of (adj || [])) {
        const eid = Number((r as any).employee_id);
        const prev = map.get(eid) ?? 0;
        const add = Math.round(Number((r as any).adjustments_sum || 0));
        map.set(eid, prev + add);
      }
    } catch { }

    return map;
  }

  // план и суточный оборот филиала
  async function fetchPlanAndBranchTurnover(branchIdHint?: number | null) {
    try {
      const { data: cfgRow } = await supabase
        .from('payroll_config')
        .select('daily_turnover_target, daily_bonus_each')
        .limit(1)
        .maybeSingle();
      if (cfgRow) {
        setPlanCfg({
          target: Number((cfgRow as any).daily_turnover_target || 0),
          bonusEach: Number((cfgRow as any).daily_bonus_each || 0),
        });
      }
    } catch { }

    const today = todayLocal();
    const bId = branchIdHint ?? terminalBranchId ?? null;
    if (!bId) { setBranchTurnoverToday(0); return; }

    try {
      const { data: bt } = await supabase
        .from('v_branch_turnover_daily')
        .select('turnover')
        .eq('branch_id', bId)
        .eq('day', today)
        .maybeSingle();
      setBranchTurnoverToday(Number((bt as any)?.turnover || 0));
    } catch { setBranchTurnoverToday(0); }
  }

  const refresh = async () => {
    if (!terminal) return toast.error('Укажи код терминала');

    try {
      setLoadingRefresh(true);

      // 0) Перед загрузкой данных пересчитываем штрафы
      try {
        await supabase.rpc('fn_touch_penalties_for_terminal_today', {
          p_terminal_code: terminal,
        });
      } catch (e) {
        // не роняем UI, просто лог в консоль
        console.warn('fn_touch_penalties_for_terminal_today failed:', e);
      }

      // 1) Тянем сессии и зарплату
      const { s, p } = await fetchToday();
      setSessions(s);
      setPayroll(p);

      // 2) «За месяц»
      const branchId = terminalBranchId ?? (p[0]?.branch_id ?? null);
      const monthMap = await fetchMonthNet(branchId);
      setNetMonthByEmp(monthMap);

      // 3) План и оборот филиала
      await fetchPlanAndBranchTurnover(branchId);
    } catch (e: any) {
      console.error('refresh fail:', e);
      toast.error(getErrText(e) || 'Ошибка загрузки');
    } finally {
      setLoadingRefresh(false);
      setFirstLoad(false);
    }
  };

  useEffect(() => { if (terminal) refresh(); /* eslint-disable-next-line */ }, [terminal]);

  useEffect(() => {
    if (!terminal) return;
    const id = setInterval(() => { if (!loadingRefresh) refresh(); }, 45000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [terminal, loadingRefresh]);

  /* ─────────── open/close shift ─────────── */

  const openShift = async () => {
    if (!terminal) return toast.error('Укажи терминал');
    if (!termStatus.ok) return toast.error('Терминал выключен или не найден');

    // окно по времени
    if (!withinWindowBishkek()) {
      toast.error('Окно смен: 08:45–18:30 (Asia/Bishkek)');
      return;
    }

    const loginNorm = login.trim().toLowerCase();
    const pin4 = pin.replace(/[^\d]/g, '').slice(0, 4);

    if (!loginNorm || !/^\d{4}$/.test(pin4)) {
      return toast.error('Логин и PIN (4 цифры) обязательны');
    }

    setLoadingOpen(true);

    // стабильный И ВАЛИДНЫЙ client_uuid для этого терминала
    const clientUuid = (() => {
      try {
        const k = 'pos_client_uuid';
        let v = localStorage.getItem(k);

        const isValidUuid = (s: string | null): boolean =>
          !!s &&
          /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);

        // если в localStorage старый мусор — генерим новый uuid
        if (!isValidUuid(v)) {
          if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
            v = crypto.randomUUID();
          } else {
            const t = Date.now().toString(16).padStart(12, '0').slice(-12);
            v = `00000000-0000-0000-0000-${t}`;
          }
          localStorage.setItem(k, v);
        }

        return v as string;
      } catch {
        const t = Date.now().toString(16).padStart(12, '0').slice(-12);
        return `00000000-0000-0000-0000-${t}`;
      }
    })();

    try {
      // 1) Открываем/переоткрываем смену в БД
      const { data, error } = await supabase.rpc(
        'open_employee_session_login_pin_v2',
        {
          p_login: loginNorm,
          p_pin: pin4,
          p_terminal_code: terminal,
          p_opened_at: new Date().toISOString(),
          p_client_uuid: clientUuid,
        }
      );

      if (error && !data) {
        console.error('openShift rpc error:', error);
        toast.error(getErrText(error) || 'Ошибка открытия смены');
        return;
      }

      // нормализуем ответ функции
      const row = normalizeOpenRes(data);
      const code = row?.error || null;

      // сразу пробуем взять session_id НАПРЯМУЮ из функции
      let sid: number | null = toNum(row?.session_id);

      // маппинг ошибок
      if (code === 'login_not_found') {
        toast.error('Логин не найден');
        return;
      }
      if (code === 'wrong_pin' || code === 'invalid_pin') {
        toast.error('Неверный PIN');
        return;
      }
      if (
        code === 'terminal_not_found' ||
        code === 'terminal_inactive' ||
        code === 'terminal_inactive_or_missing'
      ) {
        toast.error('Терминал выключен или не найден');
        return;
      }

      // 2) Если вдруг код говорит "already_open", но id нет — добираем из v_attendance_live как запасной вариант
      if (!sid && code === 'already_open') {
        try {
          const { data: live, error: liveErr } = await supabase
            .from('v_attendance_live')
            .select('session_id')
            .eq('login', loginNorm)
            .eq('status', 'active')
            .order('session_id', { ascending: false })
            .limit(1)
            .maybeSingle();

          if (!liveErr) {
            sid = toNum((live as any)?.session_id);
          }
        } catch {
          // тихо, ниже обработаем отсутствие sid
        }
      }

      // 3) Если до сих пор нет session_id — считаем это ошибкой
      if (!sid) {
        toast.error('Сервер не вернул номер смены');
        return;
      }

      // 4) Всё ок: сохраняем session_id как текущую смену
      try {
        sessionStorage.setItem('pos_session_id', String(sid));
        document.cookie = `pos_session_id=${sid}; Path=/; Max-Age=${
          60 * 60 * 12
        }; SameSite=Lax`;
        document.cookie = `pos_terminal_code=${encodeURIComponent(
          terminal
        )}; Path=/; Max-Age=${60 * 60 * 24 * 365}; SameSite=Lax`;
        localStorage.setItem('pos_terminal_code', terminal);
      } catch {
        // не критично
      }

      setPin('');
      setLogin('');
      toast.success(`Смена открыта (ID ${sid})`);

      await refresh(); // подтянуть карточки
    } catch (e: any) {
      console.error('openShift fail:', e);
      toast.error(getErrText(e) || 'Не удалось открыть смену');
    } finally {
      setLoadingOpen(false);
    }
  };

  const closeShift = async (sessionId: number) => {
    if (!window.confirm('Закрыть смену?')) return;
    setLoadingClose(sessionId);
    try {
      const r1 = await supabase.rpc('fn_close_session_v2', {
        p_session_id: sessionId,
        p_reason: 'ui',
      });

      const data: any = r1?.data;
      const err = r1?.error;
      if (err) throw new Error(err.message || JSON.stringify(err) || 'RPC error');
      if (data && data.ok === false) throw new Error(data.msg || 'Смена уже закрыта или не найдена');

      const msg = (data?.msg as string) || '';
      if (/уже закрыта/i.test(msg)) {
        toast('Смена уже была закрыта');
      } else {
        toast.success('Смена закрыта');
      }

      for (let i = 0; i < 10; i++) {
        const { data: row, error } = await supabase
          .from('attendance_sessions')
          .select('id, ended_at')
          .eq('id', sessionId)
          .maybeSingle();
        if (error) break;
        if (!row || row?.ended_at) break;
        await sleep(250);
      }
      await refresh();
    } catch (e: any) {
      console.error('closeShift fail:', e);
      toast.error(getErrText(e) || 'Не удалось закрыть смену');
    } finally {
      setLoadingClose(null);
    }
  };

  /** Закрытие текущей смены перед выключением терминала */
  const closeActiveSessionsBeforeShutdown = async () => {
    if (typeof window === 'undefined') return;
    try {
      const raw = window.sessionStorage.getItem('pos_session_id');
      const sid = raw ? Number(raw) : 0;
      if (!sid || !Number.isFinite(sid)) return;

      const { data, error } = await supabase.rpc('fn_close_session_v2', {
        p_session_id: sid,
        p_reason: 'terminal_shutdown',
      });

      if (error) {
        const msg = getErrText(error) || '';
        if (!/уже закрыта/i.test(msg) && !/already/i.test(msg)) {
          console.error('close on shutdown error:', error);
        }
      } else if (data && data.ok === false) {
        const msg = (data.msg as string) || '';
        if (!/уже закрыта/i.test(msg)) {
          console.error('close on shutdown data error:', data);
        }
      }

      try {
        window.sessionStorage.removeItem('pos_session_id');
      } catch { /* ignore */ }
    } catch (e) {
      console.error('closeActiveSessionsBeforeShutdown fail:', e);
    }
  };

  /* ─────────── AFK heartbeat ─────────── */

  useEffect(() => {
    const bump = () => { lastActivityRef.current = Date.now(); };
    window.addEventListener('mousemove', bump);
    window.addEventListener('keydown', bump);
    window.addEventListener('click', bump);
    window.addEventListener('touchstart', bump);

    const t = setInterval(async () => {
      const sid = Number(sessionStorage.getItem('pos_session_id') || 0);
      if (!sid) return;

      const me = sessions.find(x => x.session_id === sid && !x.ended_at);
      if (!me) return;

      try {
        await supabase.from('activity_pings').insert({
          session_id: sid,
          employee_id: me.employee_id,
          branch_id: me.branch_id ?? terminalBranchId,
          at: new Date().toISOString(),
          active: lastActivityRef.current > Date.now() - 60_000 ? true : false
        });
      } catch { /* silent */ }
    }, 60_000);

    return () => {
      clearInterval(t);
      window.removeEventListener('mousemove', bump);
      window.removeEventListener('keydown', bump);
      window.removeEventListener('click', bump);
      window.removeEventListener('touchstart', bump);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessions, terminalBranchId]);

  /* ─────────── dedup sessions (UI only) ─────────── */

  const isActiveSession = (s: SessionRow) => !s.ended_at;

  const uniqueSessions = useMemo<SessionRow[]>(() => {
    if (!sessions?.length) return [];
    const byEmp = new Map<number, SessionRow[]>();

    for (const s of sessions) {
      const arr = byEmp.get(s.employee_id) || [];
      arr.push(s);
      byEmp.set(s.employee_id, arr);
    }

    const pickOne = (arr: SessionRow[]): SessionRow => {
      const active = arr.find(isActiveSession);
      if (active) return active;
      return arr.slice().sort((a, b) =>
        (new Date(b.started_at || 0).getTime()) - (new Date(a.started_at || 0).getTime())
      )[0];
    };

    const res = Array.from(byEmp.values()).map(pickOne);

    res.sort((a, b) => {
      const aAct = isActiveSession(a) ? 1 : 0;
      const bAct = isActiveSession(b) ? 1 : 0;
      if (aAct !== bAct) return bAct - aAct;
      return a.full_name.localeCompare(b.full_name, 'ru');
    });

    return res;
  }, [sessions]);

  const activeCount = useMemo(
    () => uniqueSessions.filter(isActiveSession).length,
    [uniqueSessions]
  );

  /* ─────────── UI helpers ─────────── */

  function Kpi({
    icon, label, value, danger, sub, onClick,
  }: {
    icon: React.ReactNode; label: string; value: React.ReactNode; danger?: boolean; sub?: React.ReactNode; onClick?: () => void;
  }) {
    const cls = cx(
      'relative rounded-2xl px-4 py-3 min-h-[96px] flex flex-col justify-center overflow-hidden',
      'ring-1 backdrop-blur',
      danger ? 'bg-gradient-to-b from-rose-50 to-white ring-rose-200' : 'bg-gradient-to-b from-slate-50 to-white ring-slate-200',
      'shadow-sm transition-shadow',
      onClick ? 'cursor-pointer hover:shadow-md' : 'hover:shadow-md'
    );
    return (
      <div className={cls} onClick={onClick}>
        <div className="absolute inset-0 pointer-events-none" style={{ background: 'radial-gradient(120% 60% at 0% 0%, rgba(59,130,246,0.06), transparent)' }} />
        <div className="flex items-center gap-2 text-[13px] text-slate-600 leading-none">
          <span className="h-4 w-4">{icon}</span><span className="font-medium">{label}</span>
        </div>
        <div className={cx('mt-2 text-2xl font-semibold tabular-nums leading-none', danger && 'text-rose-700')}>{value}</div>
        {sub ? <div className="mt-1 text-[12px] text-slate-500 leading-none">{sub}</div> : null}
      </div>
    );
  }
  function TotalPill({ value }: { value: number }) {
    const ok = value > 0;
    return (
      <div className={cx(
        'rounded-2xl px-5 py-2.5 font-semibold text-lg tabular-nums ring-1',
        ok ? 'bg-emerald-50 text-emerald-700 ring-emerald-200' : 'bg-rose-50 text-rose-700 ring-rose-200'
      )}>
        Итого день: {fmtMoney(value)}
      </div>
    );
  }
  function MonthPill({ value }: { value: number }) {
    const ok = value >= 0;
    return (
      <div className={cx(
        'rounded-2xl px-5 py-2.5 font-semibold text-lg tabular-nums ring-1',
        ok ? 'bg-sky-50 text-sky-700 ring-sky-200' : 'bg-rose-50 text-rose-700 ring-rose-200'
      )}>
        За месяц: {fmtMoney(value)}
      </div>
    );
  }
  function StatusPill({ active, sessionId }: { active: boolean; sessionId?: number; }) {
    return (
      <span className={cx('inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs ring-1',
        active ? 'bg-emerald-50 text-emerald-700 ring-emerald-200' : 'bg-slate-50 text-slate-500 ring-slate-200')}>
        {active ? <CheckCircle2 className="h-3.5 w-3.5" /> : <Circle className="h-3.5 w-3.5" />}
        {active ? 'Активна' : 'Не активна'} {active && sessionId ? <span className="text-slate-400">• #{sessionId}</span> : null}
      </span>
    );
  }
  function PlanBar({ turnover, goal, bonusEach }: { turnover: number; goal: number; bonusEach: number; }) {
    const goalEff = Math.max(1, Number(goal || 0));
    const t = Math.max(0, Number(turnover || 0));
    const pct = Math.min(100, Math.floor((t / goalEff) * 100));
    const rest = Math.max(0, goalEff - t);
    const done = pct >= 100;
    return (
      <div className="mt-5">
        <div className="flex items-center gap-2 text-sm text-slate-700">
          <span className="font-medium">План-прогресс</span>
          <span className="text-slate-500">({fmtMoney(t)} / {fmtMoney(goalEff)})</span>
        </div>
        <div className="mt-2 h-3.5 w-full rounded-full bg-slate-100 ring-1 ring-slate-200 overflow-hidden">
          <div className={cx('h-full transition-all', done ? 'bg-emerald-500' : 'bg-sky-500')} style={{ width: `${pct}%` }} />
        </div>
        <div className="mt-1.5 text-sm">
          {done
            ? <span className="text-emerald-700">План выполнен! Премия: +{fmtMoney(bonusEach)}</span>
            : <span className="text-slate-600">Осталось до плана: {fmtMoney(rest)}. Дойдёшь до цели — получишь +{fmtMoney(bonusEach)}.</span>}
        </div>
      </div>
    );
  }

  /* ─────────── Penalty modal ─────────── */

  function PenaltyModal({ data, name, onClose }: {
    data: PenaltyDetails | null; name?: string; onClose: () => void;
  }) {
    if (!data) return null;

    const hasLate  = (data.late_minutes ?? 0) > 0 || (data.late_amount ?? 0) > 0;
    const hasEarly = (data.early_minutes ?? 0) > 0 || (data.early_amount ?? 0) > 0;
    const hasAfk   = (data.afk_episodes ?? 0) > 0 || (data.afk_amount ?? 0) > 0;
    const total    = data.penalty_total ?? 0;

    const dayLabel = data.day || '';

    return (
      <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/30 p-4">
        <div className="w-full max-w-lg rounded-2xl bg-white shadow-xl ring-1 ring-slate-200">
          {/* header */}
          <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200">
            <div className="flex flex-col gap-0.5 text-slate-800">
              <div className="flex items-center gap-2">
                <Info className="h-4 w-4" />
                <div className="font-semibold">
                  За что штрафы • {name || 'Сотрудник'}
                </div>
              </div>
              <div className="text-xs text-slate-500">
                День: {dayLabel}
              </div>
            </div>
            <button className="p-1 rounded hover:bg-slate-100" onClick={onClose}>
              <X className="h-5 w-5" />
            </button>
          </div>

          {/* body */}
          <div className="px-4 py-4 text-sm">
            {total <= 0 && !hasLate && !hasEarly && !hasAfk ? (
              <div className="text-slate-500">
                За этот день штрафов нет. Если видишь сумму в других отчётах,
                обнови экран и проверь дату.
              </div>
            ) : (
              <div className="space-y-3">
                {/* Опоздание */}
                <div className="flex items-start justify-between gap-3">
                  <div className="text-slate-600">
                    <div className="font-medium">Опоздание</div>
                    {hasLate ? (
                      <div className="text-xs text-slate-500 mt-0.5">
                        Факт: {Math.round(data.late_minutes ?? 0)} мин.
                        {data.late_tier
                          ? <> • Сработал порог {data.late_tier} мин</>
                          : null}
                      </div>
                    ) : (
                      <div className="text-xs text-slate-400 mt-0.5">
                        В этот день опозданий не зафиксировано.
                      </div>
                    )}
                  </div>
                  <div className="font-medium whitespace-nowrap">
                    {fmtMoney(data.late_amount || 0)}
                  </div>
                </div>

                {/* Ранний уход */}
                <div className="flex items-start justify-between gap-3">
                  <div className="text-slate-600">
                    <div className="font-medium">Ранний уход</div>
                    {hasEarly ? (
                      <div className="text-xs text-slate-500 mt-0.5">
                        Факт: {Math.round(data.early_minutes ?? 0)} мин раньше конца смены.
                        {data.early_tier
                          ? <> • Сработал порог {data.early_tier} мин</>
                          : null}
                      </div>
                    ) : (
                      <div className="text-xs text-slate-400 mt-0.5">
                        Ранних уходов в этот день не было.
                      </div>
                    )}
                  </div>
                  <div className="font-medium whitespace-nowrap">
                    {fmtMoney(data.early_amount || 0)}
                  </div>
                </div>

                {/* AFK */}
                <div className="flex items-start justify-between gap-3">
                  <div className="text-slate-600">
                    <div className="font-medium">Неактивность (AFK)</div>
                    {hasAfk ? (
                      <div className="text-xs text-slate-500 mt-0.5">
                        Количество критичных AFK-срабатываний за день:&nbsp;
                        {Math.round(data.afk_episodes ?? 0)}
                      </div>
                    ) : (
                      <div className="text-xs text-slate-400 mt-0.5">
                        Критичных AFK-периодов не зафиксировано.
                      </div>
                    )}
                  </div>
                  <div className="font-medium whitespace-nowrap">
                    {fmtMoney(data.afk_amount || 0)}
                  </div>
                </div>

                {/* total */}
                <div className="pt-2 mt-1 border-t border-slate-200 flex items-center justify-between">
                  <div className="text-slate-700 font-medium">Итого штрафов за день</div>
                  <div className={cx(
                    "text-lg font-semibold tabular-nums",
                    total > 0 ? "text-rose-700" : "text-slate-900"
                  )}>
                    {fmtMoney(total)}
                  </div>
                </div>
              </div>
            )}

            <div className="mt-3 text-xs text-slate-500">
              Правила задаются на странице «Штрафы посещаемости». <br />
              Если порогов одного типа несколько, берётся максимальный, не превышающий факт минут.
            </div>
          </div>

          {/* footer */}
          <div className="px-4 py-3 border-t border-slate-200 flex justify-end">
            <button
              className="rounded-xl bg-slate-800 px-4 py-2 text-white hover:opacity-90"
              onClick={onClose}
            >
              Понятно
            </button>
          </div>
        </div>
      </div>
    );
  }

  async function openPenaltyDetails(eid: number, empName?: string) {
    try {
      const today = todayLocal();

      const { data, error } = await supabase
        .from('v_penalties_today_details')
        .select(
          'day, branch_id, employee_id, ' +
          'late_minutes, late_tier, late_amount, ' +
          'early_minutes, early_tier, early_amount, ' +
          'afk_episodes, afk_amount, penalty_total'
        )
        .eq('day', today)
        .eq('employee_id', eid)
        .maybeSingle();

      if (error) throw error;

      setPenaltyModal({
        open: true,
        data: (data as any) || null,
        empName,
      });
    } catch (e: any) {
      console.error('openPenaltyDetails error:', e);
      toast.error(getErrText(e) || 'Не удалось получить детали штрафов');
    }
  }

  /* ─────────── Employee Card ─────────── */

  function EmployeeCard({
    r,
    onClose,
  }: {
    r: PayrollRow & { session_id?: number; status?: 'active' | 'completed' | null; started_at?: string | null; ended_at?: string | null; };
    onClose: (sid: number) => void;
  }) {
    const active = !!r.session_id && !r.ended_at;
    const bonusPctEff = r.turnover > 0 ? Math.round((r.bonus / r.turnover) * 1000) / 10 : 0;

    return (
      <div className="rounded-3xl border border-white/60 bg-white/90 shadow-[0_24px_64px_rgba(31,38,135,0.14)] backdrop-blur-md p-6 hover:shadow-[0_28px_72px_rgba(31,38,135,0.18)] transition-shadow">
        <div className="flex items-start justify-between">
          <div>
            <div className="text-xl font-semibold leading-tight">{r.full_name}</div>
            <div className="text-sm text-slate-500 leading-none mt-1">Часы сегодня: {fmtHoursHM(r.hours)}</div>
          </div>
          <StatusPill active={active} sessionId={r.session_id} />
        </div>

        <div className="mt-5 grid grid-cols-2 md:grid-cols-4 gap-3">
          <Kpi icon={<Clock className="h-4 w-4" />} label="Часы" value={fmtHoursHM(r.hours)} />
          <Kpi icon={<Banknote className="h-4 w-4" />} label="Оплата за часы" value={fmtMoney(r.hour_pay)} />
          <Kpi icon={<TrendingUp className="h-4 w-4" />} label="Сумма платежей" value={fmtMoney(r.turnover)} />
          <Kpi icon={<Gift className="h-4 w-4" />} label="Бонус" value={fmtMoney(r.bonus)} sub={r.turnover > 0 ? <>≈ {bonusPctEff}%</> : undefined} />
          <Kpi
            icon={<AlertTriangle className="h-4 w-4" />}
            label="Штрафы"
            value={fmtMoney(r.penalties)}
            danger
            onClick={() => openPenaltyDetails(r.employee_id, r.full_name)}
          />
          <Kpi icon={<PiggyBank className="h-4 w-4" />} label="СФ день" value={fmtMoney(r.social_fund_day)} />
          <Kpi icon={<Percent className="h-4 w-4" />} label="НДФЛ день" value={fmtMoney(r.income_tax_day)} />
          <Kpi icon={<Gift className="h-4 w-4" />} label="План премия" value={fmtMoney(r.plan_premium)} />
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <TotalPill value={r.net_day} />
          <MonthPill value={r.net_month ?? 0} />
        </div>

        <PlanBar turnover={branchTurnoverToday} goal={planCfg?.target ?? 15000} bonusEach={planCfg?.bonusEach ?? 0} />

        <div className="mt-5 flex items-center justify-between text-sm text-slate-600">
          <div className="space-x-3">
            <span>Начало: {fmtTs(r.started_at)}</span>
            <span>• Конец: {fmtTs(r.ended_at)}</span>
          </div>

          {active ? (
            <button
              onClick={() => r.session_id && onClose(r.session_id)}
              disabled={loadingClose === r.session_id}
              className="inline-flex items-center gap-2 rounded-xl bg-rose-600 px-4 py-2 text-white hover:opacity-95 disabled:opacity-50"
              title="Закрыть смену"
            >
              {loadingClose === r.session_id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Power className="h-4 w-4" />}
              {loadingClose === r.session_id ? 'Закрываю…' : 'Закрыть смену'}
            </button>
          ) : (<div />)}
        </div>
      </div>
    );
  }

  /* ─────────── UI ─────────── */

  return (
    <div className="min-h-dvh" style={{ background: 'radial-gradient(60% 50% at 50% 0%, rgba(59,130,246,.10) 0%, rgba(59,130,246,0) 70%)' }}>
      <div className="sticky top-0 z-50 border-b border-slate-100 bg-white/70 backdrop-blur supports-[backdrop-filter]:bg-white/60">
        <div className="mx-auto max-w-6xl px-4 md:px-8">
          <TopNav />
        </div>
      </div>

      <div className="mx-auto max-w-6xl py-6 px-4 md:px-8 space-y-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold bg-gradient-to-r from-sky-600 to-indigo-600 bg-clip-text text-transparent">Моя смена</h1>
            <p className="text-sm text-slate-500">
              Открытие/закрытие и расчёт за сегодня • Активных: {activeCount}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button onClick={refresh} disabled={loadingRefresh} className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm hover:bg-slate-50 disabled:opacity-50">
              {loadingRefresh ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCcw className="h-4 w-4" />}
              Обновить
            </button>

            <button
              onClick={async () => {
                if (!canShutdown) return toast.error('Доступно только в приложении Терминал');

                const activeSessionsCount = uniqueSessions.filter(isActiveSession).length;
                const question = activeSessionsCount > 0
                  ? `На этом терминале есть открытые смены (${activeSessionsCount}). Закрыть смену и выключить терминал?`
                  : 'Выключить терминал прямо сейчас?';

                if (!window.confirm(question)) return;

                try {
                  await closeActiveSessionsBeforeShutdown();
                  window.__allowExit = true;
                  if (typeof window.system?.shutdown === 'function') await window.system.shutdown();
                  else if (window.electron?.invoke) await window.electron.invoke('system:shutdown', { reason: 'ui' });
                  else if (window.ipcRenderer?.invoke) await window.ipcRenderer.invoke('system:shutdown', { reason: 'ui' });
                  else if (typeof window.api?.shutdown === 'function') await window.api.shutdown();
                  toast('Выключаю терминал…', { icon: '⏻' });
                } catch (e: any) {
                  toast.error(getErrText(e) || 'Ошибка выключения');
                }
              }}
              disabled={!canShutdown}
              className="inline-flex items-center gap-2 rounded-xl bg-rose-600 px-4 py-2 text-sm text-white hover:opacity-95 disabled:opacity-50"
              title={canShutdown ? 'Выключить терминал' : 'Доступно только в приложении Терминал'}
            >
              <Power className="h-4 w-4" /> Выключить терминал
            </button>
          </div>
        </div>

        <div className="rounded-3xl border border-white/60 bg-white/90 shadow-[0_24px_64px_rgba(31,38,135,0.14)] backdrop-blur-md p-5">
          <div className="grid gap-4 md:grid-cols-[1fr,1fr,1fr,auto] items-end">
            <div>
              <label className="mb-1 block text-sm text-slate-600">Терминал (код)</label>
              <div className="flex items-center gap-2">
                <div className="relative w-full">
                  <TerminalIcon className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                  <input
                    value={terminal}
                    readOnly
                    className="w-full rounded-xl border border-slate-300 bg-slate-50 pl-9 pr-3.5 py-2.5 outline-none focus:ring-2 focus:ring-sky-200"
                    placeholder="SK-01"
                  />
                </div>
                <span
                  className={cx('inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs',
                    termStatus.ok ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200' : 'bg-rose-50 text-rose-700 ring-1 ring-rose-200')}
                  title="Статус терминала"
                >
                  {termStatus.ok ? <CheckCircle2 className="h-3.5 w-3.5" /> : <XCircle className="h-3.5 w-3.5" />}
                  {termStatus.text}
                </span>
              </div>
            </div>

            <div>
              <label className="mb-1 block text-sm text-slate-600">Логин сотрудника</label>
              <div className="relative">
                <User2 className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                <input
                  value={login}
                  onChange={e => setLogin(e.target.value.trimStart())}
                  className="w-full rounded-xl border border-slate-300 bg-white pl-9 pr-3.5 py-2.5 outline-none focus:ring-2 focus:ring-sky-200"
                  placeholder="login"
                  onKeyDown={e => { if (e.key === 'Enter') openShift(); }}
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-sm text-slate-600">PIN (4 цифры)</label>
              <input
                value={pin}
                onChange={e => setPin(e.target.value.replace(/[^\d]/g, '').slice(0, 4))}
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 outline-none focus:ring-2 focus:ring-sky-200"
                placeholder="••••"
                inputMode="numeric" type="password" maxLength={4}
                onKeyDown={e => { if (e.key === 'Enter') openShift(); }}
              />
            </div>

            <div className="flex md:self-auto">
              <button
                type="button" onClick={openShift} disabled={loadingOpen || !termStatus.ok}
                className="w-full md:w-auto rounded-xl bg-gradient-to-r from-sky-600 to-indigo-600 px-6 py-2.5 text-white hover:from-sky-500 hover:to-indigo-500 disabled:opacity-50"
              >
                {loadingOpen ? 'Открываю…' : 'Открыть смену'}
              </button>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {firstLoad ? (
            Array.from({ length: 2 }).map((_, i) => (
              <div key={i} className="rounded-3xl border border-white/60 bg-white/90 p-6 shadow-[0_24px_64px_rgba(31,38,135,0.14)]">
                <div className="h-7 w-48 animate-pulse rounded bg-slate-100" />
                <div className="mt-5 grid grid-cols-2 md:grid-cols-4 gap-3">
                  {Array.from({ length: 8 }).map((__, j) => (
                    <div key={j} className="h-24 rounded-2xl bg-slate-50 ring-1 ring-slate-200 animate-pulse" />
                  ))}
                </div>
                <div className="mt-4 h-10 rounded-2xl bg-slate-50 ring-1 ring-slate-200 animate-pulse" />
              </div>
            ))
          ) : uniqueSessions.length === 0 ? (
            <div className="col-span-full rounded-2xl border border-dashed border-slate-300 bg-white/70 p-8 text-center text-slate-500">
              Сегодня ещё никто не работал.
            </div>
          ) : (
            uniqueSessions.map(s => {
              // склеиваем карточку с payroll (если есть)
              const pr = payroll.find(p => p.employee_id === s.employee_id);
              const row: PayrollRow & { session_id?: number; status?: 'active' | 'completed' | null; started_at?: string | null; ended_at?: string | null; } = pr
                ? { ...pr, session_id: s.session_id, status: s.status as any, started_at: s.started_at, ended_at: s.ended_at, net_month: netMonthByEmp.get(pr.employee_id) ?? 0 }
                : { employee_id: s.employee_id, full_name: s.full_name, hours: 0, hour_pay: 0, turnover: 0, bonus: 0, penalties: 0, social_fund_day: 0, income_tax_day: 0, plan_premium: 0, net_day: 0, branch_id: 0, session_id: s.session_id, status: s.status as any, started_at: s.started_at, ended_at: s.ended_at, net_month: netMonthByEmp.get(s.employee_id) ?? 0 };
              return <EmployeeCard key={s.session_id} r={row} onClose={closeShift} />;
            })
          )}
        </div>
      </div>

      {penaltyModal.open && (
        <PenaltyModal
          data={penaltyModal.data}
          name={penaltyModal.empName}
          onClose={() => setPenaltyModal({ open: false, data: null })}
        />
      )}

      <style>{`
        * { font-family: system-ui, -apple-system, Segoe UI, Roboto, 'Inter', sans-serif; }
        .tabular-nums { font-variant-numeric: tabular-nums; }
      `}</style>
    </div>
  );
}
