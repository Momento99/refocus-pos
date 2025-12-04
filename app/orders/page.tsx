'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import getSupabase from '@/lib/supabaseClient';
import type { SupabaseClient } from '@supabase/supabase-js';
import { toast } from 'react-hot-toast';
import {
  Search,
  RefreshCw,
  X,
  Phone,
  CreditCard,
  CheckCircle2,
  Building2,
  Filter,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';

/* ⬇️ гард активной смены */
import RequireShiftOpen from '@/components/pos/RequireShiftOpen';
import TopNav from '@/components/pos/TopNav';

/* ---------- Types ---------- */
type PayMethodDb = 'cash' | 'pos' | 'transfer';       // что лежит в БД
type PayMethodUi = 'cash' | 'card' | 'qr';            // что выбираем в интерфейсе

type RawRow = {
  order_no: number;
  created_at?: string | null;
  customer_name: string | null;
  customer_phone: string | null;
  branch_name: string | null;
  status: string;
  total_amount: number | null;
  paid_amount: number | null;
  debt: number | null;

  discount_type?: string | null;
  discount_percent?: number | null;
  discount_amount?: number | null;
};

type Row = {
  id: number;
  order_no: number;
  created_at?: string | null;
  customer_name: string | null;
  phone: string | null;
  branch_name: string | null;
  status: string;
  status_ru: string;
  total_amount: number;
  paid_amount: number;
  debt_amount: number;

  discount_type: 'none' | 'percent' | 'free-frame' | null;
  discount_percent: number;
  discount_amount: number;
  discount_ru: string | null;
};

type PaymentRow = {
  payment_id: number;
  order_no: number;
  amount: number;
  method: PayMethodDb;
  created_at: string;
  created_ts?: number;
};

/* ---------- Dictionaries ---------- */
const STATUS_RU: Record<string, string> = {
  NEW: 'НОВЫЙ',
  READY: 'ГОТОВО',
  DELIVERED: 'ВЫДАНО',
};
const FILTER_STATUSES: Array<keyof typeof STATUS_RU> = ['NEW', 'READY', 'DELIVERED'];

const PAY_LABEL_DB: Record<PayMethodDb, string> = {
  cash: 'Наличные',
  pos: 'Карта',
  transfer: 'QR-код',
};
const PAY_LABEL_UI: Record<PayMethodUi, string> = {
  cash: 'Наличные',
  card: 'Карта',
  qr: 'QR-код',
};
const uiToDb = (m: PayMethodUi): PayMethodDb =>
  m === 'card' ? 'pos' : m === 'qr' ? 'transfer' : 'cash';

/* ---------- Formatters ---------- */
const KY_TZ = 'Asia/Bishkek';
const fmtNum = (n: number) =>
  new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 }).format(Number(n || 0));

function asUtcIfNaive(s: string): string {
  const hasTZ = /T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(s);
  return hasTZ ? s : `${s}Z`;
}

