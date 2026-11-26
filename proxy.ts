import type { NextRequest } from 'next/server'
import { updateSupabaseSession } from '@/lib/supabase/middleware'

export async function proxy(request: NextRequest) {
  return updateSupabaseSession(request)
}

export const config = {
  matcher: [
    '/',
    '/login/:path*',
    '/register/:path*',
    '/forgot-password/:path*',
    '/reset-password/:path*',
    '/dashboard/:path*',
    '/activate/:path*',
    '/billing/:path*',
    '/practice/:path*',
    '/history/:path*',
    '/write/:path*',
    '/result/:path*',
    '/analytics/:path*',
    '/study-plan/:path*',
    '/ielts/:path*',
    '/settings/:path*',
    '/support/:path*',
    '/admin',
    '/admin/:path*'
  ]
}
