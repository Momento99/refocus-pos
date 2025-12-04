'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import getSupabase from '@/lib/supabaseClient';
import toast from 'react-hot-toast';
import {
  RefreshCw,
  Users,
  TrendingUp,
  WalletMinimal,
  Search,
  Phone,
  CalendarClock,
  CalendarCheck2,
  CalendarX2,
  ArrowUpWideNarrow,
  ArrowDownWideNarrow,
  Filter,
  ExternalLink,
} from 'lucide-react';

/* гард активной смены */
import RequireShiftOpen from '@/components/pos/RequireShiftOpen';
import TopNav from '@/components/pos/TopNav';

/* ========= Types ========= */
type StatRow = {
  customer_id: number;
  full_name: string | null;
  phone: string | null;
  birthday: string | null;
  city: string | null;
  marketing_opt_in: boolean | null;
  orders_count: number;
  total_amount: number;
  paid_amount: number;
  debt: number;
  last_order_at: string | null; // ISO
  next_check_at: string | null; // ISO
};

type Bucket = 'all' | 'due' | 'soon' | 'later';

/* ========= Utils ========= */
const fmtNum = (n: number) =>
  new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 }).format(Number(n || 0));

/** Если строка без таймзоны, считаем её UTC и добавляем Z */
function asUtcIfNaive(s: string): string {
  const hasTZ = /T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(s);
  return hasTZ ? s : `${s}Z`;
}

/* Даты показываем в Бишкекском времени, чтобы не было сдвига -6 */
const fmtDate = (val: string | null) => {
  if (!val) return '—';
  const d = new Date(asUtcIfNaive(val));
  if (isNaN(d.getTime())) return '—';
  const dtf = new Intl.DateTimeFormat('ru-RU', {
    timeZone: 'Asia/Bishkek',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const parts = Object.fromEntries(dtf.formatToParts(d).map(p => [p.type, p.value]));
  return `${parts.day}.${parts.month}.${parts.year} ${parts.hour}:${parts.minute}`;
};

const statusOf = (nextISO: string | null): 'due' | 'soon' | 'later' | 'none' => {
  if (!nextISO) return 'none';
  const ts = Date.parse(asUtcIfNaive(nextISO));
  if (!Number.isFinite(ts)) return 'none';
  const now = Date.now();
  const soonTs = now + 30 * 24 * 3600 * 1000;
  if (ts <= now) return 'due';
  if (ts <= soonTs) return 'soon';
  return 'later';
};

/* ========= Small UI ========= */
function GlassCard({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={`rounded-2xl border border-white/60 bg-white/75 backdrop-blur-xl shadow-[0_16px_48px_rgba(31,38,135,0.16)] ${className}`}>
      {children}
    </div>
  );
}

function GBtn({
  children, onClick, disabled, variant = 'solid', type = 'button',
}: { children: React.ReactNode; onClick?: () => void; disabled?: boolean; variant?: 'solid' | 'outline'; type?: 'button' | 'submit'; }) {
  const base = 'inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl text-[14px] transition focus:outline-none focus:ring-2 focus:ring-sky-200 disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap';
  const solid = 'bg-gradient-to-r from-sky-600 to-indigo-600 text-white hover:from-sky-500 hover:to-indigo-500';
  const outline = 'border border-slate-300 bg-white/85 hover:bg-white';
  return <button type={type} onClick={onClick} disabled={disabled} className={`${base} ${variant === 'solid' ? solid : outline}`}>{children}</button>;
}

function Input(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      {...props}
      className={`w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white/85 backdrop-blur placeholder:text-slate-400 outline-none focus:ring-2 focus:ring-sky-200 ${props.className || ''}`}
    />
  );
}

function Select(props: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      {...props}
      className={`w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white/85 backdrop-blur outline-none focus:ring-2 focus:ring-sky-200 ${props.className || ''}`}
    />
  );
}

