import { Field } from "@/components/ui";
import { LEAVE_TYPES, today } from "@/lib/format";
export const LeaveFields = () => (
  <>
    <Field label="نوع الإجازة"><select name="type" className="input">{Object.entries(LEAVE_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
    <div className="grid grid-cols-2 gap-3"><Field label="أول يوم"><input type="date" name="from" className="input" required defaultValue={today()} /></Field><Field label="آخر يوم"><input type="date" name="to" className="input" required defaultValue={today()} /></Field></div>
    <Field label="السبب"><input name="reason" className="input" /></Field>
    <p className="text-[.87rem] text-muted">يوم الراحة والإجازات الرسمية مابيتحسبوش من الأيام.</p>
  </>
);
