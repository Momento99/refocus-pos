// app/customer-screen/page.tsx
'use client';

import { Suspense, useEffect, useMemo, useState } from 'react';
import type { HTMLAttributes, SVGProps } from 'react';
import { useSearchParams } from 'next/navigation';
import { getBrowserSupabase } from '@/lib/supabaseBrowser';
import { Gift, IdCard, Wrench } from 'lucide-react';

/* ===========================
   Покупательский экран — v3.1 (compact-ready)
   =========================== */

type Stage = 'idle' | 'confirm' | 'pay_qr' | 'pay_card' | 'done' | 'error' | 'refund';

type OrderRow = {
  id: number;
  branch_id: number;
  status: string;
  total: number | null;
  prepaid: number | null;
  paid_amount: number | null;
  discount: number | null;
  discount_percent?: number | null;
  total_amount: number | null;
  created_at?: string | null;
};

type OrderItemRow = {
  id: number | string;
  order_id: number;
  item_type: string;
  product_id: number | null;
  eye: string | null;
  lens_type: string | null;
  sph: number | null;
  cyl: number | null;
  ax: number | null;
  pd_snapshot: number | null;
  qty: number;
  price: number;
  __name?: string;
};

/* ---------- BROADCAST от /new-order ---------- */
type DraftItem = {
  id: string | number;
  item_type: string;
  name?: string;
  eye?: string | null;
  lens_type?: string | null;
  sph?: number | null;
  cyl?: number | null;
  ax?: number | null;
  qty: number;
  price: number;
};

type DraftTotals = {
  subtotal: number;
  discount: number;
  paidBefore?: number;
  dueToday?: number;
};

type DraftPayload = { stage?: Stage; items: DraftItem[]; totals: DraftTotals };
type DraftState = { payload: DraftPayload; ts: number };

const STATUS_TO_STAGE: Record<string, Stage> = {
  NEW: 'confirm',
  CANCELLED: 'refund',
  DELIVERED: 'done',
  READY: 'done',
  AT_BRANCH: 'done',
  TO_LAB: 'done',
  IN_LAB: 'done',
  IN_TRANSIT: 'done',
  UNCLAIMED: 'done',
};

/* ───────── helpers ───────── */
function resolveTerminal(param: string | null): string {
  if (param && param.trim()) return param.trim();
  if (typeof window === 'undefined') return 'SK-01';
  return (
    localStorage.getItem('pos_terminal_code') ||
    localStorage.getItem('terminal_code') ||
    'SK-01'
  );
}

function cn(...parts: Array<string | false | null | undefined>) {
  return parts.filter(Boolean).join(' ');
}

/** Компактный режим для 1366×768 и ниже */
function useCompactLayout() {
  const [compact, setCompact] = useState(false);
  useEffect(() => {
    const compute = () => {
      if (typeof window === 'undefined') return;
      const w = window.innerWidth;
      const h = window.innerHeight;
      setCompact(w <= 1366 || h <= 768);
    };
    compute();
    window.addEventListener('resize', compute);
    return () => window.removeEventListener('resize', compute);
  }, []);
  return compact;
}

export default function CustomerScreenPage() {
  return (
    <Suspense fallback={<div className="p-6 text-slate-600">Загрузка…</div>}>
      <CustomerScreenInner />
    </Suspense>
  );
}

