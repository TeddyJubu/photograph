import { isTauri } from '@tauri-apps/api/core'
import { useShortcutHint } from '@ui-sdk/react/shortcuts'
import {
  ArrowLeft, ArrowRight, ChevronLeft, ChevronRight, Flag, Folder, FolderOpen, FolderPlus, Image as ImageIcon,
  LockKeyhole, RefreshCw, Star,
} from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { parseLayerGroups } from '../../engine/model/layers'
import { extensions, type Photo } from '../../photos'
import { reopen } from '../../storage/edits'
import { listEntries, type Entry } from '../../storage/library'
import { pickFolder } from '../../storage/native'
import { Button, IconButton, StudioBrand } from '../../ui'
import { Appearance } from '../../ui/Appearance'
import './home.css'

const samples = [
  { id: 'camera', name: 'Camera', credit: 'Natalia Blauth' },
  { id: 'portrait', name: 'Portrait' },
  { id: 'skyline', name: 'Manhattan', credit: 'Getty Images' },
  { id: 'beach', name: 'Beach', credit: 'Luigi Comba' },
  { id: 'waterfall', name: 'Waterfall' },
]

const FOLDERS_KEY = 'photograph.linkedFolders'
const MAX_FOLDERS = 6
const RECENT_LIMIT = 10

// Native fs scope lasts for the page session, so a folder linked before
// visiting the editor can reopen without asking for permission again.
const authorizedFolders = new Set<string>()

interface WelcomeProps {
  open: () => Promise<void>
  openSample: (name: string, url: string) => void
  show: (photos: Photo[]) => void
}

type Notice = { tone: 'status' | 'error'; text: string }

type StoredFolder = {
  id: string
  name: string
  count: number
  paths?: string[]
}

type LinkedFolder = StoredFolder & {
  photos?: Photo[]
  authorized: boolean
}

// File grants live for this page only. Keep the same Photo identities when
// returning from the editor so folder navigation also restores saved edits.
let browserFolders: LinkedFolder[] | undefined

function baseName(path: string) {
  return path.split(/[\\/]/).filter(Boolean).pop() || 'Photo'
}

function dirOf(path: string) {
  const cut = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'))
  return cut > 0 ? path.slice(0, cut) : path
}

function toPathPhoto(path: string): Photo {
  return { name: baseName(path), path }
}

function toFilePhoto(file: File): Photo {
  return { name: file.name, file }
}

function isSupportedPhoto(file: File) {
  if (file.name.startsWith('._')) return false
  const ext = file.name.includes('.') ? file.name.split('.').pop()!.toLowerCase() : ''
  return extensions.includes(ext)
}

function safePreviewUrl(url?: string) {
  if (!url) return undefined
  return url.startsWith('/') || url.startsWith('blob:') || url.startsWith('data:image/') ? url : undefined
}

function readStoredFolders(desktop: boolean): LinkedFolder[] {
  try {
    const raw = localStorage.getItem(FOLDERS_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    const folders: LinkedFolder[] = []
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue
      const record = item as Record<string, unknown>
      const id = typeof record.id === 'string' ? record.id.trim() : ''
      const name = typeof record.name === 'string' ? record.name.trim() : ''
      if (!id || !name || folders.some(folder => folder.id === id)) continue
      const paths = Array.isArray(record.paths) && record.paths.every(path => typeof path === 'string')
        ? record.paths as string[]
        : undefined
      const count = Number.isFinite(Number(record.count))
        ? Math.max(0, Math.trunc(Number(record.count)))
        : paths?.length ?? 0
      folders.push({
        id,
        name: name.slice(0, 120),
        count,
        ...(paths?.length ? { paths } : {}),
        authorized: desktop && authorizedFolders.has(id),
      })
      if (folders.length >= MAX_FOLDERS) break
    }
    return folders
  } catch {
    return []
  }
}

