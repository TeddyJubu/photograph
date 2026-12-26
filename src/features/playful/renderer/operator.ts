import type { Material, Texture } from 'three'
import { lampPose } from '../workshop'

type LampPose = ReturnType<typeof lampPose>

// One sculptural gooseneck reading light: a slim graphite tube arched over a
// porcelain pebble foot, ending in a flattened ceramic shade with a warm
// diffuser on its underside. Personality comes only from the pose.
export function buildLamp(THREE: typeof import('three')) {
  const root = new THREE.Group()
  const neck = new THREE.Group()
  const head = new THREE.Group()
  root.add(neck)
  neck.add(head)
  neck.position.y = 0.06

  const geometries: import('three').BufferGeometry[] = []
  const materials: Material[] = []
  const textures: Texture[] = []

  const graphite = new THREE.MeshStandardMaterial({ color: '#34383b', roughness: 0.52, metalness: 0.18 })
  const porcelain = new THREE.MeshStandardMaterial({ color: '#ebece9', roughness: 0.47, metalness: 0.02 })
  const diffuserMat = new THREE.MeshBasicMaterial({ color: '#fffbed' })
  materials.push(graphite, porcelain, diffuserMat)

  // Bodies of revolution around Y; profiles are continuous and never overlap.
  const lathe = (profile: [number, number][], mat: Material) => {
    const geo = new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), 64)
    geometries.push(geo)
    return new THREE.Mesh(geo, mat)
  }

  // Pebble foot with a thin graphite sole, gently pitched toward the photo.
  const base = new THREE.Group()
  base.rotation.x = 0.19
  const foot = lathe([[0, 0], [.33, 0], [.343, .006], [.35, .018], [.349, .038], [.341, .057], [.324, .075], [.29, .096], [.24, .111], [.16, .123], [.08, .129], [0, .13]], porcelain)
  const sole = lathe([[0, -.031], [.293, -.031], [.315, -.026], [.322, -.015], [.322, .002], [0, .002]], graphite)
  base.add(foot, sole)
  root.add(base)

  // Slim curved stem, base at the foot, tip tucked inside the head.
  const curve = new THREE.CubicBezierCurve3(
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0.24, 0.83, 0),
    new THREE.Vector3(0.09, 1.24, 0),
    new THREE.Vector3(-0.39, 1.03, 0),
  )
  const stemGeo = new THREE.TubeGeometry(curve, 40, 0.029, 12, false)
  geometries.push(stemGeo)
  const stem = new THREE.Mesh(stemGeo, graphite)
  neck.add(stem)

  head.position.copy(curve.v3)

  const shade = lathe([[0, -.05], [.315, -.05], [.328, -.046], [.335, -.035], [.335, -.019], [.328, .008], [.312, .038], [.282, .072], [.238, .102], [.18, .126], [.11, .141], [.05, .147], [0, .148]], porcelain)
  const rim = lathe([[0, -.079], [.299, -.079], [.317, -.071], [.32, -.052], [.315, -.049], [0, -.049]], graphite)
  const diffuser = lathe([[0, -.102], [.17, -.1], [.253, -.095], [.283, -.088], [.293, -.078], [0, -.077]], diffuserMat)
  head.add(shade, rim, diffuser)

  // Soft radial glow texture shared by the halo and the contact shadow.
  const glowCanvas = document.createElement('canvas')
  glowCanvas.width = glowCanvas.height = 128
  const g = glowCanvas.getContext('2d')!
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64)
  grad.addColorStop(0, 'rgba(255,255,255,1)')
  grad.addColorStop(0.55, 'rgba(255,255,255,0.32)')
  grad.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = grad
  g.fillRect(0, 0, 128, 128)
  const glowTex = new THREE.CanvasTexture(glowCanvas)
  textures.push(glowTex)

  const haloMat = new THREE.MeshBasicMaterial({
    map: glowTex, color: '#fff3d6', transparent: true, opacity: 0.5,
    depthWrite: false, side: THREE.DoubleSide,
  })
  const haloGeo = new THREE.PlaneGeometry(1.04, 1.04)
  geometries.push(haloGeo)
  const halo = new THREE.Mesh(haloGeo, haloMat)
  halo.position.y = -0.14
  halo.rotation.x = -Math.PI / 2
  head.add(halo)
  materials.push(haloMat)

  const shadowMat = new THREE.MeshBasicMaterial({
    map: glowTex, color: '#14100c', transparent: true, opacity: 0.3,
    depthWrite: false, side: THREE.DoubleSide,
  })
  const shadowGeo = new THREE.PlaneGeometry(1.16, 0.21)
  geometries.push(shadowGeo)
  const shadow = new THREE.Mesh(shadowGeo, shadowMat)
  shadow.position.set(0.03, -0.083, -0.38)
  root.add(shadow)
  materials.push(shadowMat)
  let shadowStrength = 0.3

  return {
    root,
    pose(p: LampPose) {
      neck.rotation.z = p.lean - (1 - p.rise) * 0.18
      neck.scale.y = 0.62 + 0.38 * p.rise - p.lean * 0.44
      head.rotation.set(-0.43, 0, p.tilt - neck.rotation.z, 'ZXY')
      diffuserMat.color.set('#fffbed').multiplyScalar(0.68 + 0.42 * p.light)
      haloMat.opacity = 0.5 * Math.max(0, Math.min(1, p.light))
      shadowMat.opacity = shadowStrength * Math.min(1, p.rise)
    },
    // Lighten the graphite so the silhouette still reads on dark mats.
    setDark(dark: boolean) {
      graphite.color.set(dark ? '#96999b' : '#34383b')
      shadowStrength = dark ? 0.4 : 0.3
    },
    dispose() {
      for (const geo of geometries) geo.dispose()
      for (const mat of materials) mat.dispose()
      for (const tex of textures) tex.dispose()
    },
  }
}