function fmtDate(s?: string | null): string | null {
  if (!s) return null;
  const safe = asUtcIfNaive(s);
  const d = new Date(safe);
  if (isNaN(d.getTime())) return s;
  const dtf = new Intl.DateTimeFormat('ru-RU', {
    timeZone: KY_TZ,
    year: '2-digit',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const parts = Object.fromEntries(dtf.formatToParts(d).map(p => [p.type, p.value]));
  return `${parts.day}.${parts.month}.${parts.year} ${parts.hour}:${parts.minute}`;
}

/* ---------- UI helpers ---------- */
function GlassCard({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={`rounded-2xl border border-white/60 bg-white/75 backdrop-blur-xl shadow-[0_16px_48px_rgba(31,38,135,0.16)] ${className}`}>
      {children}
    </div>
  );
}

const baseBtn =
  'px-3.5 py-2.5 rounded-xl text-[14px] transition focus:outline-none focus:ring-2 focus:ring-sky-200 disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap inline-flex items-center gap-2';
const blueGradBtn = `${baseBtn} text-white bg-[linear-gradient(90deg,#0B3B8A_0%,#1E3A8A_50%,#38BDF8_100%)] hover:opacity-95`;
const outlineBtn = `${baseBtn} border border-slate-300 bg-white/85 hover:bg-white`;
const softBtn = `${baseBtn} bg-white border border-slate-200 hover:bg-slate-50`;

function GBtn({
  children, onClick, disabled, variant = 'solid', type = 'button'
}: { children: React.ReactNode; onClick?: () => void; disabled?: boolean; variant?: 'solid' | 'outline' | 'soft'; type?: 'button' | 'submit'; }) {
  const cls = variant === 'solid' ? blueGradBtn : variant === 'soft' ? softBtn : outlineBtn;
  return <button type={type} onClick={onClick} disabled={disabled} className={cls}>{children}</button>;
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

function StatusPill({ status, status_ru }: { status: string; status_ru?: string }) {
  const label = status_ru ?? STATUS_RU[status] ?? status;
  let cls = 'bg-slate-50 text-slate-700 border-slate-200';
  if (status === 'READY') cls = 'bg-amber-50 text-amber-700 border-amber-200';
  if (status === 'DELIVERED') cls = 'bg-emerald-50 text-emerald-700 border-emerald-200';
  if (status === 'NEW') cls = 'bg-indigo-50 text-indigo-700 border-indigo-200';
  return <span className={`px-2.5 py-1 rounded-xl text-xs border ${cls}`}>{label}</span>;
}

const Th = ({
  label, onClick, active, dir, align = 'left', width,
}: { label: string; onClick?: () => void; active?: boolean; dir?: 'asc' | 'desc'; align?: 'left' | 'right'; width?: string }) => (
  <th className={`px-3.5 py-2.5 ${width || ''}`} style={{ textAlign: align }}>
    {onClick ? (
      <button onClick={onClick} className="inline-flex items-center gap-1 select-none text-[15px] font-semibold text-slate-700">
        {label}
        {active ? (dir === 'asc' ? <ChevronUp className="h-4 w-4 text-slate-500" /> : <ChevronDown className="h-4 w-4 text-slate-500" />) : null}
      </button>
    ) : (
      <span className="text-[15px] font-semibold text-slate-700">{label}</span>
    )}
  </th>
);

/* Единственная кнопка действия — «Оплата» */
const payBtn = `h-9 min-w-[116px] px-4 inline-flex items-center justify-center rounded-full text-[13px] font-semibold tracking-wide transition-all select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300 disabled:opacity-60 disabled:cursor-not-allowed shadow-[0_2px_10px_rgba(2,6,23,0.10)] hover:shadow-[0_12px_28px_rgba(2,6,23,0.15)] active:scale-[.98] text-white bg-[linear-gradient(90deg,#0B3B8A_0%,#1E3A8A_55%,#38BDF8_100%)]`;

/* ---------- Normalize ---------- */
function normalize(raw: RawRow): Row {
  const total = Number(raw.total_amount || 0);
  const paid = Number(raw.paid_amount || 0);

  const rawDebt = raw.debt ?? Math.max(total - paid, 0);
  const debt = Math.max(Number(rawDebt || 0), 0);

  const status = String(raw.status || 'NEW').toUpperCase();

  // нормализуем тип скидки
  const rawType = (raw.discount_type ?? '')
    .toString()
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace('_', '-');
  let dtype: Row['discount_type'] = 'none';
  if (rawType === 'percent') dtype = 'percent';
  else if (rawType === 'free-frame' || rawType === 'freeframe' || rawType === 'free') dtype = 'free-frame';

  const dperc = Number(raw.discount_percent ?? 0);
  const damt = Number(raw.discount_amount ?? 0);

  let discount_ru: string | null = null;
  if (dtype === 'free-frame') discount_ru = 'оправа бесплатно';
  else if (dtype === 'percent' && dperc > 0) discount_ru = `− ${dperc}%`;
  else if (damt > 0) discount_ru = `− ${fmtNum(damt)} с`;

  return {
    id: raw.order_no,
    order_no: raw.order_no,
    created_at: fmtDate(raw.created_at) ?? null,
    customer_name: raw.customer_name ?? null,
    phone: raw.customer_phone ?? null,
    branch_name: raw.branch_name ?? null,
    status,
    status_ru: STATUS_RU[status] ?? status,
    total_amount: total,
    paid_amount: paid,
    debt_amount: debt,

    discount_type: dtype,
    discount_percent: dperc,
    discount_amount: damt,
    discount_ru,
  };
}

/* ---------- Mobile Cards ---------- */
function MobileCards({
  rows, onOpen, onPay
}: { rows: Row[]; onOpen: (id: number) => void; onPay: (r: Row) => void; }) {
  if (!rows.length) return <div className="p-6 text-center text-slate-500">Пусто. Измени фильтры или добавь заказ.</div>;
  return (
    <div className="space-y-2">
      {rows.map(r => (
        <div key={r.order_no} className="rounded-2xl border border-white/60 bg-white/80 backdrop-blur p-3 shadow-sm">
          <div className="flex items-center justify-between">
            <button onClick={() => onOpen(r.order_no)} className="text-left">
              <div className="font-semibold leading-tight">{r.customer_name ?? '—'}</div>
              <div className="text-xs text-slate-500 mt-0.5">{r.created_at ?? '—'} • {r.branch_name ?? '—'}</div>
            </button>
            <StatusPill status={r.status} status_ru={r.status_ru} />
          </div>

          <div className="mt-2 grid grid-cols-3 gap-2 text-sm">
            <div>
              <div className="text-xs text-slate-500">Сумма</div>
              <div className="font-medium">{fmtNum(r.total_amount)}</div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Оплачено</div>
              <div className="font-medium">{fmtNum(r.paid_amount)}</div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Долг</div>
              <div className={`font-medium ${r.debt_amount > 0 ? 'text-red-600' : 'text-emerald-600'}`}>{fmtNum(r.debt_amount)}</div>
            </div>
          </div>

          {r.discount_ru && (
            <div className="mt-1">
              <span className="inline-block px-2 py-0.5 rounded-lg border text-[11px] bg-amber-50 border-amber-200 text-amber-700">
                Скидка: {r.discount_ru}
              </span>
            </div>
          )}

          <div className="mt-3 grid grid-cols-2 gap-2">
            <button onClick={() => onPay(r)} className={payBtn}>
              <CreditCard className="h-4 w-4 mr-1" />
              Оплата
            </button>
            <a
              href={r.phone ? `tel:${r.phone.replace(/\D/g, '')}` : '#'}
              className="h-9 rounded-full border border-slate-300 bg-white/90 flex items-center justify-center text-sm"
            >
              <Phone className="h-4 w-4 mr-1" />
              Звонок
            </a>
          </div>
        </div>
      ))}
    </div>
  );
}

/* ---------- Portal ---------- */
function Portal({ children }: { children: React.ReactNode }) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
  }, []);
  if (!mounted) return null;
  return createPortal(children, document.body);
}

