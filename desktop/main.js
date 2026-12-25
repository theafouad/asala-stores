/**
 * تطبيق الويندوز: بيشغل السيرفر وقاعدة البيانات على الجهاز نفسه وبيعرض النظام في شباك.
 * الصفحات معزولة عن الجهاز، وكل اللي تقدر تطلبه موجود في preload.js.
 */
const { app, BrowserWindow, dialog, ipcMain, Menu, shell, utilityProcess, session } = require("electron");
const fs = require("node:fs"), net = require("node:net"), os = require("node:os"), path = require("node:path");

if (process.env.ASALA_USER_DATA) app.setPath("userData", process.env.ASALA_USER_DATA); // للاختبار
app.setAppUserModelId("com.asala.stores");
if (!app.requestSingleInstanceLock()) app.quit(); // قاعدة البيانات بتتفتح من مكان واحد بس
else start();

function start() {
  const home = app.getPath("userData"), file = path.join(home, "config.json"), logFile = path.join(home, "logs", "server.log");
  const server = path.join(app.isPackaged ? process.resourcesPath : __dirname, "server");
  let win = null, child = null, port = 0, closing = false, restarting = false, log = null, crashes = [];

  const defaults = () => ({ backupDir: path.join(app.getPath("documents"), "Asala Backup"), mirrorDir: "", backupEvery: 60, lan: false, port: 4100 });
  const read = () => { try { return { ...defaults(), ...JSON.parse(fs.readFileSync(file, "utf8")) }; } catch { return defaults(); } };
  const write = (c) => { fs.mkdirSync(home, { recursive: true }); fs.writeFileSync(`${file}.tmp`, JSON.stringify(c, null, 2)); fs.renameSync(`${file}.tmp`, file); };
  const origin = () => `http://127.0.0.1:${port}`;

  const free = (p, host) => new Promise((ok) => { const s = net.createServer().once("error", () => ok(false)).once("listening", () => s.close(() => ok(true))).listen(p, host); });
  async function choosePort(c) { const host = c.lan ? "0.0.0.0" : "127.0.0.1";
    // نفس المنفذ دايمًا، عشان رابط الأجهزة التانية مايتغيرش. بعد إعادة التشغيل ممكن يحتاج لحظة يفضى
    for (let i = 0; i < 24; i++) { if (await free(c.port, host)) return c.port; await new Promise((r) => setTimeout(r, 250)); }
    for (let p = c.port + 1; p < c.port + 50; p++) if (await free(p, host)) return p; throw new Error("مفيش منفذ فاضي"); }

  async function startServer() {
    const c = read();
    if (!fs.existsSync(file)) write(c);
    port = await choosePort(c);
    fs.mkdirSync(path.dirname(logFile), { recursive: true });
    if (fs.existsSync(logFile) && fs.statSync(logFile).size > 5e6) fs.renameSync(logFile, `${logFile}.old`);
    log = fs.createWriteStream(logFile, { flags: "a" });
    log.write(`\n--- ${new Date().toISOString()} ${app.getVersion()}\n`);
    const env = { ...process.env, NODE_ENV: "production", PORT: String(port), HOSTNAME: c.lan ? "0.0.0.0" : "127.0.0.1", ASALA_DESKTOP: "1", ASALA_CONFIG: file, PGLITE_DIR: path.join(home, "data"), NEXT_TELEMETRY_DISABLED: "1" };
    for (const k of ["DATABASE_URL", "VERCEL", "ASALA_HUB", "ASALA_NO_WORKER"]) delete env[k];
    const p = utilityProcess.fork(path.join(server, "server.js"), [], { cwd: server, env, stdio: "pipe", serviceName: "asala-server" });
    child = p;
    p.stdout.on("data", (d) => log.write(d));
    p.stderr.on("data", (d) => log.write(d));
    let dead = false;
    p.on("exit", (code) => {
      dead = true;
      if (child === p) child = null;
      if (closing || restarting) return;
      crashes = [...crashes.filter((t) => Date.now() - t < 120_000), Date.now()];
      log.write(`server exit ${code}\n`);
      if (crashes.length < 4) void boot(); else fail("السيرفر وقف أكتر من مرة");
    });
    for (let i = 0; i < 240 && !dead; i++) {
      try { const r = await fetch(`${origin()}/login`, { redirect: "manual", signal: AbortSignal.timeout(20_000) }); if (r.status < 500) return true; } catch { /* لسه بيفتح */ }
      await new Promise((r) => setTimeout(r, 250));
    }
    if (!dead) throw new Error("السيرفر ماردش");
    return false; // exit handler بيتصرف
  }
  function fail(why) {
    if (closing) return;
    const c = dialog.showMessageBoxSync({ type: "error", title: "أصالة", message: "التطبيق ماقدرش يفتح", detail: `${why}\nبياناتك محفوظة زي ما هي.\nالتفاصيل في: ${logFile}`, buttons: ["جرّب تاني", "افتح ملف التفاصيل", "قفل"], defaultId: 0, cancelId: 2 });
    if (c === 0) { crashes = []; return void boot(); }
    if (c === 1) shell.showItemInFolder(logFile);
    closing = true; app.quit();
  }
  async function boot() {
    try { await win?.loadFile(path.join(__dirname, "splash.html")).catch(() => {}); if (await startServer()) await win?.loadURL(origin()); } catch (e) { fail(e.message); }
  }

  /** نسخة احتياطية ومزامنة أخيرة، وبعدها قفل قاعدة البيانات */
  function stopServer(backup) {
    return new Promise((ok) => {
      const p = child;
      if (!p) return ok();
      const kill = setTimeout(() => p.kill(), backup ? 45_000 : 10_000);
      p.once("exit", () => { clearTimeout(kill); ok(); });
      p.postMessage({ type: "close", backup });
    });
  }

  function createWindow() {
    win = new BrowserWindow({
      width: 1360, height: 860, minWidth: 900, minHeight: 600, show: false, title: "أصالة لانجيري", backgroundColor: "#430f28", autoHideMenuBar: true, icon: path.join(__dirname, "build", "icon.ico"),
      webPreferences: { preload: path.join(__dirname, "preload.js"), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false },
    });
    win.once("ready-to-show", () => { win.maximize(); win.show(); });
    win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) void shell.openExternal(url); return url.startsWith(origin() + "/") ? { action: "allow", overrideBrowserWindowOptions: { autoHideMenuBar: true, webPreferences: { preload: undefined } } } : { action: "deny" }; });
    win.webContents.on("will-navigate", (e, url) => { if (!url.startsWith(origin() + "/")) e.preventDefault(); });
    win.on("close", (e) => {
      if (closing) return;
      e.preventDefault(); closing = true;
      void (async () => { win.setProgressBar(2); await win.loadFile(path.join(__dirname, "splash.html"), { hash: "close" }).catch(() => {}); await stopServer(true); app.quit(); })();
    });
  }

  app.on("second-instance", () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.on("window-all-closed", () => app.quit());
  // قفل الويندوز نفسه: مفيش وقت لنسخة، بس قاعدة البيانات تتقفل
  app.on("before-quit", (e) => { if (child && !closing) { e.preventDefault(); win?.close(); } });

  const trusted = (e) => !!win && e.sender === win.webContents && e.senderFrame === win.webContents.mainFrame && e.senderFrame.url.startsWith(origin() + "/");
  const handle = (name, fn) => ipcMain.handle(name, (e, ...a) => { if (!trusted(e)) throw new Error("denied"); return fn(...a); });
  handle("get", () => {
    const c = read(), urls = c.lan ? Object.values(os.networkInterfaces()).flat().filter((i) => i && i.family === "IPv4" && !i.internal && !i.address.startsWith("169.254.")).map((i) => `http://${i.address}:${port}`) : [];
    return { ...c, urls, version: app.getVersion() };
  });
  let picked = new Set(); // مابنقبلش مسار غير اللي المستخدم اختاره بنفسه من شباك ويندوز
  handle("pick", async () => { const r = await dialog.showOpenDialog(win, { title: "اختار فولدر", properties: ["openDirectory", "createDirectory"] }); if (r.canceled) return null; picked.add(r.filePaths[0]); return r.filePaths[0]; });
  handle("open", (k) => { const d = read()[k === "mirrorDir" ? "mirrorDir" : "backupDir"]; if (d) { fs.mkdirSync(d, { recursive: true }); void shell.openPath(d); } });
  handle("set", async (p) => {
    const c = read(), next = { ...c };
    for (const k of ["backupDir", "mirrorDir"]) if (typeof p?.[k] === "string") { if (p[k] === "" && k === "mirrorDir") next[k] = ""; else if (picked.has(p[k])) next[k] = p[k]; }
    if (next.mirrorDir && path.resolve(next.mirrorDir) === path.resolve(next.backupDir)) next.mirrorDir = "";
    if ([15, 60, 240, 1440].includes(p?.backupEvery)) next.backupEvery = p.backupEvery;
    if (typeof p?.lan === "boolean") next.lan = p.lan;
    write(next);
    if (next.lan !== c.lan) setTimeout(async () => { restarting = true; await win.loadFile(path.join(__dirname, "splash.html")).catch(() => {}); await stopServer(false); restarting = false; await boot(); }, 300);
  });

  app.whenReady().then(async () => {
    // الكاميرا لمسح الباركود بس
    session.defaultSession.setPermissionRequestHandler((wc, perm, cb) => cb((perm === "media" || perm === "clipboard-sanitized-write") && wc.getURL().startsWith(origin() + "/")));
    Menu.setApplicationMenu(Menu.buildFromTemplate([{ label: "عرض", submenu: [{ label: "تحديث", role: "reload", accelerator: "F5" }, { label: "ملء الشاشة", role: "togglefullscreen" }, { label: "تكبير", role: "zoomIn", accelerator: "CmdOrCtrl+=" }, { label: "تصغير", role: "zoomOut" }, { label: "الحجم الطبيعي", role: "resetZoom" }] }, { label: "مساعدة", submenu: [{ label: `إصدار ${app.getVersion()}`, enabled: false }, { label: "ملف التفاصيل الفنية", click: () => shell.showItemInFolder(logFile) }] }]));
    createWindow();
    await boot();
  });
}