function Chip({
  active, onClick, children, tone = 'default',
}: { active?: boolean; onClick?: () => void; children: React.ReactNode; tone?: 'default' | 'emerald' | 'amber' | 'slate'; }) {
  const base = 'h-9 px-3 rounded-full text-[13px] font-semibold transition inline-flex items-center gap-1.5';
  const map = {
    default: 'text-slate-700 border border-slate-300 bg-white/85 hover:bg-white',
    emerald: 'text-emerald-700 border border-emerald-200 bg-emerald-50/70',
    amber: 'text-amber-700 border border-amber-200 bg-amber-50/70',
    slate: 'text-slate-700 border border-slate-200 bg-slate-50/70',
  } as const;
  const activeCls = 'text-white bg-gradient-to-r from-sky-600 to-indigo-600 shadow-[0_6px_18px_rgba(2,6,23,0.18)] border-transparent';
  return <button onClick={onClick} className={`${base} ${active ? activeCls : map[tone]}`} type="button">{children}</button>;
}

function SortHeader({
  label, active, dir, onClick, align = 'left', width,
}: { label: string; active?: boolean; dir?: 'asc' | 'desc'; onClick?: () => void; align?: 'left' | 'right'; width?: string }) {
  return (
    <th className={`px-3.5 py-2.5 ${width || ''}`} style={{ textAlign: align }}>
      <button type="button" onClick={onClick} className="inline-flex items-center gap-1.5 text-[15px] font-semibold text-slate-700">
        {label}
        {active ? (dir === 'asc' ? <ArrowUpWideNarrow className="h-3.5 w-3.5 text-slate-500" /> : <ArrowDownWideNarrow className="h-3.5 w-3.5 text-slate-500" />) : null}
      </button>
    </th>
  );
}

