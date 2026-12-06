import { memo } from 'react'
import { AdditiveBlending, DoubleSide, Euler, InstancedMesh, Matrix4, PlaneGeometry, Quaternion, Vector3 } from 'three'
import { FPT_LED_HEIGHT, FPT_LEDS, FPT_SCALE, planToScene } from './fpt-plan'

/**
 * What ĐH FPT HCM tầng 1 shows around its GLB: a site ground under the building and an
 * open courtyard, and a horizontal LED bar across the corridor every 4 m along every
 * corridor (`fpt-corridors.json`), with the pool of light each throws on the floor.
 */
const LED_COLOR = '#f4fbff'
const instanceVertexShader = `varying vec2 glowUv; void main(){glowUv=uv;gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.0);}`

function compose(x: number, y: number, height: number, angle: number, scale: Vector3) {
  return new Matrix4().compose(new Vector3(...planToScene(x, y, height)), new Quaternion().setFromEuler(new Euler(0, angle, 0)), scale)
}

function fillInstances(mesh: InstancedMesh | null, matrices: Matrix4[]) {
  if (!mesh) return
  matrices.forEach((matrix, index) => mesh.setMatrixAt(index, matrix))
  mesh.instanceMatrix.needsUpdate = true
  mesh.computeBoundingSphere()
}

const barMatrices = FPT_LEDS.map(led => compose(led.x, led.y, FPT_LED_HEIGHT, led.angle, new Vector3(led.length * FPT_SCALE, 0.06 * FPT_SCALE, 0.2 * FPT_SCALE)))
// The pool of light each bar throws on the corridor floor, a little wider than the bar.
const glowMatrices = FPT_LEDS.map(led => compose(led.x, led.y, 0.02, led.angle, new Vector3((led.length + 2.2) * FPT_SCALE, 1, 2.6 * FPT_SCALE))
  .multiply(new Matrix4().makeRotationX(-Math.PI / 2)))
const setBars = (mesh: InstancedMesh | null) => fillInstances(mesh, barMatrices)
const setGlows = (mesh: InstancedMesh | null) => fillInstances(mesh, glowMatrices)

/** Horizontal LED bars across the corridors, and their glow on the floor, in two draw calls. */
export const FptCorridorLeds = memo(function FptCorridorLeds() {
  return <group name="fpt-corridor-leds">
    <instancedMesh name="fpt-led-bar" args={[undefined, undefined, FPT_LEDS.length]} ref={setBars} raycast={() => {}}>
      <boxGeometry args={[1, 1, 1]} />
      <meshBasicMaterial color={LED_COLOR} toneMapped={false} />
    </instancedMesh>
    <instancedMesh name="fpt-led-floor-glow" args={[undefined, undefined, FPT_LEDS.length]} ref={setGlows} raycast={() => {}} renderOrder={1}>
      <planeGeometry args={[1, 1]} />
      <shaderMaterial transparent depthWrite={false} side={DoubleSide} blending={AdditiveBlending} toneMapped={false}
        vertexShader={instanceVertexShader}
        fragmentShader={`varying vec2 glowUv; void main(){vec2 d=(glowUv-0.5)*2.0;float r=length(d*vec2(0.9,1.0));gl_FragColor=vec4(0.72,0.86,1.0,0.42*(1.0-smoothstep(0.1,1.0,r)));}`} />
    </instancedMesh>
  </group>
})

const groundGeometry = new PlaneGeometry(60, 60)

export function FptDecor() {
  return <group name="fpt-decor">
    {/* Site ground around the building and in the open courtyard, under the floor slab (2 cm). */}
    <mesh name="fpt-ground" geometry={groundGeometry} rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.03 * FPT_SCALE, 0]} receiveShadow>
      <meshStandardMaterial color="#3b4248" roughness={1} />
    </mesh>
    <FptCorridorLeds />
  </group>
}
