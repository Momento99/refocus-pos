// app/expenses/page.tsx
'use client';

import React, { useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import getSupabase from '@/lib/supabaseClient';
import TopNav from '@/components/pos/TopNav';

type ExpenseKind = 'road' | 'promoter_salary' | 'meal' | 'consumables' | 'misc';
type Employee = { id: number; full_name: string };
type DailyRow = { day: string; terminal_code: string; category: string; amount_total: number };

// Читаем код терминала из того же ключа, что использует POS-логин
function getInitialTerminalCode(): string {
  if (typeof window === 'undefined') return '';
  const fromPos = window.localStorage.getItem('pos_terminal_code');
  return fromPos || '';
}

export default function ExpensesPage() {
  const sb = getSupabase();

  // persistent terminal code, завязанный на POS-контекст (логин/ПИН)
  const [terminalCode, setTerminalCode] = useState<string>(() => getInitialTerminalCode());

  // form state
  const [kind, setKind] = useState<ExpenseKind>('road');
  const [date, setDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [amount, setAmount] = useState<string>('');
  const [comment, setComment] = useState('');

  // road fields
  const [routeFrom, setRouteFrom] = useState('');
  const [routeTo, setRouteTo] = useState('');
  const [lastRoadAmount, setLastRoadAmount] = useState<number | null>(null);
  const [loadingLastAmt, setLoadingLastAmt] = useState(false);

  // promoter fields
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [employeeId, setEmployeeId] = useState<string>('');

  // meta (сейчас используется только для отображения и списка промоутеров)
  const [shiftId, setShiftId] = useState<number | null>(null);
  const [branchId, setBranchId] = useState<number | null>(null);
  const [branchName, setBranchName] = useState<string>('');
  const [loadingMeta, setLoadingMeta] = useState(false);

  // data
  const [recent, setRecent] = useState<any[]>([]);
  const [totals, setTotals] = useState<DailyRow[]>([]);
  const [saving, setSaving] = useState(false);

  // debug handle
  useEffect(() => {
    (globalThis as any).sb = sb;
  }, [sb]);

  // Синхронизация кода терминала обратно в тот же ключ, что использует POS-логин
  useEffect(() => {
    if (typeof window !== 'undefined' && terminalCode) {
      window.localStorage.setItem('pos_terminal_code', terminalCode);
    }
  }, [terminalCode]);

  // load meta, recent, totals
  async function loadMetaAndData(term: string, day: string) {
    const trimmed = term.trim();
    setLoadingMeta(true);
    setShiftId(null);
    setBranchId(null);
    setBranchName('');
    setEmployees([]);
    setEmployeeId('');

    // Пытаемся найти открытую смену по старой POS-схеме.
    // Если её нет — просто не показываем ошибку, расходы всё равно сохраняются по терминалу.
    if (trimmed) {
      const { data: sh } = await sb
        .from('pos_shifts')
        .select('id, branch_id, opened_at')
        .eq('terminal', trimmed)
        .is('closed_at', null)
        .order('opened_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (sh) {
        setShiftId(sh.id);
        setBranchId(sh.branch_id);

        const { data: br } = await sb
          .from('branches')
          .select('name')
          .eq('id', sh.branch_id)
          .maybeSingle();

        if (br?.name) setBranchName(br.name);

        const { data: emps } = await sb
          .from('employees')
          .select('id, full_name')
          .eq('branch_id', sh.branch_id)
          .eq('is_active', true)
          .order('full_name', { ascending: true });

        setEmployees((emps || []) as Employee[]);
      }
    }

    setLoadingMeta(false);

    // recent
    const { data: rec } = await sb
      .from('v_expenses_enriched')
      .select(
        'id, expense_date, branch_name, category, amount, employee_name, route_from, route_to, terminal_code, pos_shift_id',
      )
      .eq('terminal_code', trimmed)
      .order('id', { ascending: false })
      .limit(10);

    setRecent(rec || []);

    // totals for day
    const { data: t } = await sb
      .from('v_expenses_daily_terminal_category')
      .select('day, terminal_code, category, amount_total')
      .eq('terminal_code', trimmed)
      .eq('day', day);

    setTotals((t || []) as DailyRow[]);
  }

  useEffect(() => {
    loadMetaAndData(terminalCode, date);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [terminalCode, date]);

  // last amount for route
  async function fetchLastRoadAmount(from: string, to: string, applyIfEmpty: boolean) {
    if (!from.trim() || !to.trim()) {
      setLastRoadAmount(null);
      return;
    }
    setLoadingLastAmt(true);

    const { data } = await sb
      .from('v_expenses_enriched')
      .select('amount')
      .eq('terminal_code', terminalCode.trim())
      .eq('category', 'road')
      .eq('route_from', from.trim())
      .eq('route_to', to.trim())
      .order('expense_date', { ascending: false })
      .order('id', { ascending: false })
      .limit(1)
      .maybeSingle();

    setLoadingLastAmt(false);

    if (!data) {
      setLastRoadAmount(null);
      return;
    }

    const last = Number(data.amount);
    setLastRoadAmount(Number.isFinite(last) ? last : null);
    if (applyIfEmpty && !String(amount).trim()) setAmount(last.toString());
  }

  useEffect(() => {
    if (kind !== 'road') return;
    fetchLastRoadAmount(routeFrom, routeTo, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, routeFrom, routeTo, terminalCode]);

  const canSubmit = useMemo(() => {
    const a = Number(String(amount).replace(',', '.'));
    if (!Number.isFinite(a) || a <= 0) return false;
    if (!terminalCode.trim()) return false;
    if (kind === 'road' && (!routeFrom.trim() || !routeTo.trim())) return false;
    if (kind === 'promoter_salary' && !employeeId) return false;
    return true;
  }, [amount, terminalCode, kind, routeFrom, routeTo, employeeId]);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!canSubmit) {
      toast.error('Проверь поля');
      return;
    }

    const a = Number(String(amount).replace(',', '.'));
    setSaving(true);

    const { data, error } = await sb.rpc('expense_insert_by_terminal', {
      p_terminal_code: terminalCode.trim(),
      p_category: kind,
      p_amount: a,
      p_expense_date: date,
      p_comment: comment.trim() || null,
      p_route_from: kind === 'road' ? routeFrom.trim() || null : null,
      p_route_to: kind === 'road' ? routeTo.trim() || null : null,
      p_employee_id: kind === 'promoter_salary' ? Number(employeeId) || null : null,
      p_meta: { source: 'expenses-page' },
    });

    setSaving(false);

    if (error) {
      console.error('RPC error:', error);
      toast.error(error.message || 'Ошибка при сохранении');
      return;
    }

    toast.success(`Сохранено. ID=${data}`);

    await loadMetaAndData(terminalCode, date);
    if (kind === 'road') await fetchLastRoadAmount(routeFrom, routeTo, false);

    setAmount('');
    if (kind === 'road') {
      setRouteFrom('');
      setRouteTo('');
      setLastRoadAmount(null);
    }
    if (kind === 'promoter_salary') setEmployeeId('');
  }

  const totalToday = totals.reduce((s, r) => s + Number(r.amount_total), 0);
  const format = (n: number) => Number(n).toFixed(2);

  function preset(from: string, to: string) {
    setRouteFrom(from);
    setRouteTo(to);
    fetchLastRoadAmount(from, to, true);
  }

  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-50 to-slate-100">
      {/* Локальная навигация только на этой странице */}
      <div className="mx-auto max-w-5xl px-4 pt-6">
        <TopNav />
      </div>

      {/* Hero */}
      <div className="mx-auto max-w-5xl px-4 pt-6 pb-4">
        <div className="rounded-2xl bg-gradient-to-r from-sky-500 via-blue-600 to-indigo-700 p-[1px] shadow-lg">
          <div className="rounded-2xl bg-white/95 backdrop-blur">
            <div className="grid grid-cols-1 gap-4 p-5 sm:grid-cols-3">
              <div>
                <div className="mb-1 text-xs font-medium text-sky-900/70">Код терминала</div>
                <input
                  className="w-full rounded-lg border border-white/0 bg-slate-50 px-3 py-2 shadow-sm outline-none ring-1 ring-sky-200 text-slate-900"
                  value={terminalCode}
                  placeholder="терминал не определён"
                  disabled
                />
                <div className="mt-1 text-xs text-sky-900/60">
                  Код подставляется из POS (логин/ПИН) и синхронизируется по устройству.
                </div>
              </div>

              <div>
                <div className="mb-1 text-xs font-medium text-sky-900/70">Тип расхода</div>
                <select
                  className="w-full rounded-lg border border-white/0 bg-white px-3 py-2 shadow-sm outline-none ring-1 ring-sky-200 focus:ring-2 focus:ring-sky-400"
                  value={kind}
                  onChange={(e) => setKind(e.target.value as ExpenseKind)}
                  disabled={saving}
                >
                  <option value="road">Дорога</option>
                  <option value="promoter_salary">Зарплата промоутера</option>
                  <option value="meal">Обед</option>
                  <option value="consumables">Расходники</option>
                  <option value="misc">Прочее</option>
                </select>
              </div>

              <div className="rounded-xl bg-gradient-to-br from-sky-50 to-white p-3 ring-1 ring-sky-100">
                {loadingMeta ? (
                  <div className="text-sm text-sky-900/70">Проверяю терминал…</div>
                ) : (
                  <div className="text-sm text-sky-900">
                    <div>
                      Терминал: <b>{terminalCode || '—'}</b>
                    </div>
                    {branchName || branchId ? (
                      <div>
                        Филиал: <b>{branchName || branchId}</b>
                      </div>
                    ) : (
                      <div className="mt-1 text-xs text-slate-500">
                        Смены POS не найдены. Расходы всё равно учитываются по терминалу в
                        отчётах.
                      </div>
                    )}
                    {shiftId && (
                      <div className="mt-1 text-[11px] text-slate-500">
                        Найдена POS-смена <b>#{shiftId}</b>.
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Content */}
      <div className="mx-auto max-w-5xl space-y-6 px-4 pb-10">
        {/* Form card */}
        <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
          <form onSubmit={onSubmit} className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-sm text-slate-700">Дата</label>
                <input
                  type="date"
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 shadow-sm outline-none focus:ring-2 focus:ring-sky-400"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  disabled={saving}
                />
              </div>
              <div>
                <label className="mb-1 block text-sm text-slate-700">Сумма (сом)</label>
                <input
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 shadow-sm outline-none focus:ring-2 focus:ring-sky-400"
                  inputMode="decimal"
                  placeholder="250"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  disabled={saving}
                />
              </div>
              <div>
                <label className="mb-1 block text-sm text-slate-700">Комментарий</label>
                <input
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 shadow-sm outline-none focus:ring-2 focus:ring-sky-400"
                  placeholder="Комментарий (необязательно)"
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  disabled={saving}
                />
              </div>
            </div>

            {kind === 'road' && (
              <>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-sm text-slate-700">Откуда</label>
                    <input
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 shadow-sm outline-none focus:ring-2 focus:ring-sky-400"
                      placeholder="Дордой"
                      value={routeFrom}
                      onChange={(e) => setRouteFrom(e.target.value)}
                      disabled={saving}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-sm text-slate-700">Куда</label>
                    <input
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 shadow-sm outline-none focus:ring-2 focus:ring-sky-400"
                      placeholder="Сокулук"
                      value={routeTo}
                      onChange={(e) => setRouteTo(e.target.value)}
                      disabled={saving}
                    />
                  </div>
                </div>

                <div className="mt-1 flex flex-wrap items-center gap-2">
                  <span className="text-sm text-slate-600">Быстрый маршрут:</span>
                  <button
                    type="button"
                    className="rounded-lg bg-gradient-to-r from-sky-500 to-blue-600 px-2 py-1 text-xs font-medium text-white shadow-sm hover:from-sky-600 hover:to-blue-700"
                    onClick={() => preset('Дордой', 'Сокулук')}
                    disabled={saving}
                  >
                    Дордой → Сокулук
                  </button>
                  <button
                    type="button"
                    className="rounded-lg bg-gradient-to-r from-sky-500 to-blue-600 px-2 py-1 text-xs font-medium text-white shadow-sm hover:from-sky-600 hover:to-blue-700"
                    onClick={() => preset('Сокулук', 'Дордой')}
                    disabled={saving}
                  >
                    Сокулук → Дордой
                  </button>

                  <span className="ml-2 text-xs text-slate-500">
                    {loadingLastAmt
                      ? 'Ищу прошлую сумму…'
                      : lastRoadAmount != null
                        ? `Последняя сумма: ${lastRoadAmount.toFixed(2)}`
                        : 'Ранее по этому направлению расходов не было'}
                  </span>

                  {lastRoadAmount != null && (
                    <button
                      type="button"
                      className="rounded-lg border border-sky-200 px-2 py-1 text-xs text-sky-700 hover:bg-sky-50"
                      onClick={() => setAmount(lastRoadAmount!.toString())}
                      disabled={saving}
                    >
                      Подставить сумму
                    </button>
                  )}
                </div>
              </>
            )}

            {kind === 'promoter_salary' && (
              <div>
                <label className="mb-1 block text-sm text-slate-700">Сотрудник (промоутер)</label>
                <select
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 shadow-sm outline-none focus:ring-2 focus:ring-sky-400"
                  value={employeeId}
                  onChange={(e) => setEmployeeId(e.target.value)}
                  disabled={saving || employees.length === 0}
                >
                  <option value="">— выбери сотрудника —</option>
                  {employees.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.full_name}
                    </option>
                  ))}
                </select>
                <p className="mt-1 text-xs text-slate-500">
                  Список подтягивается по филиалу POS, если он настроен.
                </p>
              </div>
            )}

            <div className="pt-1">
              <button
                type="submit"
                disabled={saving || !canSubmit}
                className="inline-flex items-center justify-center rounded-xl bg-gradient-to-r from-sky-500 to-blue-700 px-5 py-2.5 text-white shadow-lg transition hover:from-sky-600 hover:to-blue-800 disabled:opacity-60"
              >
                {saving ? 'Сохраняю…' : 'Сохранить'}
              </button>
            </div>
          </form>
        </div>

        {/* Daily totals */}
        <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
          <div className="mb-3 text-lg font-semibold text-slate-800">
            Итоги за {date} <span className="text-slate-500">(терминал {terminalCode || '—'})</span>
          </div>
          <div className="overflow-x-auto text-sm">
            <table className="min-w-full border border-slate-200">
              <thead className="bg-gradient-to-r from-sky-50 to-blue-50">
                <tr>
                  <th className="border border-slate-200 px-3 py-2 text-left">Категория</th>
                  <th className="border border-slate-200 px-3 py-2 text-left">Сумма</th>
                </tr>
              </thead>
              <tbody>
                {totals.map((r) => (
                  <tr key={r.category}>
                    <td className="border border-slate-200 px-3 py-2">{r.category}</td>
                    <td className="border border-slate-200 px-3 py-2">
                      {format(r.amount_total)}
                    </td>
                  </tr>
                ))}
                <tr>
                  <td className="border border-slate-200 px-3 py-2 font-semibold">Итого</td>
                  <td className="border border-slate-200 px-3 py-2 font-semibold">
                    {format(totalToday)}
                  </td>
                </tr>
                {totals.length === 0 && (
                  <tr>
                    <td className="border border-slate-200 px-3 py-2" colSpan={2}>
                      Нет данных
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Recent operations */}
        <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
          <div className="mb-3 text-lg font-semibold text-slate-800">
            Последние операции{' '}
            <span className="text-slate-500">(терминал {terminalCode || '—'})</span>
          </div>
          <div className="overflow-x-auto text-sm">
            <table className="min-w-full border border-slate-200">
              <thead className="bg-gradient-to-r from-sky-50 to-blue-50">
                <tr>
                  <th className="border border-slate-200 px-3 py-2 text-left">ID</th>
                  <th className="border border-slate-200 px-3 py-2 text-left">Дата</th>
                  <th className="border border-slate-200 px-3 py-2 text-left">Филиал</th>
                  <th className="border border-slate-200 px-3 py-2 text-left">Категория</th>
                  <th className="border border-slate-200 px-3 py-2 text-left">Сумма</th>
                  <th className="border border-slate-200 px-3 py-2 text-left">
                    Маршрут/Сотрудник
                  </th>
                </tr>
              </thead>
              <tbody>
                {recent.map((r) => (
                  <tr key={r.id}>
                    <td className="border border-slate-200 px-3 py-2">{r.id}</td>
                    <td className="border border-slate-200 px-3 py-2">{r.expense_date}</td>
                    <td className="border border-slate-200 px-3 py-2">{r.branch_name}</td>
                    <td className="border border-slate-200 px-3 py-2">{r.category}</td>
                    <td className="border border-slate-200 px-3 py-2">
                      {Number(r.amount).toFixed(2)}
                    </td>
                    <td className="border border-slate-200 px-3 py-2">
                      {r.category === 'road'
                        ? `${r.route_from || ''} → ${r.route_to || ''}`
                        : r.employee_name || ''}
                    </td>
                  </tr>
                ))}
                {recent.length === 0 && (
                  <tr>
                    <td className="border border-slate-200 px-3 py-2" colSpan={6}>
                      Нет данных
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
