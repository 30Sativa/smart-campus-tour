import { memo } from 'react'

/**
 * Warm tropical afternoon sunlight for the open-air ĐH FPT HCM tầng 1 Digital Twin:
 * a clear sky-to-greenery hemisphere bounce so interior classroom & commons furniture
 * stays legible, and a golden south-west sun casting crisp static shadows from the
 * VTN architectural shell, 103 3D trees, royal palms and courtyard garden umbrellas.
 */
export const FptLighting = memo(function FptLighting() {
  return <group>
    <hemisphereLight args={['#d9ebff', '#4b5e45', 0.76]} />
    <ambientLight intensity={0.34} />
    <directionalLight position={[-9, 10.5, 10]} intensity={1.95} color="#ffe5c2" castShadow
      shadow-mapSize={[2048, 2048]} shadow-camera-left={-13} shadow-camera-right={13}
      shadow-camera-top={13} shadow-camera-bottom={-13} shadow-camera-near={0.5}
      shadow-camera-far={42} shadow-bias={-0.0005} shadow-normalBias={0.01} />
  </group>
})