function CustomerScreenInner() {
  const params = useSearchParams();
  const [terminal, setTerminal] = useState<string>(() =>
    resolveTerminal(params.get('terminal'))
  );
  const initialOrderId = Number(params.get('orderId') || NaN);
  const supabase = getBrowserSupabase();
  const isCompact = useCompactLayout();

  const [order, setOrder] = useState<OrderRow | null>(null);
  const [items, setItems] = useState<OrderItemRow[]>([]);
  const [orderId, setOrderId] = useState<number | null>(
    Number.isFinite(initialOrderId) ? initialOrderId : null
  );

  const [draft, setDraft] = useState<DraftState | null>(null);
  const [stage, setStage] = useState<Stage>((params.get('stage') as Stage) || 'confirm');

  /* === синхронизация терминала с URL/LocalStorage (важно для Electron) === */

  // если сменился URL (?terminal=...), подхватываем новый терминал
  useEffect(() => {
    setTerminal((prev) => {
      const next = resolveTerminal(params.get('terminal'));
      return prev === next ? prev : next;
    });
  }, [params]);

  // слушаем изменения localStorage (другое окно /pos/login может сменить терминал)
  useEffect(() => {
    function handleStorage(e: StorageEvent) {
      if (!e.key || e.key === 'pos_terminal_code' || e.key === 'terminal_code') {
        const next = resolveTerminal(params.get('terminal'));
        setTerminal((prev) => (prev === next ? prev : next));
      }
    }

    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener('storage', handleStorage);
    };
  }, [params]);

  /* Утилиты БД */
  const fetchOrderById = async (id: number) => {
    const { data } = await supabase.from('orders').select('*').eq('id', id).maybeSingle();
    return (data as OrderRow | undefined) ?? null;
  };

  const fetchItems = async (id: number) => {
    const { data, error } = await supabase
      .from('order_items')
      .select('*')
      .eq('order_id', id)
      .order('id', { ascending: true });
    if (error) return [] as OrderItemRow[];
    return (data || []) as OrderItemRow[];
  };

  /* Realtime BROADCAST */
  useEffect(() => {
    const channel = supabase.channel(`pos:${terminal}`, {
      config: { broadcast: { ack: false, self: false } },
    });

    channel.on('broadcast', { event: 'order_preview' }, (msg) => {
      const payload = (msg.payload || {}) as DraftPayload;
      if (!payload || !Array.isArray(payload.items)) return;
      setDraft({ payload, ts: Date.now() });
      if (payload.stage) setStage(payload.stage);
    });

    channel.on('broadcast', { event: 'order_finalized' }, async (msg) => {
      const id = Number((msg.payload as any)?.order_id);
      if (!Number.isFinite(id)) return;
      setOrderId(id);
      const fresh = await fetchOrderById(id);
      if (fresh) {
        setOrder(fresh);
        setStage(STATUS_TO_STAGE[fresh.status] ?? 'done');
        setItems(await fetchItems(fresh.id));
      }
      setDraft(null);
    });

    channel.on('broadcast', { event: 'stage' }, (msg) => {
      const s = (msg.payload as any)?.stage as Stage | undefined;
      if (s) setStage(s);
    });

    channel.on('broadcast', { event: 'order_clear' }, () => setDraft(null));

    channel.subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [terminal]);

  /* Если в URL передали orderId — подтягиваем один раз */
  useEffect(() => {
    let alive = true;
    (async () => {
      if (!orderId) return;
      const fresh = await fetchOrderById(orderId);
      if (!alive) return;
      if (fresh) {
        setOrder(fresh);
        setStage(STATUS_TO_STAGE[fresh.status] ?? 'done');
        setItems(await fetchItems(fresh.id));
      }
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderId]);

  /* Live-обновления по БД (если нет черновика) */
  useEffect(() => {
    if (!orderId) return;

    const chOrders = supabase
      .channel('orders-live')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'orders', filter: `id=eq.${orderId}` },
        async () => {
          if (draft) return;
          const fresh = await fetchOrderById(orderId);
          if (fresh) {
            setOrder(fresh);
            setStage(STATUS_TO_STAGE[fresh.status] ?? 'done');
            setItems(await fetchItems(fresh.id));
          }
        }
      )
      .subscribe();

    const chPayments = supabase
      .channel('payments-live')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'payments', filter: `order_id=eq.${orderId}` },
        async () => {
          if (draft) return;
          const fresh = await fetchOrderById(orderId);
          if (fresh) setOrder(fresh);
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(chOrders);
      supabase.removeChannel(chPayments);
    };
  }, [orderId, draft, supabase]);

  /* ====== Данные для рендера ====== */
  const usingDraft = Boolean(draft?.payload && Array.isArray(draft.payload.items));

  const { subtotal, discountAbs, totalAfter, paidBefore, remain, viewItems } = useMemo(() => {
    if (usingDraft && draft) {
      const dt = draft.payload.totals || {
        subtotal: 0,
        discount: 0,
        paidBefore: 0,
        dueToday: 0,
      };
      const subtotal = Math.max(dt.subtotal || 0, 0);
      const discountAbs = Math.max(dt.discount || 0, 0);
      const totalAfter = Math.max(subtotal - discountAbs, 0);
      const paidBefore = Math.max(dt.paidBefore || 0, 0);
      const remain =
        typeof dt.dueToday === 'number'
          ? Math.max(totalAfter - paidBefore, 0)
          : Math.max(totalAfter - paidBefore, 0);

      const mapped: OrderItemRow[] = (draft.payload.items || []).map((x, i) => ({
        id: x.id ?? `d-${i}`,
        order_id: 0,
        item_type: x.item_type || 'item',
        product_id: null,
        eye: x.eye ?? null,
        lens_type: x.lens_type ?? null,
        sph: x.sph ?? null,
        cyl: x.cyl ?? null,
        ax: x.ax ?? null,
        pd_snapshot: null,
        qty: x.qty,
        price: x.price,
        __name: x.name,
      }));

      return { subtotal, discountAbs, totalAfter, paidBefore, remain, viewItems: mapped };
    }

    if (orderId && order) {
      const subtotal = Math.max(order.total_amount ?? order.total ?? 0, 0);
      const discountAbs = Math.max(order.discount ?? 0, 0);
      const totalAfter = Math.max(order.total ?? subtotal - discountAbs, 0);
      const paidBefore = Math.max(
        Number(order.paid_amount ?? 0),
        Number(order.prepaid ?? 0)
      );
      const remain = Math.max(totalAfter - paidBefore, 0);
      return { subtotal, discountAbs, totalAfter, paidBefore, remain, viewItems: items };
    }

    return {
      subtotal: 0,
      discountAbs: 0,
      totalAfter: 0,
      paidBefore: 0,
      remain: 0,
      viewItems: [] as OrderItemRow[],
    };
  }, [usingDraft, draft, orderId, order, items]);

  const discountPercent = useMemo(() => {
    if (subtotal <= 0 || discountAbs <= 0) return 0;
    return Math.round((discountAbs / subtotal) * 100);
  }, [subtotal, discountAbs]);

  const fmt = (n: number) =>
    new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 }).format(n);

  const giftEligible = useMemo(() => {
    const hasFrame = viewItems.some((it) =>
      (it.item_type || '').toLowerCase().includes('frame')
    );
    const hasLens = viewItems.some((it) =>
      (it.item_type || '').toLowerCase().includes('lens')
    );
    return hasFrame && hasLens;
  }, [viewItems]);

  const humanName = (r: OrderItemRow) => {
    if (r.__name) return r.__name;
    const parts: string[] = [];
    if (r.item_type) parts.push(labelByType(r.item_type));
    if (r.eye) parts.push(labelByEye(r.eye));
    if (r.lens_type) parts.push(r.lens_type);
    const power: string[] = [];
    if (isNum(r.sph)) power.push(`SPH ${trimZero(r.sph!)}`);
    if (isNum(r.cyl)) power.push(`CYL ${trimZero(r.cyl!)}`);
    if (isNum(r.ax)) power.push(`AX ${r.ax}`);
    if (power.length) parts.push(`(${power.join(' · ')})`);
    return parts.join(' ').trim() || 'Товар';
  };

  return (
    <div
      id="pos-overlay"
      className="fixed inset-0 z-[99999] m-0 p-0 bg-[#F6F8FC] text-[#111827]"
    >
      {/* фоновые свечения */}
      <div className="pointer-events-none absolute inset-0 -z-10 opacity-70">
        <div
          className="absolute -top-24 -left-16 h-96 w-96 rounded-full blur-3xl"
          style={{
            background:
              'radial-gradient(closest-side, #E8F0FF 0%, transparent 70%)',
          }}
        />
        <div
          className="absolute -bottom-24 -right-16 h-[380px] w-[380px] rounded-full blur-3xl"
          style={{
            background:
              'radial-gradient(closest-side, #E6FFF5 0%, transparent 70%)',
          }}
        />
      </div>

      {/* контент */}
      <div className="h-full p-4">
        {/* две строки: контент + нижняя плашка */}
        <div className="grid grid-rows-[1fr,auto] gap-4 h-full">
          {/* ROW 1 */}
          <div className="grid grid-cols-12 gap-4 min-h-0">
            {/* Корзина */}
            <Card className={cn('col-span-8 min-h-0 flex flex-col', isCompact && 'p-4')}>
              <div className={cn('flex items-end justify-between mb-3', isCompact && 'mb-2')}>
                <div className="flex items-center gap-3">
                  <h2 className={cn('font-semibold', isCompact ? 'text-[20px]' : 'text-[24px]')}>
                    Ваш заказ
                  </h2>
                </div>
                {orderId && order ? (
                  <span className={cn('text-sm text-slate-400', isCompact && 'text-[12px]')}>
                    № {order.id}
                  </span>
                ) : (
                  <span className={cn('text-sm text-slate-400', isCompact && 'text-[12px]')}>
                    ожидание…
                  </span>
                )}
              </div>

              <div className="rounded-3xl overflow-hidden border border-gray-200 bg-white/90 min-h-0 flex-1">
                <div className={cn(
                  'grid grid-cols-12 px-5 py-3 bg-gray-50/70 font-semibold text-gray-600',
                  isCompact ? 'text-[14px] py-2' : 'text-[16px]'
                )}>
                  <div className="col-span-7">Позиция</div>
                  <div className="col-span-2 text-right">Кол-во</div>
                  <div className="col-span-3 text-right">Сумма</div>
                </div>

                <div className="max-h-[56vh] overflow-auto divide-y divide-gray-100">
                  {viewItems.length === 0 ? (
                    <div className="px-5 py-8" />
                  ) : (
                    viewItems
                      .filter((it) => !((it.item_type || '').toLowerCase().includes('gift')))
                      .map((it) => {
                        const lineSum = it.qty * it.price;
                        return (
                          <div
                            key={String(it.id)}
                            className={cn(
                              'grid grid-cols-12 px-5 hover:bg-white/70 transition',
                              isCompact ? 'py-4 text-[18px] leading-6' : 'py-5 text-[20px] leading-[1.7rem]'
                            )}
                          >
                            <div className="col-span-7 pr-5 truncate font-semibold flex items-center gap-2">
                              <span className="truncate">{humanName(it)}</span>
                            </div>
                            <div className={cn(
                              'col-span-2 text-right tabular-nums text-gray-500',
                              isCompact ? 'text-[14px]' : 'text-[16px]'
                            )}>
                              {it.qty} × {fmt(it.price)}
                            </div>
                            <div className={cn(
                              'col-span-3 text-right font-extrabold tabular-nums',
                              isCompact ? 'text-[16px]' : 'text-[18px]'
                            )}>
                              {fmt(lineSum)}
                            </div>
                          </div>
                        );
                      })
                  )}
                </div>
              </div>
            </Card>

            {/* Правый блок: итоги + подарки */}
            <Card className={cn('col-span-4 min-h-0 flex flex-col', isCompact && 'p-4')}>
              <div className={cn('space-y-3', isCompact && 'space-y-2')}>
                {/* Сумма без скидки */}
                <div className="rounded-2xl p-3 bg-white ring-1 ring-slate-200 text-center">
                  <div className={cn('text-xs text-slate-500 mb-1', isCompact && 'text-[11px]')}>
                    Сумма без скидки
                  </div>
                  <div
                    className={cn(
                      'font-extrabold tracking-tight brand-text tabular-nums leading-none',
                      isCompact ? 'text-[42px]' : 'text-[56px]'
                    )}
                  >
                    {fmt(subtotal)}
                  </div>
                </div>

                {/* Скидка */}
                <div className="rounded-2xl p-3 bg-white ring-1 ring-slate-200 text-center">
                  <div className={cn('text-xs text-slate-500 mb-2', isCompact && 'text-[11px]')}>
                    Скидка
                  </div>
                  <div className="flex items-end justify-center gap-4 leading-none">
                    <div className="flex items-end">
                      <div
                        className={cn(
                          'brand-text font-extrabold tabular-nums leading-none',
                          isCompact ? 'text-[36px]' : 'text-[48px]'
                        )}
                      >
                        {discountPercent}
                      </div>
                      <div
                        className={cn(
                          'brand-text font-extrabold ml-1 leading-none',
                          isCompact ? 'text-[22px]' : 'text-[28px]'
                        )}
                      >
                        %
                      </div>
                    </div>
                    <div
                      className={cn(
                        'font-extrabold tabular-nums text-emerald-700 leading-none',
                        isCompact ? 'text-[36px]' : 'text-[48px]'
                      )}
                    >
                      = {fmt(discountAbs)}
                    </div>
                  </div>
                </div>

                {/* Аванс / Остаток */}
                <div className="grid grid-cols-2 gap-3">
                  <GradientTile title="Аванс" value={paidBefore} fmt={fmt} compact={isCompact} />
                  <GradientTile title="Останется доплатить" value={remain} fmt={fmt} compact={isCompact} />
                </div>
              </div>

              {/* Подарки */}
              <div className="mt-3 min-h-0">
                <GiftReceive show={giftEligible} compact={isCompact} />
              </div>
            </Card>
          </div>

          {/* Нижняя брендовая плашка */}
          <div className="grid grid-cols-12 gap-4">
            <div className="col-span-12">
              <div className="rounded-2xl px-5 py-3 text-white brand-anim shadow-[0_10px_30px_rgba(16,24,40,0.25)]">
                <div className="flex items-center gap-4">
                  <div className="scale-100">
                    <LogoMark />
                  </div>
                  <div>
                    <div className="font-kiona text-[24px] tracking-[0.06em] leading-none">
                      REFOCUS
                    </div>
                    <div className="opacity-95 text-[11px] leading-tight">
                      Ваше зрение — наш фокус
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* стили */}
      <style jsx global>{`
        .brand-anim {
          background: linear-gradient(90deg, #182a52 0%, #24469a 50%, #4f8ff0 100%);
          background-size: 100% 100%;
          animation: none !important;
        }
        .brand-text {
          background: linear-gradient(90deg, #1e3a8a 0%, #3b82f6 60%, #22d3ee 100%);
          -webkit-background-clip: text;
          background-clip: text;
          color: transparent;
        }
        .brand-bg {
          background: linear-gradient(135deg, #1e3a8a 0%, #3b82f6 60%, #22d3ee 100%);
        }
        .logo-anim {
          background: radial-gradient(100% 100% at 30% 30%, rgba(255,255,255,.18) 0%, rgba(255,255,255,0) 60%),
                      linear-gradient(135deg, #16284c 0%, #3a67d1 100%);
          background-size: 100% 100%;
          animation: none !important;
        }
      `}</style>
    </div>
  );
}

