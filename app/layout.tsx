import './globals.css';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Refocus POS',
  description: 'Refocus — точка продаж и CRM',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  // маленький инлайновый скрипт без use client
  const syncScript = `
    (function () {
      try {
        var m = document.cookie.match(/(?:^|; )pos_session_id=([^;]+)/);
        if (m && !sessionStorage.getItem('pos_session_id')) {
          sessionStorage.setItem('pos_session_id', decodeURIComponent(m[1]));
        }
        var t = document.cookie.match(/(?:^|; )pos_terminal_code=([^;]+)/);
        if (t && !localStorage.getItem('pos_terminal_code')) {
          localStorage.setItem('pos_terminal_code', decodeURIComponent(t[1]));
        }
      } catch (_) {}
    })();
  `;

  return (
    <html lang="ru">
      <body>
        {children}
        <script dangerouslySetInnerHTML={{ __html: syncScript }} />
      </body>
    </html>
  );
}
