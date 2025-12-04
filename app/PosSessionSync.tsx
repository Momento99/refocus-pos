'use client';
import { useEffect } from 'react';

function getCookie(name: string) {
  return document.cookie
    .split('; ')
    .find(row => row.startsWith(name + '='))?.split('=')[1];
}

export default function PosSessionSync() {
  useEffect(() => {
    // если sessionStorage пуст, но есть cookie — восстановим
    const sidCookie = getCookie('pos_session_id');
    if (!sessionStorage.getItem('pos_session_id') && sidCookie) {
      sessionStorage.setItem('pos_session_id', sidCookie);
    }

    const termCookie = getCookie('pos_terminal_code');
    const termLS = localStorage.getItem('pos_terminal_code') || localStorage.getItem('terminal_code');
    if (!termLS && termCookie) {
      try { localStorage.setItem('pos_terminal_code', decodeURIComponent(termCookie)); } catch {}
    }
  }, []);

  return null;
}
