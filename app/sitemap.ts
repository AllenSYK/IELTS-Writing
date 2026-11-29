import type { MetadataRoute } from 'next'
import { SITE_ORIGIN } from '@/lib/brand'

export default function sitemap(): MetadataRoute.Sitemap {
  return ['/', '/pricing', '/terms', '/privacy']
    .map((path) => ({ url: `${SITE_ORIGIN}${path}` }))
}