/* ========= Page ========= */
export default function CustomersPage() {
  const router = useRouter();

  const [rows, setRows] = useState<StatRow[]>([]);
  const [loading, setLoading] = useState(false);

  const [q, setQ] = useState('');
  const [bucket, setBucket] = useState<Bucket>('all');
  const [sortKey, setSortKey] = useState<'last_order_at' | 'orders_count' | 'total_amount' | 'debt'>('last_order_at');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { void load(); }, []);

  async function load() {
    try {
      setLoading(true);
      const supabase = getSupabase();
      const { data, error } = await supabase.from('customer_stats').select('*');
      if (error) throw error;

      const normalized: StatRow[] = ((data as any[]) || []).map((r) => {
        const total = Number(r.total_amount ?? 0);
        const paid = Number(r.paid_amount ?? 0);

        let debtRaw = r.debt ?? r.debt_amount;
        if (debtRaw == null) {
          debtRaw = total - paid;
        }
        const debt = Math.max(Number(debtRaw) || 0, 0);

        return {
          customer_id: r.customer_id,
          full_name: r.full_name ?? null,
          phone: r.phone ?? null,
          birthday: r.birthday ?? null,
          city: r.city ?? null,
          marketing_opt_in: typeof r.marketing_opt_in === 'boolean' ? r.marketing_opt_in : null,
          orders_count: Number(r.orders_count ?? 0),
          total_amount: total,
          paid_amount: paid,
          debt,
          last_order_at: r.last_order_at ?? r.last_order_date ?? null,
          next_check_at: r.next_check_at ?? null,
        };
      });

      setRows(normalized);
    } catch (e: any) {
      console.error(e);
      toast.error(e?.message ?? 'Ошибка загрузки');
    } finally {
      setLoading(false);
    }
  }

  // дебаунс для поля поиска
  const [qDebounced, setQDebounced] = useState('');
  const tRef = useRef<number | null>(null);
  useEffect(() => {
    if (tRef.current) window.clearTimeout(tRef.current);
    tRef.current = window.setTimeout(
      () => setQDebounced(q.trim().toLowerCase()),
      200
    );
    return () => { if (tRef.current) window.clearTimeout(tRef.current); };
  }, [q]);

  const filtered = useMemo(() => {
    let arr = rows.slice();

    if (bucket !== 'all') {
      arr = arr.filter((r) => {
        const st = statusOf(r.next_check_at);
        if (bucket === 'due') return st === 'due';
        if (bucket === 'soon') return st === 'soon';
        if (bucket === 'later') return st === 'later';
        return true;
      });
    }

    if (qDebounced) {
      const q = qDebounced;
      arr = arr.filter((r) => {
        const name = (r.full_name || '').toLowerCase();
        const phone = (r.phone || '').toLowerCase();
        return name.includes(q) || phone.includes(q);
      });
    }

    arr.sort((a: any, b: any) => {
      const key = sortKey;
      if (key === 'last_order_at') {
        const ta = a.last_order_at ? Date.parse(asUtcIfNaive(a.last_order_at)) : 0;
        const tb = b.last_order_at ? Date.parse(asUtcIfNaive(b.last_order_at)) : 0;
        return sortDir === 'asc' ? ta - tb : tb - ta;
      }
      const av = a[key] ?? 0;
      const bv = b[key] ?? 0;
      if (av < bv) return sortDir === 'asc' ? -1 : 1;
      if (av > bv) return sortDir === 'asc' ? 1 : -1;
      return 0;
    });

    return arr;
  }, [rows, qDebounced, bucket, sortKey, sortDir]);

  const totals = useMemo(() => {
    const cnt = filtered.length;
    const debt = filtered.reduce((s, r) => s + Math.max(Number(r.debt || 0), 0), 0);
    const total = filtered.reduce((s, r) => s + Number(r.total_amount || 0), 0);
    return { cnt, debt, total };
  }, [filtered]);

  const pillBase =
    'inline-flex items-center justify-center gap-1 h-9 px-3 rounded-full text-[13px] font-semibold tracking-wide transition-all select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300 shadow-[0_2px_10px_rgba(2,6,23,0.10)] hover:shadow-[0_12px_28px_rgba(2,6,23,0.15)] active:scale-[.98]';
  const openBtn = `${pillBase} text-white bg-gradient-to-r from-indigo-600 via-sky-500 to-violet-500`;
  const callBtn = `${pillBase} text-slate-700 bg-white border border-slate-200`;

  function toggleSort(k: typeof sortKey) {
    if (k === sortKey) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setSortKey(k);
      setSortDir('desc');
    }
  }

  return (
    <div className="min-h-[100dvh] relative">
      <RequireShiftOpen />

      {/* фон под стиль orders */}
      <div className="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
        <div
          className="absolute -top-44 -left-44 w-[560px] h-[560px] rounded-full blur-3xl opacity-40"
          style={{ background: 'radial-gradient(35% 35% at 50% 50%, rgba(56,189,248,0.85) 0%, rgba(56,189,248,0) 70%)' }}
        />
        <div
          className="absolute -right-48 top-[20%] w-[520px] h-[520px] rounded-full blur-3xl opacity-35"
          style={{ background: 'radial-gradient(35% 35% at 50% 50%, rgba(99,102,241,0.9) 0%, rgba(99,102,241,0) 70%)' }}
        />
        <div
          className="absolute left-1/3 bottom-[-140px] w-[420px] h-[420px] rounded-full blur-3xl opacity-35"
          style={{ background: 'radial-gradient(35% 35% at 50% 50%, rgba(59,130,246,0.8) 0%, rgba(59,130,246,0) 70%)' }}
        />
        <div
          className="absolute inset-0 opacity-90"
          style={{ background: 'linear-gradient(180deg, rgba(255,255,255,0.94) 0%, rgba(239,246,255,0.9) 35%, rgba(255,255,255,0.94) 100%)' }}
        />
      </div>

      <div className="mx-auto max-w-7xl p-6 space-y-4">
        {/* Шапка */}
        <GlassCard className="p-3">
          <div className="flex flex-col gap-3 md:flex-row md:items-center md:gap-3 md:justify-between">
            <div className="inline-flex items-center gap-2">
              <div className="grid h-9 w-9 place-items-center rounded-lg bg-indigo-600 text-white shadow">
                <Users className="h-4 w-4" />
              </div>
              <div className="text-lg md:text-xl font-semibold tracking-tight bg-gradient-to-r from-sky-600 to-indigo-600 bg-clip-text text-transparent">
                Клиенты
              </div>
            </div>
            <div className="flex flex-col items-start gap-2 md:flex-row md:items-center md:gap-3 md:justify-end">
              <TopNav />
              <div className="flex flex-wrap gap-2 md:justify-end">
                <GBtn variant="outline" onClick={load}>
                  <RefreshCw className="h-4 w-4" />
                  Обновить
                </GBtn>
              </div>
            </div>
          </div>
        </GlassCard>

        {/* Фильтры */}
        <GlassCard className="p-3">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
            <div className="md:col-span-5 relative">
              <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Поиск: ФИО, телефон" className="pl-10" />
              <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            </div>

            <div className="md:col-span-4">
              <div className="flex flex-wrap gap-1.5">
                <Chip active={bucket === 'all'} onClick={() => setBucket('all')} tone="slate">
                  <Filter className="h-3.5 w-3.5" />
                  Все
                </Chip>
                <Chip active={bucket === 'due'} onClick={() => setBucket('due')} tone="emerald">
                  <CalendarCheck2 className="h-3.5 w-3.5" />
                  Пора
                </Chip>
                <Chip active={bucket === 'soon'} onClick={() => setBucket('soon')} tone="amber">
                  <CalendarClock className="h-3.5 w-3.5" />
                  Скоро
                </Chip>
                <Chip active={bucket === 'later'} onClick={() => setBucket('later')} tone="slate">
                  <CalendarX2 className="h-3.5 w-3.5" />
                  Позже
                </Chip>
              </div>
            </div>

            <div className="md:col-span-2">
              <Select
                value={sortKey}
                onChange={(e) => {
                  const k = e.target.value as typeof sortKey;
                  setSortKey(k);
                  setSortDir('desc');
                }}
              >
                <option value="last_order_at">По дате последней покупки</option>
                <option value="orders_count">По количеству заказов</option>
                <option value="total_amount">По сумме</option>
                <option value="debt">По долгу</option>
              </Select>
            </div>
            <div className="md:col-span-1">
              <Select value={sortDir} onChange={(e) => setSortDir(e.target.value as any)}>
                <option value="desc">↓ убыв.</option>
                <option value="asc">↑ возр.</option>
              </Select>
            </div>

            <div className="flex md:col-span-1 md:justify-end">
              <GBtn
                variant="outline"
                onClick={() => {
                  setQ('');
                  setBucket('all');
                  setSortKey('last_order_at');
                  setSortDir('desc');
                }}
              >
                Сбросить
              </GBtn>
            </div>
          </div>
        </GlassCard>

        {/* Сводка */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <GlassCard className="px-5 h-20 flex items-center justify-between">
            <div className="inline-flex items-center gap-2 text-[13px] text-slate-600">
              <Users className="h-4 w-4 text-slate-500" />
              Всего клиентов
            </div>
            <div className="text-2xl font-extrabold tabular-nums bg-gradient-to-r from-sky-600 to-indigo-600 bg-clip-text text-transparent">
              {fmtNum(totals.cnt)}
            </div>
          </GlassCard>

          <GlassCard className="px-5 h-20 flex items-center justify-between">
            <div className="inline-flex items-center gap-2 text-[13px] text-slate-600">
              <TrendingUp className="h-4 w-4 text-slate-500" />
              Их общий оборот
            </div>
            <div className="text-2xl font-extrabold tabular-nums bg-gradient-to-r from-sky-600 to-indigo-600 bg-clip-text text-transparent">
              {fmtNum(totals.total)}
            </div>
          </GlassCard>

          <GlassCard className="px-5 h-20 flex items-center justify-between">
            <div className="inline-flex items-center gap-2 text-[13px] text-slate-600">
              <WalletMinimal className="h-4 w-4 text-slate-500" />
              Их общий долг
            </div>
            <div className="text-2xl font-extrabold tabular-nums bg-gradient-to-r from-sky-600 to-indigo-600 bg-clip-text text-transparent">
              {fmtNum(totals.debt)}
            </div>
          </GlassCard>
        </div>

        {/* Таблица */}
        <GlassCard className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="min-w-full table-fixed text-[15px]">
              <thead className="bg-white/85 backdrop-blur sticky top-0 z-10">
                <tr>
                  <th className="px-3.5 py-2.5 w-48 text-left text-[15px] font-semibold text-slate-700">Клиент</th>
                  <th className="px-3.5 py-2.5 w-40 text-left text-[15px] font-semibold text-slate-700">Телефон</th>
                  <th className="px-3.5 py-2.5 w-16 text-left text-[15px] font-semibold text-slate-700">Заказы</th>
                  <SortHeader label="Сумма" align="right" onClick={() => toggleSort('total_amount')} active={sortKey === 'total_amount'} dir={sortDir} width="w-24" />
                  <th className="px-3.5 py-2.5 w-24 text-right text-[15px] font-semibold text-slate-700">Оплачено</th>
                  <SortHeader label="Долг" align="right" onClick={() => toggleSort('debt')} active={sortKey === 'debt'} dir={sortDir} width="w-20" />
                  <SortHeader label="Последняя покупка" onClick={() => toggleSort('last_order_at')} active={sortKey === 'last_order_at'} dir={sortDir} width="w-36" />
                  <th className="px-3.5 py-2.5 w-36 text-left text-[15px] font-semibold text-slate-700">Следующий контроль</th>
                  <th className="px-3.5 py-2.5 w-[172px] text-right text-[15px] font-semibold text-slate-700">Действия</th>
                </tr>
              </thead>

              <tbody>
                {loading && Array.from({ length: 8 }).map((_, i) => (
                  <tr key={`sk-${i}`} className="border-t border-white/60">
                    <td className="px-3.5 py-2.5" colSpan={9}>
                      <div className="h-5 w-full bg-slate-200/60 rounded animate-pulse" />
                    </td>
                  </tr>
                ))}

                {!loading && filtered.map((r) => {
                  const href = `/customers/${r.customer_id}`;
                  const st = statusOf(r.next_check_at);
                  const badge =
                    st === 'due'
                      ? { cls: 'bg-emerald-50 text-emerald-700 ring-emerald-200', icon: <CalendarCheck2 className="h-3.5 w-3.5" />, label: 'Пора' }
                      : st === 'soon'
                      ? { cls: 'bg-amber-50 text-amber-700 ring-amber-200', icon: <CalendarClock className="h-3.5 w-3.5" />, label: 'Скоро' }
                      : st === 'later'
                      ? { cls: 'bg-slate-50 text-slate-700 ring-slate-200', icon: <CalendarX2 className="h-3.5 w-3.5" />, label: 'Позже' }
                      : { cls: 'bg-slate-50 text-slate-500 ring-slate-200', icon: <CalendarX2 className="h-3.5 w-3.5" />, label: '—' };

                  return (
                    <tr
                      key={r.customer_id}
                      className="border-t border-white/60 hover:bg-white/65 cursor-pointer"
                      onClick={() => router.push(href)}
                      role="button"
                      tabIndex={0}
                    >
                      <td className="px-3.5 py-2.5 truncate" title={r.full_name ?? ''}>
                        {r.full_name || '—'}
                      </td>

                      <td className="px-3.5 py-2.5">
                        {r.phone ? (
                          <a
                            className="text-sky-700 hover:underline"
                            href={`tel:${r.phone.replace(/\D/g, '')}`}
                            onClick={(e) => e.stopPropagation()}
                          >
                            {r.phone}
                          </a>
                        ) : '—'}
                      </td>

                      <td className="px-3.5 py-2.5 tabular-nums">{r.orders_count}</td>

                      <td className="px-3.5 py-2.5 text-right tabular-nums font-medium">{fmtNum(r.total_amount)}</td>

                      <td className="px-3.5 py-2.5 text-right tabular-nums font-medium">{fmtNum(r.paid_amount)}</td>

                      <td className={`px-3.5 py-2.5 text-right tabular-nums ${r.debt > 0 ? 'text-red-600 font-semibold' : 'text-slate-600'}`}>
                        {fmtNum(Math.max(r.debt, 0))}
                      </td>

                      <td className="px-3.5 py-2.5 whitespace-nowrap text-slate-700">
                        {fmtDate(r.last_order_at)}
                      </td>

                      <td className="px-3.5 py-2.5 whitespace-nowrap text-slate-700">
                        <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs ring-1 ${badge.cls}`}>
                          {badge.icon}
                          {fmtDate(r.next_check_at)} {badge.label !== '—' ? `• ${badge.label}` : ''}
                        </span>
                      </td>

                      <td className="px-3.5 py-2.5 text-right">
                        <div className="inline-flex items-center gap-2">
                          {r.phone ? (
                            <a
                              href={`tel:${r.phone.replace(/\D/g, '')}`}
                              onClick={(e) => e.stopPropagation()}
                              className={callBtn}
                              title="Позвонить"
                            >
                              <Phone className="h-4 w-4" />
                            </a>
                          ) : null}
                          <Link href={href} onClick={(e) => e.stopPropagation()} className={openBtn}>
                            <ExternalLink className="h-4 w-4" />
                            Открыть
                          </Link>
                        </div>
                      </td>
                    </tr>
                  );
                })}

                {!loading && !filtered.length && (
                  <tr>
                    <td className="px-3.5 py-10 text-center text-slate-500" colSpan={9}>
                      Ничего не найдено
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </GlassCard>
      </div>
    </div>
  );
}
