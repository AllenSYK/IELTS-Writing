import type { MetadataRoute } from 'next'
import { SITE_ORIGIN } from '@/lib/brand'

export default function sitemap(): MetadataRoute.Sitemap {
  return [
    { url: `${SITE_ORIGIN}/` },
    { url: `${SITE_ORIGIN}/pricing` },
    { url: `${SITE_ORIGIN}/resources` }
  ]
}