/* ===== Вспомогательное ===== */
function Card(props: HTMLAttributes<HTMLDivElement>) {
  const { className = '', ...rest } = props;
  return (
    <div
      className={
        'rounded-2xl shadow-[0_8px_28px_rgba(16,24,40,0.08)] border border-gray-200 p-5 bg-white/85 backdrop-blur ' +
        className
      }
      {...rest}
    />
  );
}

function LogoMark() {
  return (
    <div
      className="h-12 w-12 rounded-2xl grid place-items-center text-white shadow-sm logo-anim"
      style={{ fontFamily: 'Kiona, system-ui, sans-serif' }}
    >
      R
    </div>
  );
}

/* Градиентные числовые плитки */
function GradientTile({
  title,
  value,
  fmt,
  compact,
}: {
  title: string;
  value: number;
  fmt: (n: number) => string;
  compact?: boolean;
}) {
  return (
    <div className="rounded-2xl p-3 brand-bg text-white ring-1 ring-indigo-300/40 shadow-[0_8px_20px_rgba(2,32,120,0.18)]">
      <div className={cn('text-white/90 mb-1', compact ? 'text-[11px] leading-4' : 'text-xs/4')}>
        {title}
      </div>
      <div className={cn('font-extrabold tracking-tight tabular-nums', compact ? 'text-[32px]' : 'text-[40px]')}>
        {fmt(value)}
      </div>
    </div>
  );
}

