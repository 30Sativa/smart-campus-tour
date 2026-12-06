import { memo } from 'react'

/**
 * Late-afternoon daylight for the open-air FPT HCM floor (no ceiling): a cool sky, a
 * warm low sun from the south-west so the courtyard walls throw long shadows,
 * and a fill low enough that the corridor LED bars read. The model is fitted to 20
 * scene units across (about 10 deep), which the ±12 shadow frame covers.
 */
export const FptLighting = memo(function FptLighting() {
  return <group>
    <hemisphereLight args={['#cfe3ff', '#3b4a40', 0.6]} />
    <ambientLight intensity={0.28} />
    <directionalLight position={[-9, 9, 10]} intensity={1.9} color="#ffe2bd" castShadow
      shadow-mapSize={[2048, 2048]} shadow-camera-left={-12} shadow-camera-right={12}
      shadow-camera-top={12} shadow-camera-bottom={-12} shadow-camera-near={0.5}
      shadow-camera-far={40} shadow-bias={-0.0005} shadow-normalBias={0.01} />
  </group>
})
