import Link from "next/link";
export default function NotFound() {
  return <main className="mx-auto max-w-md p-10"><h1>مش لاقيين الصفحة دي</h1><p className="my-3 text-muted">الرابط غلط أو العنصر اتمسح.</p><Link className="btn" href="/">الرجوع للنظام</Link></main>;
}
