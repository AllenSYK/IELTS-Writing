import type { MetadataRoute } from 'next'
import { SITE_ORIGIN } from '@/lib/brand'

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: ['*', 'Googlebot', 'Bingbot', 'Baiduspider', 'OAI-SearchBot', 'Claude-SearchBot', 'Kimi-SearchBot', 'Kimi-User'],
      allow: '/',
      disallow: ['/api', '/dev', '/admin', '/ielts', '/write', '/result', '/history', '/analytics', '/study-plan', '/billing', '/settings']
    },
    sitemap: `${SITE_ORIGIN}/sitemap.xml`
  }
}