/* === Блок «Вы получаете» (подарки) — компактный === */
function GiftReceive({ show, compact }: { show: boolean; compact?: boolean }) {
  if (!show) return null;

  return (
    <section className="mt-1">
      <div
        className={cn(
          'rounded-3xl border border-emerald-200 shadow-[0_8px_22px_rgba(16,185,129,0.14)] bg-gradient-to-br from-emerald-50 via-white to-sky-50',
          compact ? 'px-4 py-3' : 'px-6 py-4'
        )}
      >
        {/* Заголовок */}
        <div className={cn('flex items-center justify-between gap-3', compact && 'gap-2')}>
          <div className="flex items-center gap-3 text-slate-900">
            <div
              className={cn(
                'grid place-items-center rounded-2xl bg-emerald-500/10 text-emerald-600',
                compact ? 'h-8 w-8' : 'h-9 w-9'
              )}
            >
              <Gift size={compact ? 18 : 22} />
            </div>
            <div className="flex flex-col leading-tight">
              <div className={cn('font-medium tracking-tight', compact ? 'text-[16px]' : 'text-[19px]')}>
                Спасибо за покупку!
              </div>
              <div className={cn('text-slate-600', compact ? 'text-[11px]' : 'text-[12px]')}>
                За комплект оправы и линз вы получаете набор подарков
              </div>
            </div>
          </div>

          {/* Плашка «Подарков на 600 сом» */}
          <div
            className={cn(
              'shrink-0 rounded-2xl text-white font-semibold shadow-md flex items-center gap-2',
              compact ? 'px-3 py-1 text-[14px]' : 'px-5 py-2 text-[16px]'
            )}
            style={{ backgroundImage: 'linear-gradient(90deg,#10b981, #34d399, #0ea5e9)' }}
          >
            <span>Подарков на</span>
            <span className={cn('font-extrabold leading-none', compact ? 'text-[18px]' : 'text-[20px]')}>600</span>
            <span className={cn('leading-none', compact ? 'text-[12px]' : 'text-[14px]')}>сом</span>
          </div>
        </div>

        {/* Карточки подарков: 2×2, всё в одну строку внутри карточки */}
        <div className={cn('mt-3 grid grid-cols-2', compact ? 'gap-2' : 'gap-3')}>
          <GiftTileFancy icon={<CaseIcon className={cn(compact ? 'h-8 w-8' : 'h-10 w-10')} />} title="ФУТЛЯР" amount={150} compact={compact} />
          <GiftTileFancy icon={<ClothIcon className={cn(compact ? 'h-8 w-8' : 'h-10 w-10')} />} title="ПЛАТОЧЕК" amount={100} compact={compact} />
          <GiftTileFancy icon={<Wrench className={cn(compact ? 'h-8 w-8' : 'h-10 w-10')} />} title="РАБОТА МАСТЕРА" amount={250} compact={compact} />
          <GiftTileFancy icon={<IdCard className={cn(compact ? 'h-8 w-8' : 'h-10 w-10')} />} title="ПАСПОРТ ЗРЕНИЯ" amount={100} compact={compact} />
        </div>
      </div>
    </section>
  );
}

