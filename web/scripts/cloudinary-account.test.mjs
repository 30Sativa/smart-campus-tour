import { describe, expect, it } from 'vitest'
import { buildUploadPlan, parseCloudinaryUrl } from './cloudinary-account.mjs'

const url = 'cloudinary://123456:s3cr%2Ft@demo-cloud'

describe('parseCloudinaryUrl', () => {
  it('reads the key, the decoded secret and the cloud', () => {
    expect(parseCloudinaryUrl(url)).toEqual({ apiKey: '123456', apiSecret: 's3cr/t', cloudName: 'demo-cloud' })
  })

  it('refuses a missing value, the CLOUDINARY_URL= prefix pasted along, or another scheme', () => {
    expect(() => parseCloudinaryUrl(undefined)).toThrow(/Set CLOUDINARY_URL/)
    expect(() => parseCloudinaryUrl(`CLOUDINARY_URL=${url}`)).toThrow(/is not cloudinary:\/\//)
    expect(() => parseCloudinaryUrl('https://123456:secret@demo-cloud')).toThrow(/is not cloudinary:\/\//)
    expect(() => parseCloudinaryUrl('cloudinary://demo-cloud')).toThrow(/is not cloudinary:\/\//)
  })
})

describe('buildUploadPlan', () => {
  it('uploads nothing when the build keeps the local pictures, with or without credentials', () => {
    expect(buildUploadPlan({}).upload).toBe(false)
    expect(buildUploadPlan({ VITE_CLOUDINARY_CLOUD_NAME: '  ', CLOUDINARY_URL: url }).upload).toBe(false)
  })

  it('uploads to the cloud the build serves the pictures from', () => {
    const plan = buildUploadPlan({ VITE_CLOUDINARY_CLOUD_NAME: 'demo-cloud', CLOUDINARY_URL: url })
    expect(plan).toEqual({ upload: true, account: { apiKey: '123456', apiSecret: 's3cr/t', cloudName: 'demo-cloud' } })
  })

  it('fails the build when the pictures would be served from Cloudinary without being uploaded there', () => {
    expect(() => buildUploadPlan({ VITE_CLOUDINARY_CLOUD_NAME: 'demo-cloud' })).toThrow(/CLOUDINARY_URL is not/)
    expect(() => buildUploadPlan({ VITE_CLOUDINARY_CLOUD_NAME: 'other-cloud', CLOUDINARY_URL: url })).toThrow(/"demo-cloud".*"other-cloud"/)
  })
})
