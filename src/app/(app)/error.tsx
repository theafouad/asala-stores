"use client";
export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return <div className="panel p-6"><h1>الصفحة ماحمّلتش</h1><p className="my-3 text-muted">ممكن يكون الاتصال بقاعدة البيانات وقع لحظة.</p><button className="btn" onClick={reset}>جرّب تاني</button></div>;
}
