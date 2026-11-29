import type { Metadata } from 'next'
import { UserSessionProvider } from '@/components/auth/UserSessionProvider'
import { AppInteractionProvider } from '@/components/interaction-system'
import { AppRuntime } from '@/components/layout/AppRuntime'
import { SWRProvider } from '@/components/providers/SWRProvider'
import { BRAND_DESCRIPTION, BRAND_ICON_ALT, BRAND_NAME, BRAND_OG_IMAGE, BRAND_SHORT_NAME, SITE_ORIGIN } from '@/lib/brand'
import { getCurrentSupabaseUser } from '@/lib/web-license/auth'
import './globals.css'
import './styles/web-audit-refactor.css'
import './styles/design-tokens.css'
import './styles/theme.css'
import './styles/design-components.css'
import './styles/workspace.css'
import './styles/page-layouts.css'

const SERVER_SESSION_TIMEOUT_MS = 3000
const googleVerification = process.env.GOOGLE_SITE_VERIFICATION?.trim()
const bingVerification = process.env.BING_SITE_VERIFICATION?.trim()
const baiduVerification = process.env.BAIDU_SITE_VERIFICATION?.trim()

async function loadInitialSessionUser() {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      getCurrentSupabaseUser(),
      new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), SERVER_SESSION_TIMEOUT_MS) })
    ])
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

export const metadata: Metadata = {
  metadataBase: new URL(SITE_ORIGIN),
  applicationName: BRAND_NAME,
  title: {
    default: BRAND_NAME,
    template: `%s | ${BRAND_NAME}`,
  },
  description: BRAND_DESCRIPTION,
  verification: {
    google: googleVerification,
    other: {
      ...(bingVerification ? { 'msvalidate.01': bingVerification } : {}),
      ...(baiduVerification ? { 'baidu-site-verification': baiduVerification } : {})
    }
  },
  openGraph: {
    title: BRAND_NAME,
    description: BRAND_DESCRIPTION,
    siteName: BRAND_NAME,
    locale: 'zh_CN',
    type: 'website',
    images: [
      {
        url: BRAND_OG_IMAGE,
        width: 512,
        height: 512,
        alt: BRAND_ICON_ALT,
      },
    ],
  },
  twitter: {
    card: 'summary',
    title: BRAND_NAME,
    description: BRAND_DESCRIPTION,
    images: [BRAND_OG_IMAGE],
  },
  icons: {
    icon: [
      {
        url: '/brand/kongyumeng-tab-icon-20260725-v2.png',
        type: 'image/png',
        sizes: '64x64',
      },
      {
        url: '/brand/kongyumeng-app-icon-20260725.png',
        type: 'image/png',
        sizes: '512x512',
      },
    ],
    shortcut: {
      url: '/brand/kongyumeng-tab-icon-20260725-v2.png',
      type: 'image/png',
    },
    apple: {
      url: '/brand/kongyumeng-apple-icon-20260725.png',
      type: 'image/png',
      sizes: '180x180',
    },
  },
  appleWebApp: {
    title: BRAND_SHORT_NAME,
    capable: true,
  },
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const initialUser = await loadInitialSessionUser()
  return (
    <html lang="zh-CN" suppressHydrationWarning>
      <body>
        <SWRProvider>
          <UserSessionProvider initialUser={initialUser}>
            <AppInteractionProvider>
              <AppRuntime>{children}</AppRuntime>
            </AppInteractionProvider>
          </UserSessionProvider>
        </SWRProvider>
      </body>
    </html>
  )
}
