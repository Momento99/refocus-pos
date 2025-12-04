'use client';

import React, { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import getSupabase from '@/lib/supabaseClient';

type Branch = { id: number; name: string };

export default function NewRoadExpensePage() {
  const supabase = getSupabase();
  const [branches, setBranches] = useState<Branch[]>([]);
  const [branchId, setBranchId] = useState<string>('');
  const [expenseDate, setExpenseDate] = useState<string>(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [routeFrom, setRouteFrom] = useState('');
  const [routeTo, setRouteTo] = useState('');
  const [amount, setAmount] = useState<string>('');
  const [comment, setComment] = useState('');
  const [saving, setSaving] = useState(false);
  const [userId, setUserId] = useState<string | null>(null);

  useEffect(() => {
    // делаем клиент доступным в консоли: window.sb
    // только для отладки на этой странице
    (globalThis as any).sb = supabase;

    let mounted = true;
    (async () => {
      // 1) кто мы
      const { data: authData } = await supabase.auth.getUser();
      if (mounted) setUserId(authData?.user?.id ?? null);

      // 2) филиалы
      const { data: br, error: brErr } = await supabase
        .from('branches')
        .select('id,name')
        .order('id', { ascending: true });

      if (!mounted) return;
      if (brErr) {
        toast.error('Не удалось загрузить филиалы');
        return;
      }
      setBranches((br || []) as Branch[]);
    })();

    return () => {
      mounted = false;
    };
  }, [supabase]);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();

    const { data: authData } = await supabase.auth.getUser();
    const user = authData?.user;
    if (!user) {
      toast.error('Нет сессии. Войди в систему.');
      return;
    }

    if (!branchId) {
      toast.error('Выбери филиал');
      return;
    }
    if (!routeFrom.trim() || !routeTo.trim()) {
      toast.error('Укажи маршрут: откуда и куда');
      return;
    }
    const amt = Number(String(amount).replace(',', '.'));
    if (!Number.isFinite(amt) || amt <= 0) {
      toast.error('Сумма должна быть больше 0');
      return;
    }

    setSaving(true);

    const payload = {
      branch_id: Number(branchId),
      category: 'road' as const,
      amount: amt,
      expense_date: expenseDate,
      route_from: routeFrom.trim(),
      route_to: routeTo.trim(),
      comment: comment.trim() || null,
      created_by: user.id, // критично для RLS
    };

    const { data, error } = await supabase
      .from('expenses')
      .insert([payload])
      .select('id')
      .single();

    setSaving(false);

    if (error) {
      console.error('Insert error:', error);
      toast.error(`Ошибка: ${error.message}`);
      return;
    }

    toast.success(`Сохранено. ID=${data?.id}`);
    setRouteFrom('');
    setRouteTo('');
    setAmount('');
    setComment('');
  }

  return (
    <div className="p-6 max-w-xl mx-auto">
      <h1 className="text-2xl font-semibold mb-2">Новая расходная: дорога</h1>

      <div className="text-xs mb-4 p-2 border rounded">
        Пользователь: <code>{userId ?? 'нет сессии'}</code>
      </div>

      <form onSubmit={onSubmit} className="space-y-4">
        <div>
          <label className="block text-sm mb-1">Филиал</label>
          <select
            className="w-full border rounded p-2"
            value={branchId}
            onChange={(e) => setBranchId(e.target.value)}
            disabled={saving}
          >
            <option value="">— выбери филиал —</option>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.id}. {b.name}
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-sm mb-1">Дата</label>
            <input
              type="date"
              className="w-full border rounded p-2"
              value={expenseDate}
              onChange={(e) => setExpenseDate(e.target.value)}
              disabled={saving}
            />
          </div>
          <div>
            <label className="block text-sm mb-1">Откуда</label>
            <input
              className="w-full border rounded p-2"
              placeholder="Дордой"
              value={routeFrom}
              onChange={(e) => setRouteFrom(e.target.value)}
              disabled={saving}
            />
          </div>
          <div>
            <label className="block text-sm mb-1">Куда</label>
            <input
              className="w-full border rounded p-2"
              placeholder="Сокулук"
              value={routeTo}
              onChange={(e) => setRouteTo(e.target.value)}
              disabled={saving}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-sm mb-1">Сумма (сом)</label>
            <input
              className="w-full border rounded p-2"
              inputMode="decimal"
              placeholder="250"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              disabled={saving}
            />
          </div>
          <div>
            <label className="block text-sm mb-1">Комментарий</label>
            <input
              className="w-full border rounded p-2"
              placeholder="Такси, чек №..."
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              disabled={saving}
            />
          </div>
        </div>

        <div className="pt-2">
          <button
            type="submit"
            disabled={saving}
            className="border rounded px-4 py-2 disabled:opacity-60"
          >
            {saving ? 'Сохраняю…' : 'Сохранить'}
          </button>
        </div>
      </form>

      <p className="text-xs text-gray-500 mt-4">
        Для вставки нужна роль в <code>user_branch_roles</code> по выбранному филиалу.
        Клиент Supabase доступен в консоли как <code>window.sb</code>.
      </p>
    </div>
  );
}
