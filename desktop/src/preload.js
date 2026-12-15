const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("shield", {
  platform: process.platform,
  act: (name, arg) => ipcRenderer.send("action", name, arg),
  checkAddress: (text) => ipcRenderer.invoke("check-address", text),
  onState: (fn) => ipcRenderer.on("state", (_e, s) => fn(s)),
  onToast: (fn) => ipcRenderer.on("toast", (_e, t) => fn(t)),
  onFocusAddress: (fn) => ipcRenderer.on("focus-address", () => fn()),
});
