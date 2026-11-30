import { readFileSync } from 'node:fs'

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'))
const shortSha = (process.env.VERCEL_GIT_COMMIT_SHA || process.env.NEXT_PUBLIC_COMMIT_SHA || '').slice(0, 7)
const resolvedAppVersion = process.env.NEXT_PUBLIC_APP_VERSION
  || (shortSha ? `v${pkg.version} (${shortSha})` : `v${pkg.version}`)

/** @type {import('next').NextConfig} */
const nextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  env: {
    NEXT_PUBLIC_APP_VERSION: resolvedAppVersion
  },
  experimental: {
    serverActions: {
      bodySizeLimit: '2mb'
    },
    optimizePackageImports: ['lucide-react', 'recharts']
  },
  async redirects() {
    return [
      {
        source: '/:path*',
        has: [{ type: 'host', value: 'ieltswriting\\.online' }],
        destination: 'https://www.ieltswriting.online/:path*',
        permanent: true
      },
      { source: '/resources', destination: '/', permanent: false },
      { source: '/resources/:slug(task-1|task-2|mock-test|scoring|feedback-example|about)', destination: '/', permanent: false },
      { source: '/mock', destination: '/write/mock', permanent: false },
      { source: '/questions', destination: '/ielts/past-papers', permanent: false }
    ]
  },
  async headers() {
    return [
      {
        source: '/billing/:path*',
        headers: [
          {
            key: 'Content-Security-Policy',
            value: [
              "default-src 'self'",
              `script-src 'self' 'unsafe-inline' ${process.env.NODE_ENV === 'development' ? "'unsafe-eval' " : ''}https://*.stripe.com https://*.link.com`,
              "style-src 'self' 'unsafe-inline'",
              "img-src 'self' data: https://*.stripe.com",
              "font-src 'self'",
              "connect-src 'self' https://*.supabase.co wss://*.supabase.co https://*.stripe.com https://*.link.com",
              "frame-src https://*.stripe.com https://*.link.com",
              "object-src 'none'",
              "base-uri 'self'",
              "frame-ancestors 'none'",
              "form-action 'self' https://checkout.stripe.com https://billing.stripe.com"
            ].join('; ')
          },
          { key: 'X-Frame-Options', value: 'DENY' }
        ]
      },
      {
        source: '/:path*',
        headers: [
          {
            key: 'X-Content-Type-Options',
            value: 'nosniff'
          },
          {
            key: 'Referrer-Policy',
            value: 'same-origin'
          },
          {
            key: 'Permissions-Policy',
            value: 'camera=(), microphone=(), geolocation=()'
          }
        ]
      },
      {
        source: '/:section(login|register|forgot-password|reset-password|activate|billing|dashboard|settings|support|practice|history|write|result|analytics|study-plan|ielts|admin|api|dev)/:path*',
        headers: [{ key: 'X-Robots-Tag', value: 'noindex' }]
      },
      { source: '/pricing/essay-review', headers: [{ key: 'X-Robots-Tag', value: 'noindex' }] },
      {
        source: '/admin/:path*',
        headers: [
          {
            key: 'Cache-Control',
            value: 'private, no-store'
          },
          {
            key: 'Cross-Origin-Opener-Policy',
            value: 'same-origin'
          },
          {
            key: 'X-Frame-Options',
            value: 'DENY'
          }
        ]
      },
      {
        source: '/api/admin/:path*',
        headers: [
          {
            key: 'Cache-Control',
            value: 'private, no-store'
          }
        ]
      }
    ]
  }
}

export default nextConfig
