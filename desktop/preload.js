const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("asala", { get: () => ipcRenderer.invoke("get"), set: (p) => ipcRenderer.invoke("set", p), pick: () => ipcRenderer.invoke("pick"), open: (k) => ipcRenderer.invoke("open", k) });
