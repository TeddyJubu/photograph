import type * as THREE from 'three'
import { lampLayout, lampPose } from '../workshop'
import { buildLamp } from './operator'
import {
  clamp01,
  easeInOutCubic,
  easeOutCubic,
  type DirectorSnapshot,
  type SelectionRingState,
  type StageBackend,
  type StageRect,
  type ThemePalette,
} from './backend'

const WORLD_H = 6
const Z_RING = 0.02
const Z_LAMP = 1.5

export type StageRendererOptions = {
  palette: ThemePalette
  onContextLost?: () => void
  onContextRestored?: () => void
}

type ThreeModule = typeof import('three')

let threeModulePromise: Promise<ThreeModule> | null = null

export function loadThreeModule(): Promise<ThreeModule> {
  if (!threeModulePromise) {
    threeModulePromise = import('three').catch(err => {
      threeModulePromise = null
      throw err
    })
  }
  return threeModulePromise
}

function clamp(value: number, lo: number, hi: number): number {
  if (lo > hi) return (lo + hi) * 0.5
  return value < lo ? lo : value > hi ? hi : value
}

function safeDpr(dpr: number): number {
  return Number.isFinite(dpr) && dpr > 0 ? Math.min(2, dpr) : 1
}

type SelectionRingRig = {
  group: THREE.Group
  ringMat: THREE.MeshBasicMaterial
  backingMat: THREE.MeshBasicMaterial
  geometries: THREE.BufferGeometry[]
}