function writeStoredFolders(folders: LinkedFolder[]) {
  try {
    const payload: StoredFolder[] = folders.slice(0, MAX_FOLDERS).map(({ id, name, count, paths }) => ({
      id,
      name,
      count,
      ...(paths?.length ? { paths } : {}),
    }))
    localStorage.setItem(FOLDERS_KEY, JSON.stringify(payload))
  } catch {
    /* Storage unavailable or full: linked folders still work for this session. */
  }
}

function Stars({ rating }: { rating: number }) {
  const safe = Math.min(5, Math.max(0, Math.round(rating)))
  return (
    <span className="stars" role="img" aria-label={safe ? `Rated ${safe} out of 5` : 'Unrated'}
      title={safe ? `${safe} of 5 stars` : 'Unrated'}>
      {[1, 2, 3, 4, 5].map(star => (
        <Star key={star} className={star <= safe ? 'star-on' : 'star-off'} aria-hidden="true" />
      ))}
    </span>
  )
}

export function Welcome({ open, openSample, show }: WelcomeProps) {
  const desktop = isTauri()
  const [index, setIndex] = useState(0)
  const [entries, setEntries] = useState<Entry[]>([])
  // Recent-edits rail: previous/next controls, enabled only when there is
  // more to scroll in that direction.
  const rail = useRef<HTMLUListElement>(null)
  const [railEdge, setRailEdge] = useState({ start: true, end: true })
  const measureRail = useCallback(() => {
    const el = rail.current
    if (!el) return
    setRailEdge({ start: el.scrollLeft <= 2, end: el.scrollLeft + el.clientWidth >= el.scrollWidth - 2 })
  }, [])
  const scrollRail = (dir: -1 | 1) => {
    const el = rail.current
    if (!el) return
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    el.scrollBy({ left: dir * Math.max(120, el.clientWidth * 0.8), behavior: reduce ? 'auto' : 'smooth' })
  }
  const [thumbs, setThumbs] = useState<Record<string, string>>({})
  const [recentLoading, setRecentLoading] = useState(true)
  const [recentNotice, setRecentNotice] = useState<Notice | null>(null)
  const [folders, setFolders] = useState<LinkedFolder[]>(() =>
    !desktop && browserFolders ? browserFolders : readStoredFolders(desktop))
  const [folderNotice, setFolderNotice] = useState<Notice | null>(null)
  const current = samples[index]
  const hint = useShortcutHint('mod+o')
  const step = (delta: number) => setIndex(i => (i + delta + samples.length) % samples.length)

  useEffect(() => {
    let cancelled = false
    let urls: string[] = []
    const refresh = async () => {
      try {
        const list = await listEntries()
        if (cancelled) return
        const nextThumbs: Record<string, string> = {}
        const nextUrls: string[] = []
        for (const entry of list.slice(0, RECENT_LIMIT)) {
          if (!entry.thumb) continue
          const url = URL.createObjectURL(entry.thumb)
          nextThumbs[entry.id] = url
          nextUrls.push(url)
        }
        urls.forEach(url => URL.revokeObjectURL(url))
        urls = nextUrls
        setEntries(list.slice(0, RECENT_LIMIT))
        setThumbs(nextThumbs)
        setRecentLoading(false)
        setRecentNotice(null)
      } catch {
        if (cancelled) return
        setRecentLoading(false)
        setRecentNotice({ tone: 'error', text: 'Recent edits could not be loaded.' })
      }
    }
    void refresh()
    const onFocus = () => { void refresh() }
    window.addEventListener('focus', onFocus)
    window.addEventListener('photograph:stored', onFocus)
    return () => {
      cancelled = true
      window.removeEventListener('focus', onFocus)
      window.removeEventListener('photograph:stored', onFocus)
      urls.forEach(url => URL.revokeObjectURL(url))
    }
  }, [])

  function storeFolders(next: LinkedFolder[]) {
    if (!desktop) browserFolders = next
    setFolders(next)
    writeStoredFolders(next)
  }

  function upsertFolder(folder: LinkedFolder) {
    const next = [folder, ...folders.filter(item => item.id !== folder.id && item.name !== folder.name)]
      .slice(0, MAX_FOLDERS)
    storeFolders(next)
  }

  function pickBrowserFolder(target?: LinkedFolder) {
    const input = document.createElement('input')
    input.type = 'file'
    input.multiple = true
    input.setAttribute('webkitdirectory', '')
    input.setAttribute('directory', '')
    input.setAttribute('aria-hidden', 'true')
    input.tabIndex = -1
    input.style.position = 'fixed'
    input.style.left = '-9999px'
    input.style.opacity = '0'
    let settled = false
    const cleanup = () => {
      if (settled) return false
      settled = true
      input.remove()
      return true
    }
    input.addEventListener('change', () => {
      const picked = input.files ? Array.from(input.files).filter(isSupportedPhoto) : []
      if (!cleanup()) return
      if (!picked.length) {
        setFolderNotice({ tone: 'status', text: 'No supported photos found in that folder.' })
        return
      }
      const relative = (picked[0] as File & { webkitRelativePath?: string }).webkitRelativePath
      const name = (relative?.split('/').filter(Boolean)[0] || target?.name || 'Folder').slice(0, 120)
      const photos = picked.map(toFilePhoto)
      const folder: LinkedFolder = {
        id: target?.id ?? `folder:${name.toLowerCase()}`,
        name,
        count: picked.length,
        photos,
        authorized: true,
      }
      upsertFolder(folder)
      setFolderNotice(null)
      show(photos)
    })
    input.addEventListener('cancel', () => {
      if (!cleanup()) return
      if (target) {
        setFolderNotice({
          tone: 'status',
          text: `Access to ${target.name} was not renewed. Choose the folder again to reopen it.`,
        })
      }
    })
    document.body.append(input)
    input.click()
  }

  async function linkFolder() {
    setFolderNotice(null)
    if (desktop) {
      try {
        const paths = await pickFolder()
        if (!paths.length) return
        const dir = dirOf(paths[0])
        const id = `folder:${dir}`
        authorizedFolders.add(id)
        upsertFolder({
          id,
          name: baseName(dir) || 'Folder',
          count: paths.length,
          paths,
          authorized: true,
        })
        show(paths.map(toPathPhoto))
      } catch {
        setFolderNotice({ tone: 'error', text: 'Could not link that folder. Try choosing it again.' })
      }
      return
    }
    pickBrowserFolder()
  }

  async function revisitFolder(folder: LinkedFolder) {
    setFolderNotice(null)
    if (desktop) {
      if (folder.authorized && folder.paths?.length) {
        show(folder.paths.map(toPathPhoto))
        return
      }
      try {
        const paths = await pickFolder()
        if (!paths.length) {
          setFolderNotice({
            tone: 'status',
            text: `Access to ${folder.name} was not renewed. Choose the folder again to reopen it.`,
          })
          return
        }
        const dir = dirOf(paths[0])
        authorizedFolders.add(folder.id)
        upsertFolder({
          ...folder,
          name: baseName(dir) || folder.name,
          count: paths.length,
          paths,
          authorized: true,
        })
        show(paths.map(toPathPhoto))
      } catch {
        setFolderNotice({
          tone: 'error',
          text: `Could not reauthorize ${folder.name}. Try linking the folder again.`,
        })
      }
      return
    }
    if (folder.authorized && folder.photos?.length) {
      show(folder.photos)
      return
    }
    pickBrowserFolder(folder)
  }

  async function openEntry(entry: Entry) {
    setRecentNotice(null)
    try {
      show([await reopen(entry)])
    } catch (error) {
      setRecentNotice({
        tone: 'error',
        text: error instanceof Error && error.message
          ? error.message
          : 'Open the original photo to reconnect these edits.',
      })
    }
  }

  useEffect(() => {
    const el = rail.current
    if (!el) return
    measureRail()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measureRail)
    observer.observe(el)
    return () => observer.disconnect()
  }, [measureRail, entries.length, recentLoading])

  return (
    <main className="welcome home">
      <header className="studio-header" data-tauri-drag-region>
        <StudioBrand />
        <span className="studio-drag" data-tauri-drag-region />
        <Appearance />
      </header>
      <div className="home-body">
      <section className="invite">
        <h1>Open a photo</h1>
        <p>Drop files anywhere to start, or pick from your library.</p>
        <div className="invite-actions">
          <Button variant="primary" className="open" onClick={open} aria-keyshortcuts={hint.ariaKeyshortcuts}>
            <FolderOpen aria-hidden="true" /> Open photos <kbd aria-hidden="true">{hint.text}</kbd>
          </Button>
          <Button className="link-folder" onClick={linkFolder}>
            <FolderPlus aria-hidden="true" /> Link folder
          </Button>
        </div>
        {folderNotice && (
          <p className="folder-status" role={folderNotice.tone === 'error' ? 'alert' : 'status'}>
            {folderNotice.text}
          </p>
        )}
        {folders.length > 0 && (
          <section className="folders" aria-labelledby="folders-heading">
            <h2 id="folders-heading">Linked Folders</h2>
            <ul className="folder-list">
              {folders.map(folder => {
                const renew = !folder.authorized
                return (
                  <li key={folder.id}>
                    <button type="button" className="folder-item" onClick={() => void revisitFolder(folder)}
                      title={renew ? `Choose ${folder.name} again to reopen it` : `Open ${folder.name}`}>
                      <span className="sr-only">{renew ? 'Renew access to folder ' : 'Open linked folder '}</span>
                      {renew
                        ? <RefreshCw className="folder-icon" aria-hidden="true" />
                        : <Folder className="folder-icon" aria-hidden="true" />}
                      <span className="folder-copy">
                        <span className="folder-name">{folder.name}</span>
                        <span className="folder-meta">
                          {folder.count} {folder.count === 1 ? 'photo' : 'photos'}{renew && ' when last opened'}
                          {renew && <> · <span className="folder-reauth">Renew access</span></>}
                        </span>
                      </span>
                      <ArrowRight className="folder-go" aria-hidden="true" />
                    </button>
                  </li>
                )
              })}
            </ul>
            {folders.some(folder => !folder.authorized) && (
              <p className="folder-hint">
                Folder access resets each time Photograph restarts. Choose the folder again to reopen
                it; your photos and edits are untouched.
              </p>
            )}
          </section>
        )}
        <h2>Try a sample</h2>
        <div className="samples">
          {samples.map(({ id, name }, i) => (
            <button key={id} aria-label={`Open ${name} sample`} title={name}
              data-current={i === index} onFocus={() => setIndex(i)}
              onClick={() => openSample(name, `/samples/${id}.webp`)}>
              <img src={`/samples/${id}-thumb.webp`} alt="" width={160} height={200} />
            </button>
          ))}
        </div>
      </section>
      <div className="welcome-stage">
        <figure>
          <button className="hero" aria-label={`View ${current.name}`}
            onClick={() => openSample(current.name, `/samples/${current.id}.webp`)}>
            <img key={current.id} src={`/samples/${current.id}.webp`} alt={current.name} width={1200} height={840} />
          </button>
          <figcaption className="flex items-center gap-2">
            <span className="counter">0{index + 1} / 05</span>
            <span className="mr-auto truncate">{current.credit ? `${current.credit} / ` : ''}Unsplash</span>
            <IconButton aria-label="Previous sample" onClick={() => step(-1)}><ArrowLeft aria-hidden="true" /></IconButton>
            <IconButton aria-label="Next sample" onClick={() => step(1)}><ArrowRight aria-hidden="true" /></IconButton>
          </figcaption>
        </figure>

        <section className="recent" aria-labelledby="recent-heading">
          <div className="section-head">
            <h2 id="recent-heading">Recent Edits</h2>
            {entries.length > 0 && <span className="count-pill" aria-label={`${entries.length} recent edits`}>{entries.length}</span>}
            {entries.length > 0 && !(railEdge.start && railEdge.end) && (
              <span className="rail-nav">
                <IconButton aria-label="Scroll recent edits back" title="Previous" disabled={railEdge.start}
                  onClick={() => scrollRail(-1)}><ChevronLeft aria-hidden="true" /></IconButton>
                <IconButton aria-label="Scroll recent edits forward" title="Next" disabled={railEdge.end}
                  onClick={() => scrollRail(1)}><ChevronRight aria-hidden="true" /></IconButton>
              </span>
            )}
          </div>
          {recentLoading ? (
            <p className="recent-empty" role="status">Loading recent edits…</p>
          ) : entries.length === 0 ? (
            recentNotice ? (
              <p className="recent-notice" role={recentNotice.tone === 'error' ? 'alert' : 'status'}>
                {recentNotice.text}
              </p>
            ) : (
              <p className="recent-empty">Photos you edit will appear here for a quick return.</p>
            )
          ) : (
            <>
              <ul className="recent-list" aria-label="Recent edits" ref={rail} onScroll={measureRail}>
                {entries.map(entry => {
                  const preview = thumbs[entry.id] ?? safePreviewUrl(entry.url)
                  const layerCount = parseLayerGroups(entry.recipe.masks).length
                  return (
                    <li key={entry.id}>
                      <button type="button" className="recent-card" data-rating={entry.rating}
                        data-flag={entry.flag} title={`Reopen ${entry.name}`}
                        aria-label={`Reopen ${entry.name}, ${entry.rating ? `rated ${entry.rating} out of 5` : 'unrated'}${entry.flag === 1 ? ', picked' : entry.flag === -1 ? ', rejected' : ''}${entry.vcOf ? ', virtual copy' : ''}${layerCount ? `, ${layerCount} ${layerCount === 1 ? 'layer' : 'layers'}` : ''}`}
                        onClick={() => void openEntry(entry)}>
                        <span className="sr-only">Reopen </span>
                        <span className="recent-thumb">
                          {preview
                            ? <img src={preview} alt="" width={300} height={225} />
                            : <span className="thumb-fallback" aria-hidden="true"><ImageIcon aria-hidden="true" /></span>}
                          {entry.flag === 1 && (
                            <span className="flag-badge flag-pick" role="img" aria-label="Picked" title="Picked">
                              <Flag aria-hidden="true" /> Pick
                            </span>
                          )}
                          {entry.flag === -1 && (
                            <span className="flag-badge flag-reject" role="img" aria-label="Rejected" title="Rejected">
                              <Flag aria-hidden="true" /> Reject
                            </span>
                          )}
                          {entry.vcOf && (
                            <span className="copy-badge" role="img" aria-label="Virtual copy" title="Virtual copy">Copy</span>
                          )}
                        </span>
                        <span className="recent-meta">
                          <span className="recent-name">{entry.name}</span>
                          <span className="recent-badges">
                            <Stars rating={entry.rating} />
                            {layerCount > 0 && (
                              <span className="layer-badge" aria-hidden="true">
                                {layerCount} {layerCount === 1 ? 'layer' : 'layers'}
                              </span>
                            )}
                          </span>
                        </span>
                      </button>
                    </li>
                  )
                })}
              </ul>
              {recentNotice && (
                <p className="recent-notice" role={recentNotice.tone === 'error' ? 'alert' : 'status'}>
                  {recentNotice.text}
                </p>
              )}
            </>
          )}
        </section>
      </div>

      </div>
      <footer><LockKeyhole aria-hidden="true" /> Your originals stay unchanged on this device. The optional Assistant sends only a small preview and your edit settings, and only when you ask.</footer>
    </main>
  )
}
