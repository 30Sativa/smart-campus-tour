import { apiUrl } from '../../api/client'

/**
 * ADR-0081: the server voice's file is served by the API (`/api/narration-audio/...`), which is another origin than
 * this page; any other path is a file on this site.
 */
export function playableAudioUrl(url: string | null | undefined): string | undefined {
  if (!url) return undefined
  return url.startsWith('/api/') ? apiUrl(url) : url
}
