// app/pos/login/page.tsx
import { Suspense } from 'react';
import LoginClient from './LoginClient';

// отключаем статическую генерацию и пререндер с searchParams
export const dynamic = 'force-dynamic';

export default function Page() {
  return (
    <Suspense fallback={null}>
      <LoginClient />
    </Suspense>
  );
}
