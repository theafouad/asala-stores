export const PERMISSIONS = {
  "pos.sell": ["البيع", "البيع وإصدار الفواتير"],
  "sales.view": ["البيع", "عرض فواتير كل الكاشيرين"],
  "sales.return": ["البيع", "عمل مرتجع"],
  "customers.manage": ["البيع", "العملاء"],
  "discounts.manage": ["البيع", "إنشاء وإيقاف الخصومات"],
  "products.view": ["المخزن", "عرض المنتجات والأرصدة"],
  "products.manage": ["المخزن", "إضافة وتعديل المنتجات والأسعار"],
  "stock.manage": ["المخزن", "استلام ونقل وجرد وتعديل الرفوف"],
  "suppliers.manage": ["المخزن", "الموردين وفواتير الشراء والدفعات"],
  "cost.view": ["الحسابات", "رؤية التكلفة والأرباح"],
  "analytics.view": ["الحسابات", "التحليلات والصفحة الرئيسية"],
  "payroll.manage": ["العمال", "المرتبات والخصومات والسلف"],
  "hr.manage": ["العمال", "العمال والحضور والإجازات"],
  "attendance.self": ["العمال", "تسجيل حضوري بنفسي من حسابي"],
  "data.import": ["النظام", "رفع وتنزيل البيانات بشيت Excel"],
  "users.manage": ["النظام", "المستخدمين والصلاحيات"],
  "settings.manage": ["النظام", "الإعدادات"],
  "audit.view": ["النظام", "سجل العمليات"],
} as const satisfies Record<string, readonly [string, string]>;

export type Permission = keyof typeof PERMISSIONS;
export const ALL_PERMISSIONS = Object.keys(PERMISSIONS) as Permission[];

export const DEFAULT_ROLES: { key: string; name: string; permissions: Permission[] }[] = [
  { key: "owner", name: "المالك", permissions: ALL_PERMISSIONS },
  { key: "accountant", name: "المحاسب", permissions: ALL_PERMISSIONS.filter((p) => p !== "attendance.self") },
  { key: "cashier", name: "كاشير", permissions: ["pos.sell", "customers.manage", "products.view"] },
  { key: "warehouse", name: "أمين مخزن", permissions: ["products.view", "stock.manage"] },
];

export type CurrentUser = {
  id: number; name: string; username: string; roleId: number; roleKey: string | null; roleName: string;
  employeeId: number | null; permissions: Permission[];
};
export const can = (u: Pick<CurrentUser, "permissions">, p: Permission) => u.permissions.includes(p);
