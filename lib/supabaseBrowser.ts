// lib/supabaseBrowser.ts
'use client';

// Переиспользуем твой клиент, чтобы не дублировать логику
import getSupabase from './supabaseClient';

/** Клиент Supabase для браузера (покупательский экран) */
export function getBrowserSupabase() {
  return getSupabase();
}

export default getBrowserSupabase;
