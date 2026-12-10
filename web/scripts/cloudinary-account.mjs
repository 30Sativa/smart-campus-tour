/**
 * Shared by `npm run images:upload` and the Vercel build step (`npm run vercel-build`): reads the Cloudinary
 * credentials and decides whether a build has to upload `public/images/` before it rewrites them to Cloudinary.
 */

/** `cloudinary://<api_key>:<api_secret>@<cloud_name>` → its parts; throws on any other shape. */
export function parseCloudinaryUrl(raw) {
  if (!raw) throw new Error('Set CLOUDINARY_URL=cloudinary://<api_key>:<api_secret>@<cloud_name> in this shell first.')
  let url
  try { url = new URL(raw) } catch { url = null }
  const apiKey = url ? decodeURIComponent(url.username) : ''
  const apiSecret = url ? decodeURIComponent(url.password) : ''
  const cloudName = url ? url.hostname : ''
  if (url?.protocol !== 'cloudinary:' || !apiKey || !apiSecret || !cloudName) throw new Error('CLOUDINARY_URL is not cloudinary://<api_key>:<api_secret>@<cloud_name>.')
  return { apiKey, apiSecret, cloudName }
}

/**
 * The build step's decision. A build without VITE_CLOUDINARY_CLOUD_NAME keeps the local pictures, so it uploads
 * nothing. A build with it serves every picture from Cloudinary, so it must upload them first, to that same cloud:
 * otherwise a picture added since the last upload would ship as a broken image. Throws instead of building then.
 */
export function buildUploadPlan(env) {
  const cloud = env.VITE_CLOUDINARY_CLOUD_NAME?.trim()
  if (!cloud) return { upload: false, reason: 'VITE_CLOUDINARY_CLOUD_NAME is not set: the build keeps the local pictures.' }
  if (!env.CLOUDINARY_URL) {
    throw new Error('VITE_CLOUDINARY_CLOUD_NAME is set but CLOUDINARY_URL is not: add CLOUDINARY_URL to the build environment so new pictures are uploaded, or unset VITE_CLOUDINARY_CLOUD_NAME.')
  }
  const account = parseCloudinaryUrl(env.CLOUDINARY_URL)
  if (account.cloudName !== cloud) {
    throw new Error(`CLOUDINARY_URL points at cloud "${account.cloudName}" but VITE_CLOUDINARY_CLOUD_NAME is "${cloud}": the pictures would be uploaded where the site does not look.`)
  }
  return { upload: true, account }
}
