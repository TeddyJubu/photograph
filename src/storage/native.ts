import { invoke } from '@tauri-apps/api/core'

/** Reads the sidecar for a scoped original photo, or null when none exists. */
export async function readSidecar(path: string): Promise<string | null> {
  const text = await invoke<string | null>('read_sidecar', { path })
  return text ?? null
}

/** Saves validated sidecar JSON for a scoped original photo. */
export async function saveSidecar(path: string, text: string): Promise<void> {
  await invoke<void>('save_sidecar', { path, text })
}

/** Lets the user choose a folder and returns its supported direct photo paths. */
export async function pickFolder(): Promise<string[]> {
  const paths = await invoke<string[]>('pick_folder')
  return paths ?? []
}
