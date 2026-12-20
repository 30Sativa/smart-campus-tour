import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { Object3D } from 'three'
import { mapConfigFor, uploadedModelScene, type MapConfig, type ModelFit } from './map-config'

/** A map version's active model as the Student view and the map list return it (ADR-0100). */
export type UploadedModelRef = ModelFit & { url: string }

export type TwinMap =
  | { state: 'none' }
  | { state: 'loading' }
  | { state: 'failed' }
  | { state: 'ready'; scene: MapConfig['scene']; uploaded: Object3D | null }

/**
 * ADR-0100 decision 8: the 3D Twin of a map. A hand-tuned `map-config.ts` entry wins for its `MapKey`; otherwise the
 * map version's uploaded model is loaded and its saved fit applied; without either the map stays 2D only. The model
 * is downloaded once per address and kept while the page lives.
 */
export function useTwinMap(mapKey: string | null | undefined, model: UploadedModelRef | null | undefined, enabled = true): TwinMap {
  // Only an entry fitted to a model counts: a plain 2D entry leaves the map to its uploaded model.
  const entry = mapConfigFor(mapKey)?.scene
  const configured = entry?.calibrated && entry.modelKey ? entry : undefined
  const wanted = enabled && !configured && Boolean(model?.url)
  const loaded = useQuery({
    queryKey: ['twin-model', model?.url],
    queryFn: () => import('./uploaded-model-loader').then(module => module.loadUploadedModel(model!.url)),
    enabled: wanted,
    staleTime: Infinity,
    gcTime: Infinity,
    retry: 1,
  })
  const footprint = loaded.data?.footprint
  const { theta = 0, scale = 1, x0 = 0, y0 = 0, z0 = 0 } = model ?? {}
  const scene = useMemo(() => footprint ? uploadedModelScene({ theta, scale, x0, y0, z0 }, footprint) : null, [footprint, theta, scale, x0, y0, z0])
  if (configured) return { state: 'ready', scene: configured, uploaded: null }
  if (!model?.url) return { state: 'none' }
  if (scene && loaded.data) return { state: 'ready', scene, uploaded: loaded.data.object }
  return loaded.isError ? { state: 'failed' } : { state: 'loading' }
}
