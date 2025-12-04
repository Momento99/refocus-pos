// app/api/payroll/day/route.ts
import { NextRequest, NextResponse } from 'next/server';

// чтобы Next не пытался рендерить страницу
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);

  const employeeId = Number(searchParams.get('employeeId'));
  const branchId = Number(searchParams.get('branchId'));
  const date = (searchParams.get('date') || '').trim(); // YYYY-MM-DD

  if (!employeeId || !branchId || !date) {
    return NextResponse.json(
      { ok: false, error: 'Missing required params: employeeId, branchId, date' },
      { status: 400 }
    );
  }

  // Пинг-ответ, чтобы убедиться что роут жив. Логику расчёта прикрутим следующим шагом.
  return NextResponse.json({
    ok: true,
    employeeId,
    branchId,
    day: date,
  });
}
