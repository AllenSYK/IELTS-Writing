/**
 * 路由权限分组
 *
 * authEntryRoutes: 未登录可访问；已登录时跳转
 * publicRoutes: 任何人可访问，不要求登录
 * loginRequiredRoutes: 需要登录，但不需要有效许可证
 * activeLicenseRequiredRoutes: 需要登录且需要有效许可证
 * adminRoutes: 需要管理员权限（在 middleware 中通过 pathname 前缀判断）
 */

// 管理员“用户端预览”开关 Cookie（仅影响路由放行，不授予额外数据权限）
export const AdminPreviewCookieName = 'admin_user_preview'

// 未登录入口：未登录可访问；已登录用户访问时跳转到 练习页或会员中心
const authEntryRoutes = ['/login', '/register', '/forgot-password', '/reset-password']

// 公开路由：任何人可访问，不要求登录
const publicRoutes = ['/terms', '/privacy', '/pricing', '/resources']

// 需要登录但不需要许可证的路由
const loginRequiredRoutes = ['/activate', '/billing', '/dashboard', '/settings', '/support']

// 需要有效许可证的路由
const activeLicenseRequiredRoutes = ['/practice', '/history', '/write', '/result', '/analytics', '/study-plan', '/ielts']

// 需要登录的路由（不包括 authEntryRoutes）
const loginProtectedRoutes = [...loginRequiredRoutes, ...activeLicenseRequiredRoutes]

function startsWithRoute(pathname: string, routes: string[]) {
  return routes.some((route) => pathname === route || pathname.startsWith(`${route}/`))
}

/**
 * 安全的 next 参数生成
 * 防止 /login?next=/login 等循环重定向
 */
export function getSafeLoginNext(pathname: string, search = ''): string | null {
  const authEntryPaths = new Set(['/login', '/register', '/forgot-password', '/reset-password'])

  // 如果是认证入口路径，不生成 next 参数
  if (authEntryPaths.has(pathname)) {
    return null
  }

  // 防止开放重定向
  if (!pathname.startsWith('/') || pathname.startsWith('//')) {
    return null
  }

  return `${pathname}${search}`
}

/**
 * 校验登录后返回地址（消费方使用）。
 * 仅允许站内相对地址，拒绝协议相对地址与认证入口，避免开放重定向与循环跳转。
 */
export function sanitizeAuthNext(raw: string | null | undefined): string | null {
  if (!raw) return null
  const value = raw.trim()
  if (!value.startsWith('/') || value.startsWith('//')) return null

  let parsed: URL
  try {
    parsed = new URL(value, 'https://local.invalid')
  } catch {
    return null
  }

  const pathname = parsed.pathname
  const authEntryPaths = new Set(['/login', '/register', '/forgot-password', '/reset-password', '/admin/login'])
  if (authEntryPaths.has(pathname)) return null

  return `${pathname}${parsed.search}${parsed.hash}`
}

// Keep a learning destination and payment outcome when entering the full-screen gate.
// Neither a return URL nor a success query parameter grants membership.
export function membershipGateHref(pathname: string, search = '') {
  const incoming = new URLSearchParams(search)
  const params = new URLSearchParams()
  const next = sanitizeAuthNext(pathname === '/billing' ? incoming.get('next') : `${pathname}${search}`)
  if (next && getAuthRouteInfo(new URL(next, 'https://local.invalid').pathname).isActiveLicenseRoute) params.set('next', next)
  if (pathname === '/billing' && ['success', 'canceled'].includes(incoming.get('checkout') || '')) params.set('checkout', incoming.get('checkout')!)
  const query = params.toString()
  return `/pricing${query ? `?${query}` : ''}`
}

export function loginDestination(redirectTo: string | undefined, rawNext: string | null) {
  const next = sanitizeAuthNext(rawNext)
  if (redirectTo === '/admin') return '/admin'
  if (redirectTo === '/pricing' && next === '/settings') return next
  if (redirectTo === '/pricing') return next ? membershipGateHref(new URL(next, 'https://local.invalid').pathname, new URL(next, 'https://local.invalid').search) : '/pricing'
  return next || redirectTo || '/practice'
}

export function getAuthRouteInfo(pathname: string) {
  const isAdminLoginRoute = pathname === '/admin/login'
  const isAdminRoute =
    (pathname === '/admin' || pathname.startsWith('/admin/')) &&
    !isAdminLoginRoute

  return {
    isAdminLoginRoute,
    isAdminRoute,
    isPublicRoute: pathname === '/' || startsWithRoute(pathname, publicRoutes),
    isAuthEntryRoute: startsWithRoute(pathname, authEntryRoutes),
    isLoginProtectedRoute: startsWithRoute(pathname, loginProtectedRoutes),
    isLoginRequiredRoute: startsWithRoute(pathname, loginRequiredRoutes),
    isActiveLicenseRoute: startsWithRoute(pathname, activeLicenseRequiredRoutes)
  }
}

export function resolveAuthRedirect({
  pathname,
  search = '',
  isAuthenticated,
  role,
  licenseActive,
  adminPreview = false
}: {
  pathname: string
  search?: string
  isAuthenticated: boolean
  role?: string | null
  licenseActive?: boolean
  adminPreview?: boolean
}) {
  const route = getAuthRouteInfo(pathname)

  // 管理员路由
  if (route.isAdminRoute) {
    if (!isAuthenticated) return '/admin/login'
    if (role !== 'admin') return '/admin/login?reason=not_admin'
    // 允许直接访问 /admin 展示总览；登录后默认进入总览。
    return null
  }

  // 管理员登录页
  if (route.isAdminLoginRoute) {
    return isAuthenticated && role === 'admin' ? '/admin' : null
  }

  // 公开路由：任何人可访问
  if (route.isPublicRoute) {
    return null
  }

  // 认证入口路由（/login, /register 等）
  if (route.isAuthEntryRoute) {
    // 未登录用户可以正常访问
    if (!isAuthenticated) {
      return null
    }
    // 已登录用户跳转到合理页面
    if (role === 'admin') {
      return '/admin'
    }
    return licenseActive ? '/practice' : '/pricing'
  }

  // 以下路由需要登录
  if (!isAuthenticated) {
    // 使用安全的 next 参数生成（保留查询参数，便于登录后回到原页面）
    const next = getSafeLoginNext(pathname, search)
    return next ? `/login?next=${encodeURIComponent(next)}` : '/login'
  }

  // 管理员访问用户页面：默认重定向到管理后台；
  // 显式开启“用户端预览”时放行，便于管理员以自己的账号检查用户界面。
  if (role === 'admin') {
    if (adminPreview) return null
    return route.isLoginProtectedRoute ? '/admin' : null
  }

  // Ordinary app pages require real membership. Support and public legal pages
  // stay available so customers can resolve payment or account problems.
  if (!licenseActive && pathname !== '/support' && pathname !== '/settings' && route.isLoginProtectedRoute) {
    return membershipGateHref(pathname, search)
  }

  // Historical account and activation URLs converge on the member center for members.
  if (['/activate', '/dashboard'].includes(pathname)) {
    return '/billing'
  }

  return null
}
