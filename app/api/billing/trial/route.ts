import { json } from '@/lib/http'

export async function POST() {
  return json({ success: false, message: '会员试用入口已关闭。' }, { status: 410 })
}
