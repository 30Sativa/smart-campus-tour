import { describe, expect, it } from 'vitest'

describe('Blob compatibility between jsdom and Node', () => {
  it('reads a binary Blob through Response without changing its bytes', async () => {
    const bytes = new Uint8Array([0, 137, 255, 10])
    const response = new Response(new Blob([bytes], { type: 'application/zip' }))
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(bytes)
    expect(response.headers.get('Content-Type')).toBe('application/zip')
  })

  it('keeps Blob compatible with FileReader for map previews', async () => {
    const result = await new Promise<string | ArrayBuffer | null>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result)
      reader.onerror = () => reject(reader.error)
      reader.readAsDataURL(new Blob(['map'], { type: 'image/png' }))
    })
    expect(result).toBe('data:image/png;base64,bWFw')
  })
})
