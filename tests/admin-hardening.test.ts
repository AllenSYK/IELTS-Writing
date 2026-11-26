import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { assertTrustedAdminMutationRequest } from '../lib/admin/trusted-origin'

test('administrator mutations reject cross-site requests', () => {
  assert.doesNotThrow(() => assertTrustedAdminMutationRequest(new Request('https://admin.example.com/api/admin/users', {
    method: 'POST',
    headers: {
      origin: 'https://admin.example.com',
      'sec-fetch-site': 'same-origin'
    }
  })))

  assert.throws(
    () => assertTrustedAdminMutationRequest(new Request('https://admin.example.com/api/admin/users', {
      method: 'POST',
      headers: {
        origin: 'https://evil.example',
        'sec-fetch-site': 'cross-site'
      }
    })),
    (error) => error instanceof Response && error.status === 403
  )
})

test('retired administrator activation APIs cannot query or reveal old codes', async () => {
  const [listRoute, detailRoute, bindingListRoute, bindingDetailRoute, userListRoute, userDetailRoute, revealRoute] = await Promise.all([
    readFile(new URL('../app/api/admin/licenses/route.ts', import.meta.url), 'utf8'),
    readFile(new URL('../app/api/admin/licenses/[id]/route.ts', import.meta.url), 'utf8'),
    readFile(new URL('../app/api/admin/bindings/route.ts', import.meta.url), 'utf8'),
    readFile(new URL('../app/api/admin/bindings/[id]/route.ts', import.meta.url), 'utf8'),
    readFile(new URL('../app/api/admin/users/list/route.ts', import.meta.url), 'utf8'),
    readFile(new URL('../app/api/admin/users/[id]/route.ts', import.meta.url), 'utf8'),
    readFile(new URL('../app/api/admin/licenses/[id]/reveal/route.ts', import.meta.url), 'utf8')
  ])

  for (const source of [listRoute, detailRoute, bindingListRoute, bindingDetailRoute, revealRoute]) {
    assert.match(source, /retiredAdminActivation/)
    assert.doesNotMatch(source, /\.from\(|\.rpc\(/)
  }
  for (const source of [listRoute, detailRoute, bindingListRoute, bindingDetailRoute, userListRoute, userDetailRoute, revealRoute]) {
    assert.doesNotMatch(source, /\bcode_value\b/)
  }
})

test('destructive admin operations are recoverable or explicitly irreversible', async () => {
  const [licenseRoute, pastPaperRoute, userRoute, hardeningMigration] = await Promise.all([
    readFile(new URL('../app/api/admin/licenses/[id]/route.ts', import.meta.url), 'utf8'),
    readFile(new URL('../app/api/admin/past-papers/[id]/route.ts', import.meta.url), 'utf8'),
    readFile(new URL('../app/api/admin/users/[id]/route.ts', import.meta.url), 'utf8'),
    readFile(new URL('../supabase/migrations/20260725153201_harden_admin_mutations.sql', import.meta.url), 'utf8')
  ])

  assert.match(licenseRoute, /retiredAdminActivation as DELETE/)
  assert.doesNotMatch(pastPaperRoute, /\.from\('past_paper_questions'\)\.delete\(\)/)
  assert.match(pastPaperRoute, /status:\s*'archived'/)
  assert.match(userRoute, /deleteUser\(id,\s*true\)/)
  assert.match(userRoute, /admin_prepare_user_deletion/)
  assert.match(hardeningMigration, /ACCOUNT_DELETED/)
})

test('administrator concurrency guards execute in the same database mutation', async () => {
  const [settingsRoute, pastPaperRoute, userRoute, hardeningMigration] = await Promise.all([
    readFile(new URL('../app/api/admin/settings/route.ts', import.meta.url), 'utf8'),
    readFile(new URL('../app/api/admin/past-papers/[id]/route.ts', import.meta.url), 'utf8'),
    readFile(new URL('../app/api/admin/users/[id]/route.ts', import.meta.url), 'utf8'),
    readFile(new URL('../supabase/migrations/20260725153201_harden_admin_mutations.sql', import.meta.url), 'utf8')
  ])

  assert.match(settingsRoute, /\.eq\('updated_at', expectedUpdatedAt\)/)
  assert.match(settingsRoute, /\bsetting_value:\s*patch/)
  assert.match(pastPaperRoute, /updateQuery = updateQuery\.eq\('updated_at', expectedUpdatedAt\)/)
  assert.match(userRoute, /admin_set_user_role/)
  assert.match(hardeningMigration, /pg_advisory_xact_lock/)
  assert.match(hardeningMigration, /LAST_ADMIN_PROTECTED/)
})

test('AI model routes retain real administrator authorization when delegating to the tested handlers', async () => {
  for (const path of ['../app/api/admin/models/route.ts', '../app/api/admin/models/test/route.ts']) {
    const route = await readFile(new URL(path, import.meta.url), 'utf8')
    assert.match(route, /createAdminModelsHandlers\(\{ authorize: requireAdminService, errorResponse: adminApiError \}\)/)
  }
})

test('AI workloads use runtime admin slots and usage rows store the resolved model', async () => {
  const [provider, evaluation, prompts, studyPlan, vision, usage] = await Promise.all([
    readFile(new URL('../lib/ai-provider.ts', import.meta.url), 'utf8'),
    readFile(new URL('../lib/ielts-evaluation.ts', import.meta.url), 'utf8'),
    readFile(new URL('../lib/writing-prompt-generation.ts', import.meta.url), 'utf8'),
    readFile(new URL('../app/api/study-plan/generate/route.ts', import.meta.url), 'utf8'),
    readFile(new URL('../lib/uploaded-writing-task-ai.ts', import.meta.url), 'utf8'),
    readFile(new URL('../lib/ai-usage.ts', import.meta.url), 'utf8')
  ])

  assert.match(provider, /getEffectivePromptAiConfig[\s\S]*slot:\s*'promptModel'/)
  assert.match(provider, /getEffectiveGradingAiConfig[\s\S]*slot:\s*'gradingModel'/)
  assert.match(provider, /getEffectiveStudyPlanAiConfig[\s\S]*slot:\s*'studyPlanModel'/)
  assert.match(provider, /getEffectiveVisionAiConfig[\s\S]*slot:\s*'visionModel'/)
  assert.match(provider, /getEffectiveVisionFallbackAiConfig[\s\S]*slot:\s*'visionFallbackModel'/)
  assert.match(evaluation, /getEffectiveGradingAiConfig\(\)/)
  assert.match(prompts, /getEffectivePromptAiConfig\(\)/)
  assert.match(studyPlan, /getEffectiveStudyPlanAiConfig\(\)/)
  assert.match(vision, /getEffectiveVisionAiConfig\(\)/)
  assert.match(vision, /getEffectiveVisionFallbackAiConfig\(\)/)
  assert.match(usage, /model:\s*model \|\| null/)
  assert.doesNotMatch(usage, /process\.env\.AI_MODEL/)
})
