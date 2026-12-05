import { contextBridge, ipcRenderer } from 'electron'
import { IPC, type NoteSummary, type Settings, type UiLanguage } from '@shared/types'

/** Preload for the workspace window only: notes and the look, nothing of the browser. */
const api = {
  i18n: ipcRenderer.sendSync(IPC.i18nGet) as UiLanguage,
  settings: {
    get: (): Promise<Settings> => ipcRenderer.invoke(IPC.settingsGet),
    onChange: (fn: (s: Settings) => void): void => {
      ipcRenderer.on(IPC.settingsChanged, (_e, s: Settings) => fn(s))
    }
  },
  notes: {
    list: (query: string): Promise<NoteSummary[]> => ipcRenderer.invoke(IPC.notesList, query),
    read: (name: string): Promise<{ text: string; modified: number }> => ipcRenderer.invoke(IPC.notesRead, name),
    write: (name: string, text: string, since: number): Promise<number | null> => ipcRenderer.invoke(IPC.notesWrite, name, text, since),
    rename: (from: string, to: string): Promise<boolean> => ipcRenderer.invoke(IPC.notesRename, from, to),
    remove: (name: string): Promise<void> => ipcRenderer.invoke(IPC.notesDelete, name),
    folder: (): Promise<string> => ipcRenderer.invoke(IPC.notesFolder),
    chooseFolder: (): Promise<string> => ipcRenderer.invoke(IPC.notesChooseFolder)
  }
}

export type WorkspaceApi = typeof api

contextBridge.exposeInMainWorld('raven', api)
