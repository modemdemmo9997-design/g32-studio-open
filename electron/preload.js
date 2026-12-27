const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('g32native', {
  download: url => ipcRenderer.invoke('download', url),
  save: (name, data) => ipcRenderer.invoke('save', name, data),
  http: request => ipcRenderer.invoke('http', request),
  mcp: enabled => ipcRenderer.invoke('mcp', enabled),
  term: {
    status: () => ipcRenderer.invoke('term-status'),
    set: change => ipcRenderer.invoke('term-set', change),
    run: command => ipcRenderer.invoke('term-run', command),
    stop: () => ipcRenderer.invoke('term-stop'),
    onData: handler => ipcRenderer.on('term-data', (_e, text) => handler(text))
  },
  ready: () => ipcRenderer.send('ready'),
  onMcp: handler => ipcRenderer.on('mcp-request', async (_e, { id, method, params }) => {
    try { ipcRenderer.send('mcp-response', { id, result: await handler({ method, params }) }); }
    catch (e) { ipcRenderer.send('mcp-response', { id, error: e.message }); }
  })
});
