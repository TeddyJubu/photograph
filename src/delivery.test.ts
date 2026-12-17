import { afterEach, describe, expect, it, vi } from 'vitest'

const { invokeMock, isTauriMock } = vi.hoisted(() => ({
  invokeMock: vi.fn(),
  isTauriMock: vi.fn(),
}))

vi.mock('@tauri-apps/api/core', () => ({
  invoke: invokeMock,
  isTauri: isTauriMock,
}))

import { saveCopy } from './delivery'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
  invokeMock.mockReset()
  isTauriMock.mockReset()
})

describe('saveCopy (native)', () => {
  it('sends raw bytes plus name and type headers to save_copy', async () => {
    isTauriMock.mockReturnValue(true)
    invokeMock.mockResolvedValue('/Users/tester/Desktop/Été 2026.jpg')
    const blob = new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], { type: 'image/jpeg' })

    await expect(saveCopy(blob, 'Été 2026.jpg')).resolves.toBe(true)

    expect(invokeMock).toHaveBeenCalledTimes(1)
    const [command, payload, options] = invokeMock.mock.calls[0]
    expect(command).toBe('save_copy')
    expect(payload).toBeInstanceOf(Uint8Array)
    expect(Array.from(payload as Uint8Array)).toEqual([0xff, 0xd8, 0xff, 0xd9])
    expect(options.headers['x-photograph-name']).toBe(encodeURIComponent('Été 2026.jpg'))
    expect(options.headers['x-photograph-type']).toBe('image/jpeg')
    expect(Object.keys(options.headers).sort()).toEqual([
      'x-photograph-name',
      'x-photograph-type',
    ])
  })

  it('returns false when the native save sheet is cancelled', async () => {
    isTauriMock.mockReturnValue(true)
    invokeMock.mockResolvedValue(null)
    const blob = new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' })

    await expect(saveCopy(blob, 'photo.png')).resolves.toBe(false)
  })

  it('propagates clear native errors', async () => {
    isTauriMock.mockReturnValue(true)
    invokeMock.mockRejectedValue(
      new Error('A file named "photo.jpg" already exists. Choose a different name; Photograph never replaces existing files.'),
    )
    const blob = new Blob([new Uint8Array([1])], { type: 'image/jpeg' })

    await expect(saveCopy(blob, 'photo.jpg')).rejects.toThrow(/already exists/)
  })

  it('infers a missing blob type from the suggested extension', async () => {
    isTauriMock.mockReturnValue(true)
    invokeMock.mockResolvedValue('/tmp/shot.png')
    const blob = new Blob([new Uint8Array([0x89, 0x50])])

    await expect(saveCopy(blob, 'shot.png')).resolves.toBe(true)
    expect(invokeMock.mock.calls[0][2].headers['x-photograph-type']).toBe('image/png')
  })
})

describe('saveCopy (browser)', () => {
  it('downloads through an object URL with a sanitized, type-matched name', async () => {
    isTauriMock.mockReturnValue(false)
    vi.useFakeTimers()
    const createObjectURL = vi.fn(() => 'blob:photo')
    const revokeObjectURL = vi.fn()
    vi.stubGlobal('URL', { createObjectURL, revokeObjectURL })

    const link = {
      href: '',
      download: '',
      rel: '',
      style: { display: '' },
      click: vi.fn(),
      remove: vi.fn(),
    }
    const appendChild = vi.fn()
    vi.stubGlobal('document', {
      createElement: vi.fn(() => link),
      body: { appendChild },
      documentElement: { appendChild },
    })

    const blob = new Blob([new Uint8Array([1, 2, 3])], { type: 'image/jpeg' })
    await expect(saveCopy(blob, '../../etc/Pass:word.png')).resolves.toBe(true)

    expect(createObjectURL).toHaveBeenCalledWith(blob)
    expect(link.href).toBe('blob:photo')
    expect(link.download).toBe('Pass_word.jpg')
    expect(appendChild).toHaveBeenCalledWith(link)
    expect(link.click).toHaveBeenCalledTimes(1)
    expect(link.remove).toHaveBeenCalledTimes(1)
    expect(revokeObjectURL).not.toHaveBeenCalled()
    vi.runAllTimers()
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:photo')
    expect(invokeMock).not.toHaveBeenCalled()
  })

  it('falls back to a safe default name and keeps browser downloads working', async () => {
    isTauriMock.mockReturnValue(false)
    vi.useFakeTimers()
    const createObjectURL = vi.fn(() => 'blob:photo')
    const revokeObjectURL = vi.fn()
    vi.stubGlobal('URL', { createObjectURL, revokeObjectURL })
    const link = {
      href: '',
      download: '',
      rel: '',
      style: { display: '' },
      click: vi.fn(),
      remove: vi.fn(),
    }
    vi.stubGlobal('document', {
      createElement: vi.fn(() => link),
      body: { appendChild: vi.fn() },
      documentElement: { appendChild: vi.fn() },
    })

    const blob = new Blob([new Uint8Array([1])], { type: 'image/webp' })
    await expect(saveCopy(blob, '...')).resolves.toBe(true)
    expect(link.download).toBe('photograph.webp')
    vi.runAllTimers()
  })

  it('rejects clearly when object URLs are unavailable', async () => {
    isTauriMock.mockReturnValue(false)
    const blob = new Blob([new Uint8Array([1])], { type: 'image/png' })

    await expect(saveCopy(blob, 'photo.png')).rejects.toThrow(/not available/)
  })
})
