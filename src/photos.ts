export type Photo = { name: string; id?: string } & ({ file: File } | { path: string } | { url: string })

export const rawExtensions = [
  'cr2', 'cr3', 'crw', 'nef', 'nrw', 'arw', 'srf', 'sr2', 'arq', 'dng', 'raf', 'orf',
  'ori', 'rw2', 'rwl', 'pef', 'srw', 'x3f', '3fr', 'fff', 'iiq', 'mos', 'erf', 'kdc',
  'dcr', 'dcs', 'mrw', 'mef', 'gpr', 'raw',
]
export const extensions = [...rawExtensions, 'jpg', 'jpeg', 'png', 'webp', 'gif', 'avif', 'bmp', 'heic', 'heif']
