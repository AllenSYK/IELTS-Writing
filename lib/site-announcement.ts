export const announcementAudiences = ['all', 'members', 'non_members'] as const
export const announcementAudienceLabels = { all: '所有用户', members: '有效会员', non_members: '非有效会员' }

export type SiteAnnouncement = { id: string; version: number; title: string; content: string }

const safePages = new Set(['/practice', '/dashboard', '/billing', '/settings', '/history', '/analytics'])

export function isAnnouncementPage(pathname: string) {
  return safePages.has(pathname)
}
