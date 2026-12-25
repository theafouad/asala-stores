/** شعار أصالة. النسبة ثابتة 1508×856 عشان الصفحة ماتتحركش وهو بيحمّل. */
export function Logo({ className = "", large }: { className?: string; large?: boolean }) {
  return <img src={`/brand/logo-${large ? 960 : 360}.webp`} width={1508} height={856} alt="أصالة" fetchPriority={large ? "high" : undefined} className={`h-auto ${className}`} />;
}
/** ملون على الشاشة، وخطوط سودا في الطباعة عشان طابعة الفواتير الحرارية */
export function PrintLogo({ className = "" }: { className?: string }) {
  return (
    <>
      <Logo className={`${className} print:hidden`} />
      <img src="/brand/logo-print.png" width={760} height={431} alt="أصالة" className={`hidden h-auto print:block ${className}`} />
    </>
  );
}