/* ---------- Page ---------- */
export default function OrdersPage() {
  const sbRef = useRef<SupabaseClient | null>(null);

  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(false);

  const [q, setQ] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [branchFilter, setBranchFilter] = useState<string>('ALL');
  const [sortKey, setSortKey] = useState<'order_no' | 'created_at' | 'total_amount' | 'paid_amount' | 'debt_amount'>('order_no');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  const [qDebounced, setQDebounced] = useState('');
  useEffect(() => {
    const t = window.setTimeout(() => setQDebounced(q.trim().toLowerCase()), 250);
    return () => window.clearTimeout(t);
  }, [q]);

  useEffect(() => {
    sbRef.current = getSupabase();
    void load();
  }, []);

  async function load() {
    const sb = sbRef.current;
    if (!sb) return;
    setLoading(true);
    const { data, error } = await sb.from('orders_view').select('*').order('order_no', { ascending: false });
    setLoading(false);
    if (error) return toast.error(error.message);
    setRows(((data as RawRow[]) ?? []).map(normalize));
  }

  // Realtime
  const [selectedId, setSelectedId] = useState<number | null>(null);
  useEffect(() => {
    const sb = sbRef.current;
    if (!sb) return;
    const channel = sb
      .channel('orders-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, () => {
        load();
        if (selectedId) {
          loadOne(selectedId);
          loadPayments(selectedId);
        }
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'order_payments' }, () => {
        if (selectedId) {
          loadOne(selectedId);
          loadPayments(selectedId);
        }
        load();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'payments' }, () => {
        if (selectedId) {
          loadOne(selectedId);
          loadPayments(selectedId);
        }
        load();
      });
    channel.subscribe();
    return () => {
      sb.removeChannel(channel);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId]);

  const uniqueBranches = useMemo(() => {
    const s = new Set<string>();
    rows.forEach(r => r.branch_name && s.add(r.branch_name));
    return Array.from(s).sort((a, b) => a.localeCompare(b));
  }, [rows]);

  const filtered = useMemo(() => {
    let arr = rows.slice();
    if (statusFilter !== 'ALL') arr = arr.filter(r => r.status === statusFilter);
    if (branchFilter !== 'ALL') arr = arr.filter(r => r.branch_name === branchFilter);
    if (qDebounced) {
      arr = arr.filter(r => {
        const name = (r.customer_name || '').toLowerCase();
        const ord = String(r.order_no).toLowerCase();
        const phone = (r.phone || '').toLowerCase();
        return name.includes(qDebounced) || ord.includes(qDebounced) || phone.includes(qDebounced);
      });
    }
    arr.sort((a: any, b: any) => {
      const key = sortKey;

      if (key === 'created_at') {
        const pa = a.created_at ?? '';
        const pb = b.created_at ?? '';
        const norm = (s: string) =>
          s ? `${s.slice(6, 8)}${s.slice(3, 5)}${s.slice(0, 2)}${s.slice(9, 11)}${s.slice(12, 14)}` : '';
        const fa = norm(pa),
          fb = norm(pb);
        if (fa < fb) return sortDir === 'asc' ? -1 : 1;
        if (fa > fb) return sortDir === 'asc' ? 1 : -1;
        return 0;
      }

      const av = (a as any)[key] ?? '';
      const bv = (b as any)[key] ?? '';
      if (av < bv) return sortDir === 'asc' ? -1 : 1;
      if (av > bv) return sortDir === 'asc' ? 1 : -1;
      return 0;
    });
    return arr;
  }, [rows, qDebounced, statusFilter, branchFilter, sortKey, sortDir]);

  function toggleSort(key: typeof sortKey) {
    if (key === sortKey) setSortDir(d => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setSortKey(key);
      setSortDir('asc');
    }
  }

  /* ---------- Actions ---------- */
  async function markDelivered(id: number) {
    const sb = sbRef.current;
    if (!sb) return;
    const { error } = await sb.rpc('mark_delivered', { order_id: id });
    if (error) return toast.error(error.message);
    toast.success('Статус: ВЫДАНО');
    await reloadAround(id);
  }
  async function reloadAround(id: number) {
    await Promise.all([load(), loadOne(id), loadPayments(id)]);
  }

  /* ---------- Details + Payments ---------- */
  const [open, setOpen] = useState(false);
  const [detail, setDetail] = useState<Row | null>(null);
  const [payments, setPayments] = useState<PaymentRow[]>([]);
  const [paymentsLoading, setPaymentsLoading] = useState(false);

  function handleCloseDetails() {
    setOpen(false);
    setSelectedId(null);
    setDetail(null);
    setPayments([]);
    setPaymentsLoading(false);
  }

  async function openDetails(id: number) {
    setSelectedId(id);
    setOpen(true);
    setDetail(null);
    await loadOne(id);
    await loadPayments(id);
  }

  async function loadOne(id: number) {
    const sb = sbRef.current;
    if (!sb) return;
    const { data, error } = await sb.from('orders_view').select('*').eq('order_no', id).single();
    if (error) {
      toast.error(error.message);
      return;
    }
    setDetail(normalize(data as RawRow));
  }

  async function loadPayments(orderId: number) {
    const sb = sbRef.current;
    if (!sb) return;
    setPaymentsLoading(true);
    const { data, error } = await sb
      .from('order_payments_view')
      .select('*')
      .eq('order_no', orderId)
      .order('payment_id', { ascending: false });
    if (error) {
      toast.error(error.message);
      setPaymentsLoading(false);
      return;
    }
    const rows = ((data as PaymentRow[]) || []).map(p => ({
      ...p,
      created_at: fmtDate(p.created_at) ?? p.created_at,
    }));
    setPayments(rows);
    setPaymentsLoading(false);
  }

  /* ---------- Pay modal ---------- */
  const [payOpen, setPayOpen] = useState(false);
  const [payOrder, setPayOrder] = useState<Row | null>(null);

  const [paySum1, setPaySum1] = useState<string>(''); // сумма 1
  const [payMethod1, setPayMethod1] = useState<PayMethodUi>('cash');

  const [paySum2, setPaySum2] = useState<string>(''); // сумма 2
  const [payMethod2, setPayMethod2] = useState<PayMethodUi>('card');

  const [payLoading, setPayLoading] = useState(false);

  function openPayModal(r: Row) {
    setPayOrder(r);
    setPaySum1('');
    setPayMethod1('cash');
    setPaySum2('');
    setPayMethod2('card');
    setPayOpen(true);
  }

  // синхронизация payOrder с актуальным rows (realtime, ручные обновления)
  useEffect(() => {
    if (!payOrder) return;
    const fresh = rows.find(r => r.order_no === payOrder.order_no);
    if (!fresh) return;

    if (
      fresh.total_amount !== payOrder.total_amount ||
      fresh.paid_amount !== payOrder.paid_amount ||
      fresh.debt_amount !== payOrder.debt_amount ||
      fresh.status !== payOrder.status
    ) {
      setPayOrder(fresh);
    }
  }, [rows, payOrder]);

  async function submitPayment() {
    const sb = sbRef.current;
    if (!sb || !payOrder) return;

    const parse = (s: string) => {
      const v = parseFloat(String(s).replace(',', '.').trim());
      return Number.isFinite(v) && v > 0 ? v : 0;
    };

    const a1 = parse(paySum1);
    const a2 = parse(paySum2);
    const totalInput = a1 + a2;

    const debtNow = Math.max(
      payOrder.debt_amount ?? Math.max(payOrder.total_amount - payOrder.paid_amount, 0),
      0
    );

    // Нулевая "оплата" для выдачи, если долга уже нет
    if (totalInput === 0) {
      if (debtNow === 0) {
        await markDelivered(payOrder.order_no);
        setPayOpen(false);
        return;
      } else {
        return toast.error('Введите сумму больше 0. У заказа есть долг.');
      }
    }

    // Ограничиваем суммарно долг
    let remaining = debtNow;
    const p1 = Math.min(a1, remaining);
    remaining -= p1;
    const p2 = Math.min(a2, remaining);
    remaining -= p2;

    setPayLoading(true);

    try {
      if (p1 > 0) {
        const { error } = await sb.rpc('add_payment', {
          p_order_id: payOrder.order_no,
          p_amount: p1,
          p_method: uiToDb(payMethod1),
        });
        if (error) throw error;
      }
      if (p2 > 0) {
        const { error } = await sb.rpc('add_payment', {
          p_order_id: payOrder.order_no,
          p_amount: p2,
          p_method: uiToDb(payMethod2),
        });
        if (error) throw error;
      }
    } catch (e: any) {
      setPayLoading(false);
      return toast.error(e?.message ?? 'Не удалось провести оплату');
    }

    setPayLoading(false);
    toast.success(`Оплата: ${fmtNum(p1 + p2)}`);
    setPayOpen(false);

    // обновляем конкретный заказ и платежи
    const fresh = await sb
      .from('orders_view')
      .select('*')
      .eq('order_no', payOrder.order_no)
      .single();

    if (!fresh.error && fresh.data) {
      const norm = normalize(fresh.data as RawRow);
      setRows(prev => prev.map(r => (r.order_no === norm.order_no ? norm : r)));
      setPayOrder(norm);
      setDetail(d => (d && d.order_no === norm.order_no ? norm : d));
    }

    await loadPayments(payOrder.order_no);

    // если долг погашен — выдаём
    const left = Math.max(remaining, 0);
    if (left <= 0) {
      await markDelivered(payOrder.order_no);
    }
  }

  return (
    <div className="min-h-[100dvh] relative">
      <RequireShiftOpen />

      {/* фон */}
      <div className="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
        <div
          className="absolute -top-44 -left-44 w-[560px] h-[560px] rounded-full blur-3xl opacity-40"
          style={{
            background:
              'radial-gradient(35% 35% at 50% 50%, rgba(56,189,248,0.85) 0%, rgba(56,189,248,0) 70%)',
          }}
        />
        <div
          className="absolute -right-48 top-[20%] w-[520px] h-[520px] rounded-full blur-3xl opacity-35"
          style={{
            background:
              'radial-gradient(35% 35% at 50% 50%, rgba(99,102,241,0.9) 0%, rgba(99,102,241,0) 70%)',
          }}
        />
        <div
          className="absolute left-1/3 bottom-[-140px] w-[420px] h-[420px] rounded-full blur-3xl opacity-35"
          style={{
            background:
              'radial-gradient(35% 35% at 50% 50%, rgba(59,130,246,0.8) 0%, rgba(59,130,246,0) 70%)',
          }}
        />
        <div
          className="absolute inset-0 opacity-90"
          style={{
            background:
              'linear-gradient(180deg, rgba(255,255,255,0.94) 0%, rgba(239,246,255,0.9) 35%, rgba(255,255,255,0.94) 100%)',
          }}
        />
      </div>

      <div className="mx-auto max-w-7xl p-6 space-y-4">
        {/* Заголовок + тулбар */}
        <GlassCard className="px-4 py-3">
          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <div className="flex items-center gap-3">
              <div className="grid h-10 w-10 place-items-center rounded-xl bg-indigo-600 text-white shadow">
                <Building2 className="h-5 w-5" />
              </div>
              <div>
                <div className="text-xl font-semibold bg-gradient-to-r from-sky-600 to-indigo-600 bg-clip-text text-transparent">
                  Заказы
                </div>
                <div className="text-xs text-slate-500">Интерфейс для оплат и выдач. Красиво, быстро, без боли.</div>
              </div>
            </div>
            <div className="flex flex-col items-start gap-2 md:flex-row md:items-center md:gap-3 md:justify-end">
              <TopNav />
              <div className="flex flex-wrap items-center gap-2 md:justify-end">
                <GBtn variant="outline" onClick={load}>
                  <RefreshCw className="h-4 w-4" /> Обновить
                </GBtn>
              </div>
            </div>
          </div>
        </GlassCard>

        {/* Фильтры */}
        <GlassCard className="p-3">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
            <div className="md:col-span-5 relative">
              <Input
                value={q}
                onChange={e => setQ(e.target.value)}
                placeholder="Поиск: № заказа, ФИО, телефон"
                className="pl-10"
              />
              <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            </div>
            <div className="md:col-span-3">
              <Select value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
                <option value="ALL">Все статусы</option>
                {FILTER_STATUSES.map(s => (
                  <option key={s} value={s}>
                    {STATUS_RU[s]}
                  </option>
                ))}
              </Select>
            </div>
            <div className="md:col-span-3">
              <Select value={branchFilter} onChange={e => setBranchFilter(e.target.value)}>
                <option value="ALL">Все филиалы</option>
                {uniqueBranches.map(b => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </Select>
            </div>
            <div className="md:col-span-1 flex justify-end">
              <GBtn
                variant="outline"
                onClick={() => {
                  setQ('');
                  setStatusFilter('ALL');
                  setBranchFilter('ALL');
                }}
              >
                <Filter className="h-4 w-4" /> Сбросить
              </GBtn>
            </div>
          </div>
        </GlassCard>

        {/* Сводка */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <GlassCard className="px-5 h-20 flex items-center justify-between">
            <div className="text-[13px] text-slate-600">Итого</div>
            <div className="text-2xl font-extrabold tabular-nums bg-gradient-to-r from-sky-600 to-indigo-600 bg-clip-text text-transparent">
              {fmtNum(filtered.reduce((s, r) => s + Number(r.total_amount || 0), 0))}
            </div>
          </GlassCard>
          <GlassCard className="px-5 h-20 flex items-center justify-between">
            <div className="text-[13px] text-slate-600">Оплачено</div>
            <div className="text-2xl font-extrabold tabular-nums bg-gradient-to-r from-sky-600 to-indigo-600 bg-clip-text text-transparent">
              {fmtNum(filtered.reduce((s, r) => s + Number(r.paid_amount || 0), 0))}
            </div>
          </GlassCard>
          <GlassCard className="px-5 h-20 flex items-center justify-between">
            <div className="text-[13px] text-slate-600">Долг</div>
            <div className="text-2xl font-extrabold tabular-nums bg-gradient-to-r from-sky-600 to-indigo-600 bg-clip-text text-transparent">
              {fmtNum(filtered.reduce((s, r) => s + Number(r.debt_amount || 0), 0))}
            </div>
          </GlassCard>
        </div>

        {/* Мобилка */}
        <div className="md:hidden">
          <MobileCards rows={filtered} onOpen={openDetails} onPay={openPayModal} />
        </div>

        {/* Таблица */}
        <div className="hidden md:block">
          <GlassCard className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="min-w-full table-fixed text-[14px]">
                <thead className="bg-white/80 backdrop-blur sticky top-0 z-10">
                  <tr className="text-left">
                    <Th
                      label="Создан"
                      onClick={() => toggleSort('created_at')}
                      active={sortKey === 'created_at'}
                      dir={sortDir}
                      width="w-36"
                    />
                    <Th label="Клиент" width="w-44" />
                    <Th label="Телефон" width="w-40" />
                    <Th label="Филиал" width="w-28" />
                    <Th label="Статус" width="w-24" />
                    <Th
                      align="right"
                      label="Сумма"
                      onClick={() => toggleSort('total_amount')}
                      active={sortKey === 'total_amount'}
                      dir={sortDir}
                      width="w-20"
                    />
                    <Th
                      align="right"
                      label="Оплачено"
                      onClick={() => toggleSort('paid_amount')}
                      active={sortKey === 'paid_amount'}
                      dir={sortDir}
                      width="w-24"
                    />
                    <Th
                      align="right"
                      label="Долг"
                      onClick={() => toggleSort('debt_amount')}
                      active={sortKey === 'debt_amount'}
                      dir={sortDir}
                      width="w-20"
                    />
                    <Th align="right" label="Скидка" width="w-24" />
                    <Th label="Действия" width="w-[150px]" align="right" />
                  </tr>
                </thead>
                <tbody className="align-middle">
                  {loading &&
                    Array.from({ length: 6 }).map((_, i) => (
                      <tr key={`skel-${i}`} className="border-t border-white/60">
                        <td className="px-3.5 py-3" colSpan={10}>
                          <div className="h-5 w-full bg-slate-200/60 rounded animate-pulse" />
                        </td>
                      </tr>
                    ))}

                  {!loading &&
                    filtered.map(r => (
                      <tr key={r.order_no} className="border-t border-white/60 hover:bg-white/65">
                        <td
                          className="px-3.5 py-3 w-36 whitespace-nowrap text-slate-700 cursor-pointer"
                          onClick={() => openDetails(r.order_no)}
                        >
                          {r.created_at ?? '—'}
                        </td>
                        <td
                          className="px-3.5 py-3 w-44 cursor-pointer truncate"
                          onClick={() => openDetails(r.order_no)}
                          title={r.customer_name ?? ''}
                        >
                          {r.customer_name ?? '—'}
                        </td>
                        <td className="px-3.5 py-3 w-40 truncate">
                          {r.phone ? (
                            <a
                              className="text-sky-700 hover:underline inline-flex items-center gap-1"
                              href={`tel:${r.phone.replace(/\D/g, '')}`}
                            >
                              <Phone className="h-3.5 w-3.5" />
                              {r.phone}
                            </a>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td className="px-3.5 py-3 w-28 truncate" title={r.branch_name ?? ''}>
                          {r.branch_name ?? '—'}
                        </td>
                        <td className="px-3.5 py-3 w-24">
                          <StatusPill status={r.status} status_ru={r.status_ru} />
                        </td>

                        <td className="px-3.5 py-3 w-20 text-right tabular-nums font-medium">
                          {fmtNum(r.total_amount)}
                        </td>
                        <td className="px-3.5 py-3 w-24 text-right tabular-nums font-medium">
                          {fmtNum(r.paid_amount)}
                        </td>
                        <td
                          className={`px-3.5 py-3 w-20 text-right tabular-nums ${
                            r.debt_amount > 0 ? 'text-red-600 font-semibold' : 'text-slate-600'
                          }`}
                        >
                          {fmtNum(r.debt_amount)}
                        </td>

                        <td className="px-3.5 py-3 w-24 text-right">
                          {r.discount_ru ? (
                            <span className="inline-block px-2 py-0.5 rounded-lg border text-[12px] bg-amber-50 border-amber-200 text-amber-700">
                              {r.discount_ru}
                            </span>
                          ) : (
                            '—'
                          )}
                        </td>

                        <td className="px-3.5 py-3 w-[150px]">
                          <div className="flex justify-end">
                            <button className={payBtn} onClick={() => openPayModal(r)}>
                              <CreditCard className="h-4 w-4 mr-1" /> Оплата
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}

                  {!loading && !filtered.length && (
                    <tr>
                      <td colSpan={10} className="px-3.5 py-10 text-center text-slate-500">
                        Пусто. Измени фильтры или добавь заказ.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </GlassCard>
        </div>

        {/* Детали */}
        <DetailsDrawer
          open={open}
          onClose={handleCloseDetails}
          detail={detail}
          payments={payments}
          paymentsLoading={paymentsLoading}
        />

        {/* Pay modal */}
        <PayModal
          open={payOpen}
          onClose={() => setPayOpen(false)}
          order={payOrder}
          sum1={paySum1}
          setSum1={setPaySum1}
          method1={payMethod1}
          setMethod1={setPayMethod1}
          sum2={paySum2}
          setSum2={setPaySum2}
          method2={payMethod2}
          setMethod2={setPayMethod2}
          loading={payLoading}
          onSubmit={submitPayment}
        />
      </div>
    </div>
  );
}

/* ---------- Drawer ---------- */
function DetailsDrawer({
  open, onClose, detail, payments, paymentsLoading
}: {
  open: boolean;
  onClose: () => void;
  detail: Row | null;
  payments: PaymentRow[];
  paymentsLoading: boolean;
}) {
  if (!open) return null;
  return (
    <Portal>
      <div className="fixed inset-0 z-[70]">
        <div className="absolute inset-0 bg-black/40" onClick={onClose} />
        <div className="absolute right-0 top-0 h-full w-full sm:w-[460px] bg-white/85 backdrop-blur-md shadow-2xl border-l border-white/60 overflow-y-auto transition-transform duration-300 translate-x-0">
          <div className="p-4 flex items-center justify-between border-b border-white/60 bg-gradient-to-r from-sky-600 to-indigo-600 text-white">
            <div className="font-semibold">Детали заказа</div>
            <button
              className="bg-white/90 text-slate-800 px-3 py-2 rounded-lg hover:bg-white inline-flex items-center gap-2"
              onClick={onClose}
            >
              <X className="h-4 w-4" /> Закрыть
            </button>
          </div>
          <div className="p-4 space-y-3">
            {!detail && <div className="text-slate-500">Загрузка…</div>}
            {detail && (
              <>
                <GlassCard className="p-3">
                  <div className="text-sm text-slate-500">Номер</div>
                  <div className="text-lg font-semibold">
                    {`ORD-${new Date().getFullYear().toString().slice(2)}-${String(detail.order_no).padStart(5, '0')}`}
                  </div>
                  <div className="mt-1 text-xs text-slate-500">Создан: {detail.created_at ?? '—'}</div>
                </GlassCard>

                <div className="grid grid-cols-2 gap-3">
                  <GlassCard className="p-3">
                    <div className="text-xs text-slate-500">Клиент</div>
                    <div className="text-sm">{detail.customer_name ?? '—'}</div>
                  </GlassCard>
                  <GlassCard className="p-3">
                    <div className="text-xs text-slate-500">Телефон</div>
                    <div className="text-sm">{detail.phone ?? '—'}</div>
                  </GlassCard>
                  <GlassCard className="p-3">
                    <div className="text-xs text-slate-500">Филиал</div>
                    <div className="text-sm">{detail.branch_name ?? '—'}</div>
                  </GlassCard>
                  <GlassCard className="p-3">
                    <div className="text-xs text-slate-500">Статус</div>
                    <div className="mt-1">
                      <StatusPill status={detail.status} status_ru={detail.status_ru} />
                    </div>
                  </GlassCard>
                </div>

                <GlassCard className="p-3">
                  <div className="grid grid-cols-3 gap-2 text-sm">
                    <div>
                      <div className="text-xs text-slate-500">Сумма</div>
                      <div className="font-medium">{fmtNum(detail.total_amount)}</div>
                    </div>
                    <div>
                      <div className="text-xs text-slate-500">Оплачено</div>
                      <div className="font-medium">{fmtNum(detail.paid_amount)}</div>
                    </div>
                    <div>
                      <div className="text-xs text-slate-500">Долг</div>
                      <div className={`font-medium ${detail.debt_amount > 0 ? 'text-red-600' : ''}`}>
                        {fmtNum(detail.debt_amount)}
                      </div>
                    </div>
                  </div>
                  <div className="mt-2 text-sm">
                    <div className="text-xs text-slate-500">Скидка</div>
                    <div>{detail.discount_ru ?? '—'}</div>
                  </div>
                </GlassCard>

                <GlassCard className="p-3">
                  <div className="text-sm font-medium mb-2">История оплат</div>
                  {paymentsLoading && <div className="text-sm text-slate-500">Загрузка…</div>}
                  {!paymentsLoading && !payments?.length && (
                    <div className="text-sm text-slate-500">Ещё нет оплат</div>
                  )}
                  {!paymentsLoading && !!payments?.length && (
                    <div className="space-y-2">
                      {payments.map(p => (
                        <div
                          key={p.payment_id}
                          className="flex items-center justify-between gap-2 text-sm"
                        >
                          <div className="flex items-center gap-2">
                            <span className="px-2 py-0.5 rounded-lg border text-xs bg-white/70">
                              {PAY_LABEL_DB[p.method]}
                            </span>
                            <span className="text-slate-600">{p.created_at}</span>
                          </div>
                          <div className="font-medium">{fmtNum(p.amount)}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </GlassCard>
              </>
            )}
          </div>
        </div>
      </div>
    </Portal>
  );
}

/* ---------- Pay Modal ---------- */
function PayModal({
  open, onClose, order,
  sum1, setSum1, method1, setMethod1,
  sum2, setSum2, method2, setMethod2,
  loading, onSubmit
}: {
  open: boolean;
  onClose: () => void;
  order: Row | null;
  sum1: string;
  setSum1: (v: string) => void;
  method1: PayMethodUi;
  setMethod1: (v: PayMethodUi) => void;
  sum2: string;
  setSum2: (v: string) => void;
  method2: PayMethodUi;
  setMethod2: (v: PayMethodUi) => void;
  loading: boolean;
  onSubmit: () => void;
}) {
  if (!open) return null;

  const parseVal = (s: string) => {
    const v = parseFloat(String(s).replace(',', '.'));
    return Number.isFinite(v) ? v : 0;
  };
  const add = (setter: (v: string) => void, current: string, n: number) => {
    const next = parseVal(current) + n;
    setter(String(next));
  };
  const fillDebt = (setter: (v: string) => void) => {
    const val = order ? Math.max(Number(order.debt_amount || 0), 0) : 0;
    setter(String(val));
  };

  return (
    <Portal>
      <div className="fixed inset-0 z-[100]">
        <div className="absolute inset-0 bg-black/35" onClick={onClose} />
        <div className="absolute left-1/2 top-1/2 w-[92%] max-w-md -translate-x-1/2 -translate-y-1/2">
          <div className="rounded-2xl overflow-hidden shadow-[0_24px_72px_rgba(2,6,23,0.25)] border border-white/60 bg-white/80 backdrop-blur-xl">
            <div className="px-4 py-3 bg-[linear-gradient(90deg,#0B3B8A_0%,#1E3A8A_55%,#38BDF8_100%)] text-white">
              <div className="text-[18px] font-semibold">Оплата</div>
              <div className="text-sm opacity-90">
                {order
                  ? `Заказ ORD-${new Date().getFullYear().toString().slice(2)}-${String(order.order_no).padStart(
                      5,
                      '0'
                    )}`
                  : '—'}
              </div>
            </div>

            <div className="p-4">
              <div className="grid grid-cols-3 gap-2 mb-3 text-sm">
                <div className="p-2 rounded-xl border border-white/60 bg-white/75">
                  Сумма: <b>{order ? fmtNum(order.total_amount) : '—'}</b>
                </div>
                <div className="p-2 rounded-xl border border-white/60 bg-white/75">
                  Оплачено: <b>{order ? fmtNum(order.paid_amount) : '—'}</b>
                </div>
                <div className="p-2 rounded-xl border border-white/60 bg-white/75">
                  Долг:{' '}
                  <b className={`${order && order.debt_amount > 0 ? 'text-red-600' : ''}`}>
                    {order ? fmtNum(order.debt_amount) : '—'}
                  </b>
                </div>
              </div>

              {order?.discount_ru && (
                <div className="mb-3 text-xs text-amber-700 bg-amber-50 border border-amber-200 px-2 py-1 rounded-lg inline-flex items-center gap-1">
                  <CreditCard className="h-3.5 w-3.5" /> Скидка по заказу: {order.discount_ru}
                </div>
              )}

              {/* Оплата 1 */}
              <div className="mb-3">
                <label className="block text-sm font-medium mb-1">Метод оплаты 1</label>
                <div className="grid grid-cols-5 gap-2">
                  <div className="col-span-3">
                    <select
                      value={method1}
                      onChange={e => setMethod1(e.target.value as PayMethodUi)}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white/85 focus:ring-2 focus:ring-sky-200"
                    >
                      <option value="cash">{PAY_LABEL_UI.cash}</option>
                      <option value="card">{PAY_LABEL_UI.card}</option>
                      <option value="qr">{PAY_LABEL_UI.qr}</option>
                    </select>
                  </div>
                  <div className="col-span-2">
                    <Input
                      inputMode="numeric"
                      placeholder="Сумма"
                      value={sum1}
                      onChange={e => setSum1(e.target.value.replace(',', '.'))}
                    />
                  </div>
                </div>
                <div className="mt-2 flex flex-wrap gap-2">
                  <button
                    className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 hover:bg-slate-50"
                    onClick={() => add(setSum1, sum1, 500)}
                  >
                    +500
                  </button>
                  <button
                    className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 hover:bg-slate-50"
                    onClick={() => add(setSum1, sum1, 1000)}
                  >
                    +1000
                  </button>
                  <button
                    className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 hover:bg-slate-50"
                    onClick={() => fillDebt(setSum1)}
                  >
                    Весь долг
                  </button>
                </div>
              </div>

              {/* Оплата 2 */}
              <div className="mb-4">
                <label className="block text-sm font-medium mb-1">Метод оплаты 2 (при необходимости)</label>
                <div className="grid grid-cols-5 gap-2">
                  <div className="col-span-3">
                    <select
                      value={method2}
                      onChange={e => setMethod2(e.target.value as PayMethodUi)}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white/85 focus:ring-2 focus:ring-sky-200"
                    >
                      <option value="cash">{PAY_LABEL_UI.cash}</option>
                      <option value="card">{PAY_LABEL_UI.card}</option>
                      <option value="qr">{PAY_LABEL_UI.qr}</option>
                    </select>
                  </div>
                  <div className="col-span-2">
                    <Input
                      inputMode="numeric"
                      placeholder="Сумма"
                      value={sum2}
                      onChange={e => setSum2(e.target.value.replace(',', '.'))}
                    />
                  </div>
                </div>
              </div>

              <div className="text-xs text-slate-500 mb-3">
                Если у заказа долг 0, можно подтвердить с суммой 0 — заказ перейдёт в статус «ВЫДАНО».
              </div>

              <div className="flex justify-end gap-2">
                <button
                  className="px-4 py-3 rounded-xl border border-slate-300 bg-white/90 hover:bg-white text-[15px] inline-flex items-center gap-2"
                  onClick={onClose}
                  disabled={loading}
                >
                  <X className="h-4 w-4" /> Отмена
                </button>
                <button
                  className="px-5 py-3 rounded-xl text-[15px] font-semibold bg-[linear-gradient(90deg,#0B3B8A_0%,#1E3A8A_55%,#38BDF8_100%)] text-white disabled:opacity-50 inline-flex items-center gap-2"
                  onClick={onSubmit}
                  disabled={loading || !order}
                >
                  {loading ? 'Обработка…' : (
                    <>
                      <CheckCircle2 className="h-4 w-4" /> Подтвердить оплату
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </Portal>
  );
}