function GiftTileFancy({
  icon,
  title,
  amount,
  compact,
}: {
  icon: React.ReactNode;
  title: string;
  amount: string | number;
  compact?: boolean;
}) {
  const displayAmount =
    typeof amount === 'number' ? String(amount) : amount.replace(/[^\d]/g, '');

  return (
    <div
      className={cn(
        'flex items-center gap-3 rounded-2xl ring-1 ring-emerald-200 bg-white/98 shadow-[0_4px_12px_rgba(16,185,129,0.12)]',
        compact ? 'px-3 py-2' : 'px-4 py-3'
      )}
      style={{
        backgroundImage:
          'linear-gradient(135deg, rgba(16,185,129,0.03) 0%, rgba(79,143,240,0.02) 100%)',
      }}
    >
      <div
        className={cn(
          'grid place-items-center rounded-2xl bg-emerald-500/10 text-emerald-600',
          compact ? 'h-10 w-10' : 'h-12 w-12'
        )}
      >
        {icon}
      </div>
      <div className="flex-1 flex items-center justify-between gap-2">
        <div
          className={cn(
            'font-semibold text-slate-900 tracking-[0.02em]',
            compact ? 'text-[14px]' : 'text-[17px]'
          )}
        >
          {title}
        </div>
        <div
          className={cn(
            'inline-flex items-center justify-center rounded-full bg-emerald-50 border border-emerald-100 text-emerald-700 font-extrabold whitespace-nowrap leading-none tabular-nums tracking-tight',
            compact ? 'px-2.5 py-[2px] text-[12px] min-w-[36px]' : 'px-3 py-0.5 text-[14px] min-w-[40px]'
          )}
        >
          {displayAmount}
        </div>
      </div>
    </div>
  );
}

