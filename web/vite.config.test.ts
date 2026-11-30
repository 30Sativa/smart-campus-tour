import { describe, expect, it, vi } from 'vitest'
import type { ResolvedConfig } from 'vite'
import { cloudinaryImages, MISSING_CLOUDINARY_WARNING } from './vite.config.ts'

/** Runs the plugin's configResolved hook with only the fields it reads; returns what it warned. */
function resolve(env: Record<string, string>, isProduction: boolean) {
  const warn = vi.fn()
  const hook = cloudinaryImages().configResolved
  const run = typeof hook === 'function' ? hook : hook!.handler
  void run.call(undefined as never, { env, isProduction, logger: { warn } } as unknown as ResolvedConfig)
  return warn
}

describe('Cloudinary build check (D2)', () => {
  it('warns, without failing, when a production build has no VITE_CLOUDINARY_CLOUD_NAME', () => {
    expect(resolve({}, true)).toHaveBeenCalledWith(MISSING_CLOUDINARY_WARNING)
    expect(resolve({ VITE_CLOUDINARY_CLOUD_NAME: '  ' }, true)).toHaveBeenCalledOnce()
  })

  it('stays quiet when the cloud is set, and outside a production build', () => {
    expect(resolve({ VITE_CLOUDINARY_CLOUD_NAME: 'demo-cloud' }, true)).not.toHaveBeenCalled()
    expect(resolve({}, false)).not.toHaveBeenCalled()
  })
})
