import { Suspense, memo, useMemo } from 'react'
import { BETA_SCALE, betaToScene } from './beta-plan'
import { buildBetaAssetPlan } from './beta-decor'
import { FptCampusPeople, FptRealAssetKit, SafeAssetBoundary } from './FptDecor'

/**
 * Pure indoor 3D detail layer for Quán Cafe Beta (`modelKey: 'fpt-beta'`).
 * No outdoor trees or grass are rendered — the space is an indoor building café.
 */
export const BetaDecor = memo(function BetaDecor() {
  const plan = useMemo(() => buildBetaAssetPlan(), [])
  return (
    <group name="beta-decor">
      <SafeAssetBoundary>
        <Suspense fallback={null}>
          <FptRealAssetKit placements={plan.assets} scale={BETA_SCALE} toScene={betaToScene} />
        </Suspense>
      </SafeAssetBoundary>
      <SafeAssetBoundary>
        <Suspense fallback={null}>
          <FptCampusPeople people={plan.people} scale={BETA_SCALE} toScene={betaToScene} />
        </Suspense>
      </SafeAssetBoundary>
    </group>
  )
})
