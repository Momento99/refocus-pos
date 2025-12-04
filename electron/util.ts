import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { exec } from 'node:child_process';

export function findTerminalCode(): string | null {
  // 1) env
  if (process.env.REF_TERM_CODE) return process.env.REF_TERM_CODE;

  // 2) системные места
  const candidates = process.platform === 'win32'
    ? [
        'C:\\ProgramData\\refocus\\terminal.json',
        path.join(process.cwd(), 'terminal.json')
      ]
    : process.platform === 'darwin'
    ? [
        '/Library/Application Support/refocus/terminal.json',
        path.join(process.cwd(), 'terminal.json')
      ]
    : [
        '/etc/refocus/terminal.json',
        path.join(process.cwd(), 'terminal.json')
      ];

  for (const file of candidates) {
    try {
      if (fs.existsSync(file)) {
        const j = JSON.parse(fs.readFileSync(file, 'utf-8'));
        if (j?.terminal_code) return String(j.terminal_code);
      }
    } catch {}
  }

  // 3) fallback: SK-<hostname>
  const host = os.hostname().replace(/[^a-z0-9]/gi, '').slice(0, 6).toUpperCase();
  return `SK-${host || 'XX'}`;
}

export function shutdownMachine(): Promise<void> {
  return new Promise((resolve, reject) => {
    let cmd: string;
    if (process.platform === 'win32') {
      cmd = 'shutdown /s /t 0';
    } else if (process.platform === 'darwin') {
      cmd = 'osascript -e \'tell app "System Events" to shut down\'';
    } else {
      // требуется право без пароля: polkit/sudoers для systemctl poweroff
      cmd = 'systemctl poweroff || poweroff';
    }
    exec(cmd, (err) => (err ? reject(err) : resolve()));
  });
}
