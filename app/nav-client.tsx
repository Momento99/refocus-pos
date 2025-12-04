"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export default function NavClient() {
    const pathname = usePathname();

    const item = (href: string, label: string) => {
        const active = pathname === href || pathname?.startsWith(`${href}/`);
        return (
            <Link
                href={href}
                className={`px-3 py-2 rounded-lg text-sm font-medium transition ${active
                        ? "text-white bg-indigo-600"
                        : "text-slate-700 hover:bg-slate-100"
                    }`}
            >
                {label}
            </Link>
        );
    };

    return (
        <header className="sticky top-0 z-40 bg-white/90 backdrop-blur border-b border-slate-200">
            <div className="mx-auto max-w-7xl px-4 sm:px-6 py-3 flex items-center justify-between">
                <Link href="/" className="text-base font-semibold text-slate-900">
                    Refocus POS
                </Link>
                <nav className="flex items-center gap-2">
                    {item("/new-order", "Новый заказ")}
                    {item("/orders", "Заказы")}
                    {item("/customers", "Клиенты")}
                </nav>
            </div>
        </header>
    );
}
