import { contextBridge, ipcRenderer } from 'electron'
import { IPC, type SmmApi } from '../shared/api'

const invoke =
  (channel: string) =>
  (...args: unknown[]) =>
    ipcRenderer.invoke(channel, ...args)

const api: SmmApi = {
  getEnvironment: invoke(IPC.getEnvironment) as SmmApi['getEnvironment'],
  loadState: invoke(IPC.loadState) as SmmApi['loadState'],
  saveState: invoke(IPC.saveState) as SmmApi['saveState'],
  scanMods: invoke(IPC.scanMods) as SmmApi['scanMods'],
  applyPlayset: invoke(IPC.applyPlayset) as SmmApi['applyPlayset'],
  launchGame: invoke(IPC.launchGame) as SmmApi['launchGame'],
  readCurrentGameMods: invoke(IPC.readCurrentGameMods) as SmmApi['readCurrentGameMods'],
  listLauncherPlaysets: invoke(IPC.listLauncherPlaysets) as SmmApi['listLauncherPlaysets'],
  readLauncherPlaysets: invoke(IPC.readLauncherPlaysets) as SmmApi['readLauncherPlaysets'],
  exportToLauncher: invoke(IPC.exportToLauncher) as SmmApi['exportToLauncher'],
  deleteLauncherPlaysets: invoke(IPC.deleteLauncherPlaysets) as SmmApi['deleteLauncherPlaysets'],
  getWorkshopCache: invoke(IPC.getWorkshopCache) as SmmApi['getWorkshopCache'],
  refreshWorkshop: invoke(IPC.refreshWorkshop) as SmmApi['refreshWorkshop'],
  getDlcStoreInfo: invoke(IPC.getDlcStoreInfo) as SmmApi['getDlcStoreInfo'],
  analyzeConflicts: invoke(IPC.analyzeConflicts) as SmmApi['analyzeConflicts'],
  exportPlaysetFile: invoke(IPC.exportPlaysetFile) as SmmApi['exportPlaysetFile'],
  importPlaysetFile: invoke(IPC.importPlaysetFile) as SmmApi['importPlaysetFile'],
  createLocalMod: invoke(IPC.createLocalMod) as SmmApi['createLocalMod'],
  pickFolder: invoke(IPC.pickFolder) as SmmApi['pickFolder'],
  openPath: invoke(IPC.openPath) as SmmApi['openPath'],
  openExternal: invoke(IPC.openExternal) as SmmApi['openExternal'],
  imageUrl: (p: string) => `smm-img://img/${encodeURIComponent(p)}`
}

contextBridge.exposeInMainWorld('api', api)
