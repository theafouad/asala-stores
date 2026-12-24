export type DiscountRule = {
  id: number; name: string; kind: "percent" | "fixed"; value: number;
  scope: "all" | "category" | "product" | "customer"; targetId: number | null; minTotal: number;
};
export type Line = { productId: number; categoryId: number; price: number; qty: number };

/** نفس الحسبة في المتصفح (للعرض) وعلى السيرفر (للتسجيل). بترجع الخصم الكلي ونصيب كل سطر. */
export function computeDiscount(rule: DiscountRule | null, lines: Line[], customerId: number | null) {
  const none = { total: 0, perLine: lines.map(() => 0) };
  if (!rule) return none;
  const subtotal = lines.reduce((s, l) => s + l.price * l.qty, 0);
  if (subtotal < rule.minTotal) return none;
  if (rule.scope === "customer" && rule.targetId !== customerId) return none;
  const eligible = lines.map((l) =>
    rule.scope === "category" ? l.categoryId === rule.targetId : rule.scope === "product" ? l.productId === rule.targetId : true,
  );
  const base = lines.reduce((s, l, i) => s + (eligible[i] ? l.price * l.qty : 0), 0);
  if (!base) return none;
  const total = rule.kind === "percent" ? Math.round((base * rule.value) / 100) : Math.min(rule.value, base);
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
