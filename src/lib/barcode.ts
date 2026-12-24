/** باركود داخلي EAN-13 يبدأ بـ 20 (نطاق مخصص للاستخدام جوه المحلات) */
export function internalBarcode(n: number) {
  const body = "20" + String(n).padStart(10, "0");
  const sum = [...body].reduce((s, d, i) => s + Number(d) * (i % 2 ? 3 : 1), 0);
  return body + ((10 - (sum % 10)) % 10);
}
const L = ["0001101", "0011001", "0010011", "0111101", "0100011", "0110001", "0101111", "0111011", "0110111", "0001011"];
const PARITY = ["LLLLLL", "LLGLGG", "LLGGLG", "LLGGGL", "LGLLGG", "LGGLLG", "LGGGLL", "LGLGLG", "LGLGGL", "LGGLGL"];
const flip = (s: string) => [...s].map((c) => (c === "1" ? "0" : "1")).join("");
/** 95 خانة: 1 = خط أسود */
export function ean13Bits(code: string) {
  if (!/^\d{13}$/.test(code)) return null;
  const p = PARITY[Number(code[0])];
  const left = [...code.slice(1, 7)].map((d, i) => {
    const l = L[Number(d)];
    return p[i] === "L" ? l : [...flip(l)].reverse().join("");
  });
  const right = [...code.slice(7)].map((d) => flip(L[Number(d)]));
  return `101${left.join("")}01010${right.join("")}101`;
}
