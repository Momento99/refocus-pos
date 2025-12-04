// next.config.ts
import type { NextConfig } from 'next';
import path from 'node:path';

const nextConfig: NextConfig = {
  // нужен для .next/standalone
  output: 'standalone',

  // если у тебя не монорепа — можно вообще убрать эту строку.
  // оставляю корректный вариант на верхнем уровне, как требует Next 15.
  outputFileTracingRoot: path.resolve(__dirname),

  // НЕ клади сюда experimental.outputFileTracingRoot — его больше не существует
  eslint: { ignoreDuringBuilds: true },
  typescript: { ignoreBuildErrors: true },
};

export default nextConfig;
