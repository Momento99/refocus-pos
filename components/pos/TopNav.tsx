// components/TopNav.tsx
'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import React from 'react';
import { useRestorePosSession } from '@/hooks/useRestorePosSession';

type NavItem = { href: string; label: string };

export default function TopNav() {
  useRestorePosSession();
  const pathname = usePathname() || '/new-order';

  const NAV: NavItem[] = [
    { href: '/new-order', label: 'Новый заказ' },
    { href: '/orders',    label: 'Заказы' },
    { href: '/customers', label: 'Клиенты' },
    { href: '/expenses',  label: 'Расходы' },
    { href: '/my-shift',  label: 'Моя смена' }, // ← добавили
  ];

  const Tab = ({ href, children }: { href: string; children: React.ReactNode }) => {
    const active = pathname === href || pathname.startsWith(href + '/');
    return (
      <Link
        href={href}
        className={[
          'px-3 py-1.5 rounded-lg text-sm border transition',
          active
            ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
            : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
        ].join(' ')}
        aria-current={active ? 'page' : undefined}
      >
        {children}
      </Link>
    );
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      {NAV.map(item => (
        <Tab key={item.href} href={item.href}>
          {item.label}
        </Tab>
      ))}
    </div>
  );
}
