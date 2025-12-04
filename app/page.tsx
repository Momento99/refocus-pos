import Link from "next/link";

export default function Home() {
  return (
    <main className="mx-auto max-w-7xl p-6">
      <div className="grid gap-4 md:grid-cols-2">
        <Link
          href="/orders"
          className="rounded-2xl border border-slate-200 p-6 hover:shadow transition bg-white"
        >
          <div className="text-lg font-semibold">Заказы</div>
          <div className="text-sm text-slate-600 mt-1">
            Просмотр, выдача, оплаты
          </div>
        </Link>
        <Link
          href="/customers"
          className="rounded-2xl border border-slate-200 p-6 hover:shadow transition bg-white"
        >
          <div className="text-lg font-semibold">Клиенты</div>
          <div className="text-sm text-slate-600 mt-1">
            Профили клиентов, история и заметки
          </div>
        </Link>
      </div>
    </main>
  );
}