export function createStageRendererWithThree(
  THREE: ThreeModule,
  options: StageRendererOptions,
): StageBackend {
  let currentPalette = options.palette
  let currentRect: StageRect = {
    width: 1,
    height: 1,
    photo: { left: 0, top: 0, width: 1, height: 1 },
  }
  let worldW = WORLD_H
  let worldH = WORLD_H
  let ready = true
  let disposed = false
  let contextLostOnce = false

  const renderer = new THREE.WebGLRenderer({
    alpha: true,
    antialias: true,
    depth: true,
    powerPreference: 'default',
  })
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.toneMapping = THREE.NoToneMapping
  renderer.setClearColor(0x000000, 0)
  renderer.shadowMap.enabled = false

  const initialDpr = typeof window !== 'undefined' ? safeDpr(window.devicePixelRatio) : 1
  renderer.setPixelRatio(initialDpr)

  const scene = new THREE.Scene()
  const camera = new THREE.OrthographicCamera(-3, 3, 3, -3, 0.1, 100)
  camera.position.z = 12

  // Neutral studio: bright even hemisphere, upper-left key, soft opposite rim.
  const hemiLight = new THREE.HemisphereLight('#ffffff', '#9a9a9a', 1.5)
  const keyLight = new THREE.DirectionalLight('#ffffff', 2.0)
  keyLight.position.set(-4.5, 6.0, 5.5)
  const rimLight = new THREE.DirectionalLight('#ffffff', 1.0)
  rimLight.position.set(5.0, 1.5, 4.0)
  scene.add(hemiLight, keyLight, rimLight)

  const lamp = buildLamp(THREE)
  lamp.root.visible = false
  scene.add(lamp.root)
  lamp.setDark(currentPalette.name !== 'light')

  const updateCamera = (rect: StageRect) => {
    const safeW = Math.max(1, rect.width)
    const safeH = Math.max(1, rect.height)
    const aspect = safeW / safeH
    worldH = WORLD_H
    worldW = worldH * aspect
    camera.left = -worldW / 2
    camera.right = worldW / 2
    camera.updateProjectionMatrix()
  }

  const stagePixelToWorld = (px: number, py: number): { x: number; y: number } => {
    const safeW = Math.max(1, currentRect.width)
    const safeH = Math.max(1, currentRect.height)
    return {
      x: (px / safeW - 0.5) * worldW,
      y: (0.5 - py / safeH) * worldH,
    }
  }

  const photoToWorld = (u: number, v: number): { x: number; y: number } => {
    const safeW = Math.max(1, currentRect.width)
    const safeH = Math.max(1, currentRect.height)
    const photo = currentRect.photo.width > 1 && currentRect.photo.height > 1
      ? currentRect.photo
      : { left: 0, top: 0, width: safeW, height: safeH }
    return stagePixelToWorld(photo.left + u * photo.width, photo.top + v * photo.height)
  }

  const createSelectionRing = (): SelectionRingRig => {
    const group = new THREE.Group()
    group.visible = false
    group.position.z = Z_RING

    const ringGeo = new THREE.RingGeometry(0.315, 0.345, 64)
    const backingGeo = new THREE.RingGeometry(0.30, 0.36, 64)

    const ringMat = new THREE.MeshBasicMaterial({
      color: '#ffffff', transparent: true, opacity: 0,
      depthWrite: false, side: THREE.DoubleSide,
    })
    const backingMat = new THREE.MeshBasicMaterial({
      color: '#16181a', transparent: true, opacity: 0,
      depthWrite: false, side: THREE.DoubleSide,
    })

    const backing = new THREE.Mesh(backingGeo, backingMat)
    backing.position.z = -0.002
    const ring = new THREE.Mesh(ringGeo, ringMat)
    group.add(backing, ring)
    scene.add(group)

    return { group, ringMat, backingMat, geometries: [ringGeo, backingGeo] }
  }

  const ringRig = createSelectionRing()

  const updateSelectionRing = (ring: SelectionRingState | null) => {
    if (!ring) {
      ringRig.group.visible = false
      return
    }
    const p = clamp01(ring.elapsed / ring.duration)
    if (p >= 1) {
      ringRig.group.visible = false
      return
    }
    const pos = photoToWorld(ring.u, ring.v)
    const ringScale = clamp(Math.min(worldW, worldH) / WORLD_H, 0.72, 1.05)
    ringRig.group.position.set(pos.x, pos.y, Z_RING)
    ringRig.group.scale.setScalar(ringScale * (0.55 + easeOutCubic(p) * 0.55))
    ringRig.group.visible = true
    const fade = p < 0.15 ? p / 0.15 : 1 - easeInOutCubic((p - 0.15) / 0.85)
    ringRig.ringMat.opacity = 0.9 * fade
    ringRig.backingMat.opacity = 0.42 * fade
  }

  const updateRect = (rect: StageRect) => {
    currentRect = rect
    updateCamera(rect)
  }

  const applyResize = (rect: StageRect, dpr: number) => {
    const safeW = Math.max(1, Math.round(rect.width))
    const safeH = Math.max(1, Math.round(rect.height))
    if (renderer.getPixelRatio() !== safeDpr(dpr)) renderer.setPixelRatio(safeDpr(dpr))
    if (canvas.width !== Math.floor(safeW * renderer.getPixelRatio()) ||
        canvas.height !== Math.floor(safeH * renderer.getPixelRatio())) renderer.setSize(safeW, safeH, false)
    updateRect(rect)
  }

  const canvas = renderer.domElement

  const handleContextLost = (event: Event) => {
    event.preventDefault()
    ready = false
    contextLostOnce = true
    options.onContextLost?.()
  }

  const handleContextRestored = () => {
    if (disposed) return
    ready = true
    options.onContextRestored?.()
  }

  canvas.addEventListener('webglcontextlost', handleContextLost)
  canvas.addEventListener('webglcontextrestored', handleContextRestored)

  updateCamera(currentRect)

  return {
    get canvas() {
      return canvas
    },
    get ready() {
      return ready
    },
    resize(rect, dpr) {
      if (disposed || !ready) return
      applyResize(rect, dpr)
    },
    setPalette(palette) {
      currentPalette = palette
      if (disposed) return
      lamp.setDark(palette.name !== 'light')
    },
    render(snapshot: DirectorSnapshot, rect: StageRect) {
      if (disposed || !ready) return

      const widthChanged = Math.abs(rect.width - currentRect.width) > 0.5
      const heightChanged = Math.abs(rect.height - currentRect.height) > 0.5
      if (widthChanged || heightChanged) {
        applyResize(rect, renderer.getPixelRatio())
      } else {
        updateRect(rect)
      }

      const showLamp = snapshot.active && !!(snapshot.lead || snapshot.cueLead || snapshot.run)
      const pose = lampPose(snapshot)

      if (showLamp) {
        const layout = lampLayout(rect)
        const pos = stagePixelToWorld(layout.x, layout.y)
        lamp.root.position.set(pos.x, pos.y, Z_LAMP)
        lamp.root.scale.setScalar(Math.max(0.001, layout.unit * WORLD_H / rect.height))
        lamp.setDark(currentPalette.name !== 'light' || layout.compact)
        lamp.pose(pose)
        lamp.root.visible = pose.opacity > 0.01
      } else {
        lamp.root.visible = false
      }

      updateSelectionRing(snapshot.active ? snapshot.selectionRing : null)

      if (!showLamp && !ringRig.group.visible) {
        renderer.clear()
        return
      }
      renderer.render(scene, camera)
    },
    dispose(forceLoss = false) {
      if (disposed) return
      disposed = true
      ready = false

      canvas.removeEventListener('webglcontextlost', handleContextLost)
      canvas.removeEventListener('webglcontextrestored', handleContextRestored)

      // Never call gl.delete* on handles from a lost (or post-restore) context generation in WebKit.
      if (!contextLostOnce && !renderer.getContext().isContextLost()) {
        scene.remove(lamp.root)
        lamp.dispose()
        scene.remove(ringRig.group)
        for (const geo of ringRig.geometries) geo.dispose()
        ringRig.ringMat.dispose()
        ringRig.backingMat.dispose()
      }
      renderer.dispose()

      if (forceLoss) {
        try {
          renderer.forceContextLoss()
        } catch {
          /* Context may already be lost in WebKit. */
        }
      }
    },
  }
}

export async function createStageRenderer(options: StageRendererOptions): Promise<StageBackend> {
  const THREE = await loadThreeModule()
  return createStageRendererWithThree(THREE, options)
}
