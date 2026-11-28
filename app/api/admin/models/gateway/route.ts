import { createAdminAiGatewayHandlers } from '@/lib/admin/ai-gateway-handler'
import { adminApiError, requireAdminService } from '@/lib/web-license/admin-api'

const handlers = createAdminAiGatewayHandlers({ authorize: requireAdminService, errorResponse: adminApiError })

export const maxDuration = 60
export const GET = handlers.GET
export const POST = handlers.POST
