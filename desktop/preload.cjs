'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('moonFetch', (url, options) =>
  ipcRenderer.invoke('odds:get', url, options?.headers?.['x-api-key']));
