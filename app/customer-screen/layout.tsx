// app/customer-screen/layout.tsx
// ⚡ Тут убираем <html>/<body>, оставляем только div

export default function CustomerScreenLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-dvh bg-slate-50 antialiased">
      {children}
    </div>
  );
}
