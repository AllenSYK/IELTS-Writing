#!/usr/bin/env node

/**
 * CI check: Fail build if legacy MapSchemaV1 patterns are found in source code.
 *
 * This script enforces that:
 *   1. No legacy conversion functions in application or test source.
 *   2. The existing historical read schema and explicit rejection tests
 *      may mention the legacy protocol at the reviewed lines below.
 *
 * Exit code 0 = pass, Exit code 1 = fail
 */

import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, extname, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const SRC_DIRS = ['lib', 'components', 'app', 'tests']
const EXTENSIONS = new Set(['.ts', '.tsx', '.mjs', '.js'])

const historicalReadLines = new Set([
  "export const MAP_DATA_VERSION_V1 = 'map-v1' as const",
  'dataVersion: z.enum([MAP_DATA_VERSION, MAP_DATA_VERSION_V1]).optional(),',
])
const rejectionTestLines = new Set([
  "dataVersion: 'map-v1' as const,",
  ...['legacyMapReadAdapter', 'ensureMapV2', 'legacyPointsToBlockMap', 'isLegacyMapSpec'].flatMap(name => [
    `test('${name}${name === 'ensureMapV2' ? ' alias' : ''} is removed', async () => {`,
    `assert.equal('${name}' in mod, false, '${name}${name === 'ensureMapV2' ? ' alias' : ''} must be removed')`,
  ]),
])
const reviewedLines = new Map([
  ['lib/task1-chart-schema.ts', historicalReadLines],
  ['tests/map-schema-validation.test.ts', rejectionTestLines],
])

// Patterns that indicate legacy V1 map code
const FORBIDDEN_PATTERNS = [
  {
    pattern: /legacyPointsToBlockMap/g,
    message: 'legacyPointsToBlockMap must be removed — no runtime V1 conversion allowed',
  },
  {
    pattern: /legacyMapReadAdapter/g,
    message: 'legacyMapReadAdapter must be removed — no runtime V1 conversion allowed',
  },
  {
    pattern: /ensureMapV2/g,
    message: 'ensureMapV2 alias must be removed — no runtime V1 conversion allowed',
  },
  {
    pattern: /isLegacyMapSpec/g,
    message: 'isLegacyMapSpec must be removed — no runtime V1 detection allowed',
  },
  {
    pattern: /MAP_DATA_VERSION_V1/g,
    message: 'MAP_DATA_VERSION_V1 constant must be removed — only V2 is allowed',
  },
  {
    pattern: /dataVersion:\s*['"]map-v1['"]/g,
    message: 'dataVersion "map-v1" is forbidden — only "map-v2" is allowed',
  },
  {
    pattern: /dataVersion\s*!==?\s*['"]map-v2['"]/g,
    message: 'Checking for non-V2 dataVersion is forbidden — all data must be V2',
    // Allow this pattern in validators/mapSchema.ts (strict validation rejects non-V2)
    allowIn: ['lib/validators/mapSchema.ts'],
  },
]

// Files to skip (generated, config, etc.)
const SKIP_PATTERNS = [
  /node_modules/,
  /\.next/,
  /\.git/,
  /supabase\/migrations/,
  /package-lock\.json/,
]

function walkDir(dir) {
  const files = []
  for (const entry of readdirSync(dir)) {
    const fullPath = join(dir, entry)
    if (SKIP_PATTERNS.some((p) => p.test(fullPath))) continue
    if (statSync(fullPath).isDirectory()) {
      files.push(...walkDir(fullPath))
    } else if (EXTENSIONS.has(extname(entry))) {
      files.push(fullPath)
    }
  }
  return files
}

const failures = []

for (const dir of SRC_DIRS) {
  const fullPath = join(ROOT, dir)
  const files = walkDir(fullPath)

  for (const file of files) {
    const relPath = relative(ROOT, file).split(sep).join('/')
    const content = readFileSync(file, 'utf-8')

    for (const { pattern, message, allowIn } of FORBIDDEN_PATTERNS) {
      if (allowIn?.includes(relPath)) continue

      const lines = content.split('\n')
      const allowed = new Set(reviewedLines.get(relPath))
      for (const [index, line] of lines.entries()) {
        pattern.lastIndex = 0
        if (!pattern.test(line)) continue
        if (allowed.delete(line.trim())) continue
        failures.push({
          file: relPath,
          line: index + 1,
          pattern: pattern.source,
          message,
        })
      }
    }
  }
}

if (failures.length > 0) {
  console.error('\n❌ LEGACY MAP SCHEMA PATTERNS FOUND\n')
  console.error('The following files contain forbidden legacy map code:\n')
  for (const f of failures) {
    console.error(`  ${f.file}:${f.line}`)
    console.error(`    Pattern: /${f.pattern}/`)
    console.error(`    ${f.message}`)
    console.error('')
  }
  console.error(`Found ${failures.length} violation(s). Remove all legacy map code before building.`)
  process.exit(1)
}

console.log('✅ No legacy map schema patterns found.')
process.exit(0)
