// components/Nav.tsx
'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Layers, ShoppingCart, Users, LayoutGrid, Clock } from 'lucide-react';

const links = [
  { href: '/new-order', label: 'Новый заказ', icon: Layers },
  { href: '/orders', label: 'Заказы', icon: ShoppingCart },
  { href: '/customers', label: 'Клиенты', icon: Users },
  // новый пункт
  { href: '/my-shift', label: 'Моя смена', icon: Clock },
];

export default function Nav() {
  const pathname = usePathname();
  const isActive = (href: string) =>
    pathname === href || (href !== '/' && pathname.startsWith(href));

  return (
    <header className="sticky top-0 z-50">
      {/* градиентная плашка сверху — фирменный акцент */}
      <div className="h-1 w-full bg-gradient-to-r from-[#182a52] via-[#24469a] to-[#4f8ff0]" />

      {/* полупрозрачная панель с блюром */}
      <div className="backdrop-blur supports-[backdrop-filter]:bg-white/70 bg-white/90 border-b border-slate-200">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 h-14 flex items-center justify-between">
          {/* Лого/название */}
          <Link
            href="/new-order"
            className="group inline-flex items-center gap-3"
            aria-label="Refocus • POS & CRM"
          >
            <div className="grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-[#182a52] via-[#24469a] to-[#4f8ff0] text-white shadow-sm ring-1 ring-white/20">
              <LayoutGrid size={16} />
            </div>
            <div className="leading-tight">
              <div className="text-[12px] text-slate-500">REFOCUS</div>
              <div className="text-sm font-semibold tracking-tight bg-gradient-to-r from-slate-900 to-slate-700 bg-clip-text text-transparent">
                POS & CRM
              </div>
            </div>
          </Link>

          {/* Навигация */}
          <nav className="hidden md:flex items-center gap-1">
            {links.map(({ href, label, icon: Icon }) => {
              const active = isActive(href);
              return (
                <Link
                  key={href}
                  href={href}
                  aria-current={active ? 'page' : undefined}
                  className={[
                    'relative inline-flex items-center gap-2 px-3 py-2 rounded-xl text-sm transition select-none ring-1',
                    active
                      ? 'text-white bg-gradient-to-r from-[#182a52] via-[#24469a] to-[#4f8ff0] ring-white/20 shadow-sm'
                      : 'text-slate-700 bg-white ring-slate-200 hover:bg-slate-50',
                  ].join(' ')}
                >
                  {/* активный индикатор-подсветка снизу */}
                  {active && (
                    <span className="absolute -bottom-[6px] left-1/2 h-[3px] w-7 -translate-x-1/2 rounded-full bg-gradient-to-r from-[#182a52] via-[#24469a] to-[#4f8ff0]" />
                  )}
                  <Icon size={16} className={active ? 'opacity-100' : 'text-slate-500'} />
                  {label}
                </Link>
              );
            })}
          </nav>

          {/* Мобильный компакт */}
          <div className="md:hidden">
            <div className="flex items-center gap-2">
              {links.map(({ href, icon: Icon }) => {
                const active = isActive(href);
                return (
                  <Link
                    key={href}
                    href={href}
                    className={[
                      'grid h-9 w-9 place-items-center rounded-xl ring-1 transition',
                      active
                        ? 'text-white bg-gradient-to-br from-[#182a52] via-[#24469a] to-[#4f8ff0] ring-white/20'
                        : 'text-slate-600 bg-white ring-slate-200 hover:bg-slate-50',
                    ].join(' ')}
                    aria-label={href}
                    aria-current={active ? 'page' : undefined}
                  >
                    <Icon size={16} />
                  </Link>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </header>
  );
}
