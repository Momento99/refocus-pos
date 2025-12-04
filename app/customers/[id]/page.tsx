'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'next/navigation';
import getSupabase from '@/lib/supabaseClient';
import toast, { Toaster } from 'react-hot-toast';
import TopNav from '@/components/pos/TopNav';

/* ========== Types ========== */
type CustomerStatsRow = {
  customer_id: number;
  full_name: string | null;
  phone: string | null;
  orders_count: number | null;
  total_amount: number | null;
  paid_amount: number | null;
  debt: number | null;
  last_order_at: string | null;
  next_check_at?: string | null;
  birthday?: string | null;
};

type ProfileRow = { birthdate: string | null; gender: string | null };
type CustomersTableRow = { birth_date: string | null; gender: string | null };

type OrderRow = {
  order_no: number;
  customer_id?: number;
  customer_name: string | null;
  customer_phone: string | null;
  branch_name: string | null;
  status: string | null;
  total_amount: number;
  paid_amount: number;
  debt: number;
  created_at: string;
  created_at_fmt?: string;
  customer_birth_date?: string | null;
  customer_gender?: string | null;
};

type PaymentRow = {
  id: number;
  order_id: number;
  amount: number;
  method: string | null;
  created_at: string;
  created_at_fmt?: string;
};

type NoteRow = {
  id: number;
  customer_id: number;
  body: string;
  author: string | null;
  created_at: string;
};

/* ========== Utils ========== */
const fmtNum = (n?: number | null) =>
  typeof n === 'number' ? new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 }).format(n) : '—';

