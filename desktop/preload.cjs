'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('moonFetch', (url, options) =>
  ipcRenderer.invoke('odds:get', url, options?.headers?.['x-api-key']));
contextBridge.exposeInMainWorld('moonScores', (sportKey, date) =>
  ipcRenderer.invoke('scores:get', sportKey, date));
contextBridge.exposeInMainWorld('moonLogos', urls =>
  ipcRenderer.invoke('logos:get', urls));
contextBridge.exposeInMainWorld('moonRoom', payload =>
  ipcRenderer.invoke('room:request', payload));
contextBridge.exposeInMainWorld('moonArchiveComparison', text =>
  ipcRenderer.invoke('archive:comparison', text));
contextBridge.exposeInMainWorld('moonPaperBrief', summary =>
  ipcRenderer.invoke('paper:brief', summary));

async function savedKey(action, value) {
  try {
    const result = await ipcRenderer.invoke('provider-key:' + action, value);
    if (result?.ok) return result.value;
  } catch {}
  throw new Error('Secure key storage unavailable.');
}
contextBridge.exposeInMainWorld('moonKey', {
  load: () => savedKey('load'),
  save: key => savedKey('save', key),
  clear: () => savedKey('clear')
});
