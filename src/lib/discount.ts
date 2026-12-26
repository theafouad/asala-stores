/** gift: اشتري value قطعة واللي بعدهم هدية */
export type DiscountKind = "percent" | "fixed" | "gift";
export type DiscountRule = {
  id: number; name: string; kind: DiscountKind; value: number;
  scope: "all" | "category" | "product" | "customer"; targetId: number | null; minTotal: number;
};
export type Line = { productId: number; categoryId: number; price: number; qty: number };

export const MAX_GIFT = 9;
const NEXT = ["التانية", "التالتة", "الرابعة", "الخامسة", "السادسة", "السابعة", "التامنة", "التاسعة", "العاشرة"];
/** «اشتري قطعتين والتالتة هدية» */
export const giftLabel = (n: number) => `اشتري ${n === 1 ? "قطعة" : n === 2 ? "قطعتين" : `${n} قطع`} و${NEXT[n - 1] ?? "اللي بعدهم"} هدية`;

const matches = (rule: DiscountRule, l: Line) => (rule.scope === "category" ? l.categoryId === rule.targetId : rule.scope === "product" ? l.productId === rule.targetId : true);
/** الأرخص هو الهدية، وكل مجموعة كاملة ليها هدية واحدة */
function giftValue(buy: number, lines: Line[]) {
  let free = Math.floor(lines.reduce((s, l) => s + l.qty, 0) / (buy + 1)), total = 0;
  for (const l of [...lines].sort((a, b) => a.price - b.price)) { const n = Math.min(free, l.qty); total += n * l.price; free -= n; }
  return total;
}
/** ناقص قطعة واحدة بس عشان الهدية تتحسب؟ عشان الكاشير يقول للعميلة */
export const oneAwayFromGift = (rule: DiscountRule, lines: Line[], customerId: number | null) =>
  rule.kind === "gift" && (rule.scope !== "customer" || rule.targetId === customerId)
  && lines.reduce((s, l) => s + (matches(rule, l) ? l.qty : 0), 0) % (rule.value + 1) === rule.value;

/** نفس الحسبة في المتصفح (للعرض) وعلى السيرفر (للتسجيل). بترجع الخصم الكلي ونصيب كل سطر. */
export function computeDiscount(rule: DiscountRule | null, lines: Line[], customerId: number | null) {
  const none = { total: 0, perLine: lines.map(() => 0) };
  if (!rule) return none;
  const subtotal = lines.reduce((s, l) => s + l.price * l.qty, 0);
  if (subtotal < rule.minTotal) return none;
  if (rule.scope === "customer" && rule.targetId !== customerId) return none;
  const eligible = lines.map((l) => matches(rule, l));
  const base = lines.reduce((s, l, i) => s + (eligible[i] ? l.price * l.qty : 0), 0);
  if (!base) return none;
  const total = rule.kind === "gift" ? giftValue(rule.value, lines.filter((_, i) => eligible[i]))
    : rule.kind === "percent" ? Math.round((base * rule.value) / 100) : Math.min(rule.value, base);
  if (!total) return none;
  // الهدية كمان بتتوزع على القطع كلها، عشان محدش يرجّع المدفوع بسعره الكامل ويحتفظ بالهدية
  // توزيع تراكمي: مجموع الأسطر بيساوي الخصم بالقرش بالظبط
  let seen = 0, given = 0;
  const perLine = lines.map((l, i) => {
    if (!eligible[i]) return 0;
    seen += l.price * l.qty;
    const share = Math.round((total * seen) / base) - given;
    given += share;
    return share;
  });
  return { total, perLine };
}

/** المبلغ المردود لما عدد المرتجع من السطر يزيد من before إلى after */
export function refundFor(item: { qty: number; price: number; discount: number }, before: number, after: number) {
  const net = item.qty * item.price - item.discount;
  return Math.round((net * after) / item.qty) - Math.round((net * before) / item.qty);
}