function parseAnyDate(v?: string | null): Date | null {
  if (!v) return null;
  const s = String(v).trim();
  if (!s) return null;
  const direct = new Date(s);
  if (!Number.isNaN(direct.getTime())) return direct;

  let m = s.match(/^(\d{1,2})[.\-/](\d{1,2})[.\-/](\d{4})$/); // DD.MM.YYYY etc.
  if (m) {
    const d = new Date(+m[3], +m[2] - 1, +m[1]);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  m = s.match(/^(\d{4})[.\-/](\d{1,2})[.\-/](\d{1,2})$/); // YYYY-MM-DD as plain
  if (m) {
    const d = new Date(+m[1], +m[2] - 1, +m[3]);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

const fmtDateTime = (iso?: string | null) => {
  const d = parseAnyDate(iso);
  if (!d) return '—';
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yy = d.getFullYear();
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  return `${dd}.${mm}.${yy} ${hh}:${mi}`;
};

const fmtDate = (iso?: string | null) => {
  const d = parseAnyDate(iso);
  if (!d) return '—';
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yy = d.getFullYear();
  return `${dd}.${mm}.${yy}`;
};

const normalizeGender = (g?: string | null) => {
  if (!g) return null;
  const s = g.toString().trim().toLowerCase();
  if (['m', 'м', 'male', 'муж', 'мужчина'].includes(s)) return 'М';
  if (['f', 'ж', 'female', 'жен', 'женщина'].includes(s)) return 'Ж';
  return g;
};

const digits = (s?: string | null) => (s ? s.replace(/\D/g, '') : '');

/* часы и адреса, если захочешь — распиши */
const HOURS = '10:00–17:00';
const BRANCH_ADDRESS: Record<string, string> = {
  // 'Кант': 'Кант, ул. ...',
};

/* UI */
const Glass = ({ children, className = '' }: { children: React.ReactNode; className?: string }) => (
  <div className={`rounded-2xl border border-white/60 bg-white/70 backdrop-blur-xl shadow-[0_16px_48px_rgba(31,38,135,0.16)] ${className}`}>{children}</div>
);

const Chip = ({ active, onClick, children }: { active?: boolean; onClick?: () => void; children: React.ReactNode }) => (
  <button
    onClick={onClick}
    type="button"
    className={
      active
        ? 'h-9 px-3 rounded-full text-[13px] font-semibold text-white bg-gradient-to-r from-sky-600 to-indigo-600 shadow-[0_6px_18px_rgba(2,6,23,0.18)]'
        : 'h-9 px-3 rounded-full text-[13px] font-semibold text-slate-700 border border-slate-300 bg-white/85 hover:bg-white'
    }
  >
    {children}
  </button>
);

const Pill = ({ tone = 'slate', children }: { tone?: 'slate' | 'green' | 'blue' | 'amber' | 'red'; children: React.ReactNode }) => {
  const map: Record<string, string> = {
    slate: 'bg-slate-100 text-slate-700 border-slate-200',
    green: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    blue: 'bg-sky-50 text-sky-700 border-sky-200',
    amber: 'bg-amber-50 text-amber-700 border-amber-200',
    red: 'bg-rose-50 text-rose-700 border-rose-200'
  };
  return <span className={`px-2.5 py-1 rounded-full text-xs border ${map[tone]}`}>{children}</span>;
};

const ActionBtn = ({ children, onClick }: { children: React.ReactNode; onClick?: () => void }) => (
  <button
    type="button"
    onClick={onClick}
    className="h-9 px-3 inline-flex items-center justify-center rounded-full text-[13px] font-semibold text-white
               bg-gradient-to-r from-sky-500 via-indigo-500 to-violet-500 shadow-[0_2px_10px_rgba(2,6,23,0.08)]
               hover:shadow-[0_10px_24px_rgba(2,6,23,0.12)] active:scale-[.98]"
  >
    {children}
  </button>
);

/* Шаблон текста */
function composeWhatsAppText(opts: { name?: string | null; branch?: string | null; debt?: number | null }) {
  const name = (opts.name || '').trim();
  const branch = (opts.branch || '').trim();
  const debt = Math.max(Number(opts.debt || 0), 0);
  const address = branch && BRANCH_ADDRESS[branch] ? `, адрес: ${BRANCH_ADDRESS[branch]}` : branch ? `, филиал «${branch}»` : '';
  const debtLine = debt > 0 ? `Остаток по заказу: ${fmtNum(debt)} сом.` : 'Заказ полностью оплачен.';

  return (
    `Здравствуйте${name ? ', ' + name : ''}! Ваши очки готовы к выдаче.\n` +
    `Забрать можно в нашем филиале Refocus${address}.\n` +
    `График работы: ${HOURS}.\n` +
    `${debtLine}\n` +
    `Если что-то нужно уточнить — можете ответить прямо здесь.`
  );
}

/* Открытие WhatsApp: сначала deep-link (в т.ч. Business), потом фолбэк в Web + копия в буфер */
async function openWhatsAppWithTemplate(phoneRaw: string, text: string) {
  const phone = digits(phoneRaw);
  if (!phone) {
    toast.error('У клиента нет номера телефона');
    return;
  }
  const enc = encodeURIComponent(text);

  // На всякий случай положим в буфер, если десктопное приложение проигнорирует текст.
  try {
    await navigator.clipboard?.writeText(text);
  } catch {
    /* не критично */
  }

  const deepLinks = [
    `whatsapp://send?phone=${phone}&text=${enc}`,
    `whatsapp-business://send?phone=${phone}&text=${enc}`,
    // запасные варианты — некоторые сборки странно парсят параметры
    `whatsapp://send?text=${enc}&phone=${phone}`,
    `whatsapp-business://send?text=${enc}&phone=${phone}`
  ];

  let tried = 0;
  const tryNext = () => {
    if (tried >= deepLinks.length) {
      // гарантированный вариант с шаблоном
      const web = `https://web.whatsapp.com/send?phone=${phone}&text=${enc}`;
      window.open(web, '_blank', 'noopener,noreferrer');
      return;
    }
    const link = deepLinks[tried++];
    // навигируем
    window.location.href = link;

    // если вкладка осталась видимой, значит протокол не перехвачен — пробуем следующий
    setTimeout(() => {
      if (document.visibilityState === 'visible') tryNext();
    }, 700);
  };

  tryNext();
}

/* ========== Page ========== */
export default function CustomerPage() {
  const params = useParams<{ id: string }>();
  const customerId = Number(params?.id);

  const [loading, setLoading] = useState(true);
  const [summary, setSummary] = useState<CustomerStatsRow | null>(null);
  const [birthDate, setBirthDate] = useState<string | null>(null);
  const [gender, setGender] = useState<string | null>(null);

  const [orders, setOrders] = useState<OrderRow[]>([]);
  const [payments, setPayments] = useState<PaymentRow[]>([]);
  const [notes, setNotes] = useState<NoteRow[]>([]);
  const [tab, setTab] = useState<'summary' | 'orders' | 'payments' | 'notes'>('summary');
  const [noteDraft, setNoteDraft] = useState('');

  const lastReqRef = useRef(0);

  useEffect(() => {
    if (!Number.isFinite(customerId)) return;

    const thisReq = Date.now();
    lastReqRef.current = thisReq;

    async function loadAll() {
      try {
        setLoading(true);
        const sb = getSupabase();

        const statsQ = sb.from('customer_stats').select('*').eq('customer_id', customerId).maybeSingle();
        const profileQ = sb.from('customer_profile_view').select('birthdate, gender').eq('customer_id', customerId).maybeSingle();
        const customersRowQ = sb.from('customers').select('birth_date, gender').eq('id', customerId).maybeSingle();
        const ordersQ = sb.from('customer_orders_view').select('*').eq('customer_id', customerId).order('order_no', { ascending: false });

        const [{ data: stats, error: eStats }, { data: prof, error: eProf }, { data: custRow, error: eCust }, { data: ords, error: eOrders }] =
          await Promise.all([statsQ, profileQ, customersRowQ, ordersQ]);

        if (lastReqRef.current !== thisReq) return;

        if (eStats) throw eStats;
        if (eProf) console.warn('customer_profile_view:', eProf?.message);
        if (eCust) console.warn('customers:', eCust?.message);
        if (eOrders) console.warn('customer_orders_view:', eOrders?.message);

        const st = (stats || null) as CustomerStatsRow | null;
        setSummary(st);

        let orderList: OrderRow[] = (ords as any as OrderRow[]) || [];
        if ((!orderList || !orderList.length) && st?.phone) {
          const byPhone = await sb.from('orders_view').select('*').eq('customer_phone', st.phone).order('order_no', { ascending: false });
          if (!byPhone.error) orderList = (byPhone.data as any as OrderRow[]) || [];
        }
        if ((!orderList || !orderList.length) && st?.full_name) {
          const byName = await sb.from('orders_view').select('*').ilike('customer_name', `%${st.full_name}%`).order('order_no', { ascending: false });
          if (!byName.error) orderList = (byName.data as any as OrderRow[]) || [];
        }
        if (lastReqRef.current !== thisReq) return;
        setOrders(orderList);

        const fromProfile: ProfileRow | null = (prof as any) || null;
        const fromCustomers: CustomersTableRow | null = (custRow as any) || null;
        const lastOrder = orderList?.[0] ?? null;

        const bd =
          (fromProfile?.birthdate ?? null) ??
          (fromCustomers?.birth_date ?? null) ??
          (lastOrder?.customer_birth_date ?? null) ??
          (st?.birthday ?? null) ??
          null;
        setBirthDate(bd);

        const gRaw =
          (fromProfile?.gender ?? null) ??
          (fromCustomers?.gender ?? null) ??
          (lastOrder?.customer_gender ?? null) ??
          null;
        setGender(normalizeGender(gRaw));

        // Платежи
        let payRows: PaymentRow[] = [];
        const orderIds = (orderList || []).map((o) => o.order_no);
        if (orderIds.length) {
          const res1 = await sb
            .from('payments')
            .select('id, order_id, amount, method, created_at')
            .in('order_id', orderIds)
            .order('id', { ascending: false });

          if (!res1.error && res1.data?.length) {
            payRows = (res1.data as any as PaymentRow[]).map((x) => ({ ...x, created_at_fmt: fmtDateTime(x.created_at) }));
          } else {
            const res2 = await sb
              .from('order_payments_view')
              .select('id:payment_id, order_id:order_no, amount, method, created_at, created_at_fmt')
              .in('order_no', orderIds)
              .order('payment_id', { ascending: false });
            if (!res2.error && res2.data) {
              payRows = (res2.data as any as PaymentRow[]).map((x) => ({
                ...x,
                created_at_fmt: x.created_at_fmt || fmtDateTime(x.created_at)
              }));
            }
          }
        }
        if (lastReqRef.current !== thisReq) return;
        setPayments(payRows);
      } catch (e: any) {
        console.error(e);
        toast.error(e?.message ?? 'Ошибка загрузки клиента');
      } finally {
        if (lastReqRef.current === thisReq) setLoading(false);
      }
    }

    loadAll();
  }, [customerId]);

  /* ======= Aggregates & KPI ======= */
  const totalPaid = useMemo(
    () => (typeof summary?.paid_amount === 'number' ? summary.paid_amount : payments.reduce((s, p) => s + (Number(p.amount) || 0), 0)),
    [summary, payments]
  );

  const kpis = useMemo(() => {
    const ordersCount = summary?.orders_count ?? orders.length;
    const total = summary?.total_amount ?? orders.reduce((s, r) => s + (Number(r.total_amount) || 0), 0);
    const avgCheck = ordersCount > 0 ? total / ordersCount : null;

    let avgIntervalDays: number | null = null;
    if (orders.length >= 2) {
      const dates = orders.map((o) => Date.parse(o.created_at)).filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
      if (dates.length >= 2) {
        let sum = 0;
        for (let i = 1; i < dates.length; i++) sum += dates[i] - dates[i - 1];
        avgIntervalDays = Math.round(sum / (dates.length - 1) / 86400000);
      }
    }

    let daysSince: number | null = null;
    const lastIso = summary?.last_order_at || orders[0]?.created_at || null;
    if (lastIso) {
      const diff = Date.now() - Date.parse(lastIso);
      if (Number.isFinite(diff)) daysSince = Math.max(0, Math.floor(diff / 86400000));
    }

    const percent = total > 0 ? Math.round((totalPaid / total) * 100) : null;

    return { avgCheck, avgIntervalDays, daysSince, percent, total };
  }, [summary, orders, totalPaid]);

  const lastBranch = orders[0]?.branch_name ?? null;

  /* ========== UI ========== */
  return (
    <div className="min-h-screen bg-[rgba(248,250,252,0.6)]">
      <Toaster position="top-right" />

      <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 space-y-4">
        {/* Шапка */}
        <Glass className="p-4">
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
            <div className="min-w-0">
              <div className="text-lg md:text-xl font-semibold tracking-tight bg-gradient-to-r from-sky-700 to-indigo-700 bg-clip-text text-transparent">
                {summary?.full_name || 'Клиент'}
              </div>
              <div className="mt-1 text-sm text-slate-600">
                {summary?.phone ? (
                  <a className="text-sky-700 hover:underline" href={`tel:${digits(summary.phone)}`}>
                    {summary.phone}
                  </a>
                ) : (
                  '—'
                )}
              </div>
            </div>

            <div className="flex flex-col items-start gap-2 md:items-end">
              <TopNav />
              <div className="flex flex-wrap items-center gap-2 md:justify-end">
                <Pill tone="blue">{fmtNum(summary?.orders_count || 0)} заказ(ов)</Pill>
                <Pill tone="green">Оплачено: {fmtNum(totalPaid)}</Pill>
                <Pill tone={summary?.debt ? 'red' : 'slate'}>Долг: {fmtNum(summary?.debt ?? 0)}</Pill>

                {summary?.phone && (
                  <ActionBtn
                    onClick={() =>
                      openWhatsAppWithTemplate(
                        summary.phone!,
                        composeWhatsAppText({
                          name: summary?.full_name ?? '',
                          branch: lastBranch,
                          debt: summary?.debt ?? 0
                        })
                      )
                    }
                  >
                    WhatsApp
                  </ActionBtn>
                )}

                <ActionBtn onClick={() => (window.location.href = '/orders')}>Все заказы</ActionBtn>
              </div>
            </div>
          </div>
        </Glass>

        {/* KPI верх */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <Glass className="px-5 h-20 flex items-center justify-between">
            <div className="text-[13px] text-slate-600">Оборот</div>
            <div className="text-2xl font-extrabold tabular-nums bg-gradient-to-r from-sky-600 to-indigo-600 bg-clip-text text-transparent">
              {fmtNum(kpis.total ?? summary?.total_amount ?? 0)}
            </div>
          </Glass>
          <Glass className="px-5 h-20 flex items-center justify-between">
            <div className="text-[13px] text-slate-600">Оплачено</div>
            <div className="text-2xl font-extrabold tabular-nums bg-gradient-to-r from-sky-600 to-indigo-600 bg-clip-text text-transparent">
              {fmtNum(totalPaid)}
            </div>
          </Glass>
          <Glass className="px-5 h-20 flex items-center justify-between">
            <div className="text-[13px] text-slate-600">Долг</div>
            <div className={`text-2xl font-extrabold tabular-nums ${(summary?.debt || 0) > 0 ? 'text-rose-600' : 'bg-gradient-to-r from-sky-600 to-indigo-600 bg-clip-text text-transparent'}`}>
              {fmtNum(summary?.debt ?? 0)}
            </div>
          </Glass>
          <Glass className="px-5 h-20 flex items-center justify-between">
            <div className="text-[13px] text-slate-600">Последняя покупка</div>
            <div className="text-[15px] font-semibold text-slate-800 tabular-nums">{fmtDateTime(summary?.last_order_at)}</div>
          </Glass>
        </div>

        {/* KPI второй ряд + данные клиента */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <Glass className="px-5 h-20 flex items-center justify-between">
            <div className="text-[13px] text-slate-600">Средний чек</div>
            <div className="text-xl md:text-2xl font-extrabold tabular-nums text-slate-900">{kpis.avgCheck != null ? fmtNum(Math.round(kpis.avgCheck)) : '—'}</div>
          </Glass>
          <Glass className="px-5 h-20 flex items-center justify-between">
            <div className="text-[13px] text-slate-600">Средний интервал, дн.</div>
            <div className="text-xl md:text-2xl font-extrabold tabular-nums text-slate-900">{kpis.avgIntervalDays != null ? fmtNum(kpis.avgIntervalDays) : '—'}</div>
          </Glass>
          <Glass className="px-5 h-20 flex items-center justify-between">
            <div className="text-[13px] text-slate-600">Дней с последней</div>
            <div className="text-xl md:text-2xl font-extrabold tabular-nums text-slate-900">{kpis.daysSince != null ? fmtNum(kpis.daysSince) : '—'}</div>
          </Glass>
          <Glass className="px-5 h-20 flex items-center justify-between">
            <div className="text-[13px] text-slate-600">% предоплаты</div>
            <div className="text-xl md:text-2xl font-extrabold tabular-nums text-slate-900">{kpis.percent != null ? `${kpis.percent}%` : '—'}</div>
          </Glass>
        </div>

        {/* Сводка */}
        <Glass className="p-5">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <div>
              <div className="text-sm text-slate-500">Следующий контроль</div>
              <div className="text-base font-medium">{fmtDateTime(summary?.next_check_at ?? null)}</div>
            </div>
            <div>
              <div className="text-sm text-slate-500">Дата рождения</div>
              <div className="text-base font-medium">{fmtDate(birthDate)}</div>
            </div>
            <div>
              <div className="text-sm text-slate-500">Пол</div>
              <div className="text-base font-medium">{gender ?? '—'}</div>
            </div>
            <div>
              <div className="text-sm text-slate-500">Телефон</div>
              <div className="text-base font-medium">
                {summary?.phone ? <a className="text-sky-700 hover:underline" href={`tel:${digits(summary.phone)}`}>{summary.phone}</a> : '—'}
              </div>
            </div>
          </div>
        </Glass>

        {/* Табы */}
        <Glass className="p-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <Chip active={tab === 'summary'} onClick={() => setTab('summary')}>Сводка</Chip>
            <Chip active={tab === 'orders'} onClick={() => setTab('orders')}>Заказы</Chip>
            <Chip active={tab === 'payments'} onClick={() => setTab('payments')}>Платежи</Chip>
            <Chip active={tab === 'notes'} onClick={() => setTab('notes')}>Заметки</Chip>
          </div>
        </Glass>

        {/* Контент табов */}
        <div>
          {loading ? (
            <Glass className="p-8 text-slate-500">Загружаю…</Glass>
          ) : (
            <>
              {tab === 'summary' && (
                <Glass className="p-5">
                  <div className="text-sm text-slate-600">Всё, что реально знаем о клиенте, уже сверху. Остальное не храним и не выдумываем.</div>
                </Glass>
              )}

              {tab === 'orders' && (
                <Glass className="p-0 overflow-x-auto">
                  <table className="min-w-full table-fixed text-[15px]">
                    <thead className="bg-white/80 backdrop-blur">
                      <tr>
                        <th className="px-4 py-2.5 w-28 text-left">№</th>
                        <th className="px-4 py-2.5 w-40 text-left">Филиал</th>
                        <th className="px-4 py-2.5 w-36 text-left">Статус</th>
                        <th className="px-4 py-2.5 w-24 text-right">Сумма</th>
                        <th className="px-4 py-2.5 w-24 text-right">Оплачено</th>
                        <th className="px-4 py-2.5 w-20 text-right">Долг</th>
                        <th className="px-4 py-2.5 w-44 text-left">Создан</th>
                      </tr>
                    </thead>
                    <tbody>
                      {orders.map((r) => {
                        const s = (r.status || '').toUpperCase();
                        const tone: 'green' | 'amber' | 'slate' = s === 'ВЫДАНО' || s === 'DELIVERED' ? 'green' : s === 'ГОТОВО' || s === 'READY' ? 'amber' : 'slate';
                        return (
                          <tr key={r.order_no} className="border-t border-white/60 hover:bg-white/65">
                            <td className="px-4 py-2.5 font-medium tabular-nums">ORD-{String(r.order_no).padStart(5, '0')}</td>
                            <td className="px-4 py-2.5">{r.branch_name ?? '—'}</td>
                            <td className="px-4 py-2.5"><Pill tone={tone}>{r.status ?? '—'}</Pill></td>
                            <td className="px-4 py-2.5 text-right tabular-nums">{fmtNum(r.total_amount)}</td>
                            <td className="px-4 py-2.5 text-right tabular-nums">{fmtNum(r.paid_amount)}</td>
                            <td className={`px-4 py-2.5 text-right tabular-nums ${r.debt > 0 ? 'text-rose-600 font-semibold' : 'text-slate-700'}`}>{fmtNum(r.debt)}</td>
                            <td className="px-4 py-2.5 text-slate-700">{r.created_at_fmt || fmtDateTime(r.created_at)}</td>
                          </tr>
                        );
                      })}
                      {!orders.length && (
                        <tr>
                          <td className="px-4 py-8 text-slate-500" colSpan={7}>Заказов пока нет</td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </Glass>
              )}

              {tab === 'payments' && (
                <Glass className="p-0 overflow-x-auto">
                  <table className="min-w-full table-fixed text-[15px]">
                    <thead className="bg-white/80 backdrop-blur">
                      <tr>
                        <th className="px-4 py-2.5 w-20 text-left">ID</th>
                        <th className="px-4 py-2.5 w-28 text-left">Заказ</th>
                        <th className="px-4 py-2.5 w-24 text-right">Сумма</th>
                        <th className="px-4 py-2.5 w-40 text-left">Метод</th>
                        <th className="px-4 py-2.5 w-48 text-left">Дата</th>
                      </tr>
                    </thead>
                    <tbody>
                      {payments.map((p) => (
                        <tr key={p.id} className="border-t border-white/60 hover:bg-white/65">
                          <td className="px-4 py-2.5 tabular-nums">{p.id}</td>
                          <td className="px-4 py-2.5 tabular-nums">ORD-{String(p.order_id).padStart(5, '0')}</td>
                          <td className="px-4 py-2.5 text-right tabular-nums">{fmtNum(p.amount)}</td>
                          <td className="px-4 py-2.5"><Pill tone="blue">{p.method ?? '—'}</Pill></td>
                          <td className="px-4 py-2.5">{p.created_at_fmt || fmtDateTime(p.created_at)}</td>
                        </tr>
                      ))}
                      {!payments.length && (
                        <tr>
                          <td className="px-4 py-8 text-slate-500" colSpan={5}>Платежей пока нет</td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </Glass>
              )}

              {tab === 'notes' && (
                <Glass className="p-5">
                  <div className="flex flex-col md:flex-row gap-3">
                    <textarea
                      value={noteDraft}
                      onChange={(e) => setNoteDraft(e.target.value)}
                      placeholder="Новая заметка…"
                      className="flex-1 rounded-xl border border-slate-300 bg-white/85 p-3 focus:outline-none focus:ring-2 focus:ring-sky-300"
                      rows={3}
                    />
                    <button
                      onClick={async () => {
                        const text = noteDraft.trim();
                        if (!text) return;
                        try {
                          const sb = getSupabase();
                          const { error } = await sb.from('customer_notes').insert({ customer_id: customerId, body: text });
                          if (error) throw error;
                          setNoteDraft('');
                          const { data } = await sb.from('customer_notes').select('*').eq('customer_id', customerId).order('id', { ascending: false });
                          setNotes((data || []) as any);
                          toast.success('Заметка добавлена');
                        } catch (e: any) {
                          toast.error(e?.message ?? 'Не удалось добавить заметку');
                        }
                      }}
                      className="px-5 py-3 rounded-xl text-white bg-gradient-to-r from-sky-600 to-indigo-600 hover:from-sky-500 hover:to-indigo-500"
                    >
                      Добавить
                    </button>
                  </div>

                  <div className="mt-5 divide-y">
                    {notes.map((n) => (
                      <div key={n.id} className="py-3 flex items-start justify-between gap-4">
                        <div>
                          <div className="text-sm text-slate-900 whitespace-pre-wrap">{n.body}</div>
                          <div className="mt-1 text-xs text-slate-500">
                            {fmtDateTime(n.created_at)}
                            {n.author ? ` · ${n.author}` : ''}
                          </div>
                        </div>
                        <button
                          onClick={async () => {
                            try {
                              const sb = getSupabase();
                              const { error } = await sb.from('customer_notes').delete().eq('id', n.id);
                              if (error) throw error;
                              setNotes((prev) => prev.filter((x) => x.id !== n.id));
                              toast.success('Удалено');
                            } catch (e: any) {
                              toast.error(e?.message ?? 'Не удалось удалить');
                            }
                          }}
                          className="text-xs px-3 py-1 rounded-lg border border-slate-300 bg-white/85 hover:bg-white"
                        >
                          удалить
                        </button>
                      </div>
                    ))}
                    {!notes.length && <div className="py-8 text-slate-500 text-sm">Заметок пока нет</div>}
                  </div>
                </Glass>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
