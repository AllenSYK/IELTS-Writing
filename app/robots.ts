import type { MetadataRoute } from 'next'
import { SITE_ORIGIN } from '@/lib/brand'

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: '*',
      allow: '/',
      disallow: ['/api/', '/dev/']
    },
    sitemap: `${SITE_ORIGIN}/sitemap.xml`
  }
}
