export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || !process.env.ASALA_DESKTOP) return;
  const { prepareDesktop } = await import("./services/desktop");
  await prepareDesktop();
}