/** Иконка футляра для очков */
function CaseIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" {...props}>
      <path d="M4 9.5C4.6 6.5 6.8 5 9.5 5h5c2.7 0 4.9 1.5 5.5 4.5" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" />
      <rect x={3} y={9.5} width={18} height={7.8} rx={3.4} stroke="currentColor" strokeWidth={1.6} />
      <path d="M8 13c.4-1 1.6-1.6 2.6-1.1.4.2.7.5.9.9.2-.4.5-.7.9-.9 1-.5 2.2.1 2.6 1.1" stroke="currentColor" strokeWidth={1.3} strokeLinecap="round" strokeLinejoin="round" />
      <path d="M10.6 13.9c-.6.4-1.4.4-2 0M15.4 13.9c-.6.4-1.4.4-2 0" stroke="currentColor" strokeWidth={1.1} strokeLinecap="round" />
    </svg>
  );
}

/** Иконка платочка для очков */
function ClothIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" {...props}>
      <path d="M5 7.5L11.5 4.5L19 8.5V16.5L12.5 19.5L5 15.5V7.5Z" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" />
      <path d="M8.5 11.2C10 11.7 12 11.7 13.5 11.2" stroke="currentColor" strokeWidth={1.2} strokeLinecap="round" strokeOpacity={0.6} />
      <path d="M9.2 13.3C10.4 13.7 11.6 13.7 12.8 13.3" stroke="currentColor" strokeWidth={1} strokeLinecap="round" strokeOpacity={0.5} />
    </svg>
  );
}

/* ==== Утилиты ==== */
function labelByType(s: string) {
  const t = s.toLowerCase();
  if (t.includes('gift')) return 'Подарок';
  if (t.includes('frame')) return 'Оправа';
  if (t.includes('lens')) return 'Линзы';
  if (t.includes('work') || t.includes('service')) return 'Работа мастера';
  return s.toUpperCase();
}

function labelByEye(s: string | null) {
  if (!s) return '';
  const t = s.toUpperCase();
  if (t === 'OD') return 'OD';
  if (t === 'OS') return 'OS';
  if (t === 'OU') return 'OU';
  return t;
}

function isNum(n: number | null) {
  return typeof n === 'number' && !Number.isNaN(n);
}

function trimZero(n: number) {
  return Number(n.toFixed(2)).toString();
}
