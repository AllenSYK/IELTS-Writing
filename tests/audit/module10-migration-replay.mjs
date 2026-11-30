import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { chmod, cp, mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const runtime = process.argv[2]
assert.ok(runtime, 'Pass an isolated npm directory containing embedded-postgres.')
const require = createRequire(resolve(runtime, 'package.json'))
const { default: EmbeddedPostgres } = await import(require.resolve('embedded-postgres'))
const source = new URL('../../supabase/', import.meta.url)
const oldMap = '20260630120000_clean_map_v1_data.sql'
const concurrentIndexes = '20260708120000_past_paper_performance_indexes.sql'
const firstUpgrade = '20261104041614_admin_membership_entitlements.sql'
const expectedDuplicates = [
  ['20260629120000_admin_audit_logs.sql', '20260629120000_enhance_study_plans.sql'],
  ['20260707120000_fix_task_type_and_timeout.sql', '20260707120000_profile_display_name.sql'],
]
const checksums = {
  [oldMap]: '8203bb082da08d9e3bf0b4f3a04775c84b46099a73fb65a13d15d35f69efe9dc',
  [concurrentIndexes]: '26bd764430611d668d344a2f2213c6d8c8b58565e5b56fbf387091d14679f6bd',
}
const names = (await readdir(new URL('migrations/', source))).filter(name => /^\d{14}_.+\.sql$/.test(name)).sort()
const byVersion = Map.groupBy(names, name => name.split('_', 1)[0])
assert.deepEqual([...byVersion.values()].filter(files => files.length > 1), expectedDuplicates)
const cutoff = names.indexOf(firstUpgrade)
assert.ok(cutoff > 0, 'Missing historical entitlement baseline')
const sql = (directory, name) => readFile(new URL(`${directory}/${name}`, source), 'utf8')
const digest = value => createHash('sha256').update(value).digest('hex')
const inventory = []
const objectOrigins = new Map()

async function catalog(db) {
  const { rows } = await db.query(`
    with namespaces as (
      select oid, nspname from pg_namespace where nspname in ('public','private','auth','storage')
    ), changes as (
      select n.nspname || '.' || c.relname as object,
        jsonb_build_array(c.relkind,c.relrowsecurity,c.relacl,
          case when c.relkind in ('v','m') then pg_get_viewdef(c.oid) end) as definition
      from pg_class c join namespaces n on n.oid=c.relnamespace
      where c.relkind in ('r','p','v','m','S')
      union all
      select n.nspname||'.'||c.relname||'.'||a.attname,
        jsonb_build_array(format_type(a.atttypid,a.atttypmod),a.attnotnull,a.attacl,
          a.attgenerated,pg_get_expr(d.adbin,d.adrelid))
      from pg_attribute a join pg_class c on c.oid=a.attrelid join namespaces n on n.oid=c.relnamespace
      left join pg_attrdef d on d.adrelid=a.attrelid and d.adnum=a.attnum
      where c.relkind in ('r','p','v','m') and a.attnum>0 and not a.attisdropped
      union all
      select n.nspname||'.'||p.proname||'('||pg_get_function_identity_arguments(p.oid)||')',
        jsonb_build_array(pg_get_functiondef(p.oid),p.proacl)
      from pg_proc p join namespaces n on n.oid=p.pronamespace where p.prokind in ('f','p')
      union all
      select n.nspname||'.'||c.relname, jsonb_build_array(pg_get_indexdef(c.oid),i.indisvalid)
      from pg_index i join pg_class c on c.oid=i.indexrelid join namespaces n on n.oid=c.relnamespace
      union all
      select n.nspname||'.'||c.relname||'.'||co.conname, to_jsonb(pg_get_constraintdef(co.oid))
      from pg_constraint co join pg_class c on c.oid=co.conrelid join namespaces n on n.oid=c.relnamespace
      union all
      select n.nspname||'.'||c.relname||'.'||t.tgname, to_jsonb(pg_get_triggerdef(t.oid))
      from pg_trigger t join pg_class c on c.oid=t.tgrelid join namespaces n on n.oid=c.relnamespace
      where not t.tgisinternal
      union all
      select n.nspname||'.'||c.relname||'.'||p.polname,
        jsonb_build_array(p.polcmd,p.polroles,pg_get_expr(p.polqual,p.polrelid),pg_get_expr(p.polwithcheck,p.polrelid))
      from pg_policy p join pg_class c on c.oid=p.polrelid join namespaces n on n.oid=c.relnamespace
    )
    select object, definition from changes order by object
  `)
  return new Map(rows.map(row => [row.object, JSON.stringify(row.definition)]))
}

// This runner can only create its own loopback database and accepts no connection string.
const temporary = await mkdtemp(join(tmpdir(), 'ielts10-migration-'))
const fixture = { owner: randomUUID(), essay: randomUUID(), paper: randomUUID(), activation: randomUUID() }
const port = await new Promise((resolvePort, reject) => {
  const socket = createServer()
  socket.once('error', reject)
  socket.listen(0, '127.0.0.1', () => {
    const selected = socket.address().port
    socket.close(error => error ? reject(error) : resolvePort(selected))
  })
})
const password = randomUUID()
const localAdvisors = process.argv.includes('--local-advisors')
const localCert = join(temporary, 'advisor.crt')
const localKey = join(temporary, 'advisor.key')

async function inCluster(name, initialize, verify) {
  const database = new EmbeddedPostgres({
    databaseDir: join(temporary, name), user: 'postgres', password, port, persistent: true,
    postgresFlags: ['-h', '127.0.0.1', '-k', temporary, ...(localAdvisors
      ? ['-c', 'ssl=on', '-c', 'ssl_cert_file=' + localCert, '-c', 'ssl_key_file=' + localKey] : [])],
    onLog() {}, onError(error) { console.error(error.message) },
  })
  if (initialize) await database.initialise()
  await database.start()
  const db = database.getPgClient('postgres', '127.0.0.1')
  try {
    await db.connect()
    return await verify(db, () => database.getPgClient('postgres', '127.0.0.1'))
  } finally {
    await db.end().finally(() => database.stop())
  }
}

async function replay(db, files, record = true) {
  let before = await catalog(db)
  for (const name of files) {
    const body = await sql('migrations', name)
    const sha256 = digest(body)
    if (checksums[name]) assert.equal(sha256, checksums[name], `Review replay exception for ${name}`)
    const sourceReferences = new Set([...body.matchAll(/\b(public|private|auth|storage)\.([a-z_][a-z_0-9]*)/gi)]
      .map(([, schema, object]) => `${schema}.${object}`.toLowerCase()))
    const dependsOn = [...new Set([...sourceReferences].map(ref => objectOrigins.get(ref)).filter(Boolean))].sort()
    let result = 'applied'
    try {
      if (name === oldMap) {
        // Preserve the historical file and prove the syntax failure leaves the database unchanged.
        await assert.rejects(db.query(body), { code: '42601' })
        assert.equal((await db.query("select to_regclass('pg_temp._map_v1_audit') as audit")).rows[0].audit, null)
        result = 'excluded-invalid-historical-sql'
      } else if (name === concurrentIndexes) {
        // The checksum pins this specific file of plain, standalone CREATE INDEX commands.
        const statements = body.split(';').filter(statement => statement.trim())
        assert.equal(statements.length, 11)
        for (const statement of statements) await db.query(statement)
      } else {
        await db.query(body)
      }
    } catch (error) {
      throw new Error(`Migration replay failed at ${name}: ${error.message}`, { cause: error })
    }
    const after = await catalog(db)
    if (record) {
      const changed = [...after].filter(([key, value]) => before.get(key) !== value).map(([key]) => key)
      const removed = [...before.keys()].filter(key => !after.has(key))
      for (const key of changed) {
        if (!before.has(key)) objectOrigins.set(key.split('(')[0], name)
      }
      inventory.push({ name, sha256, result, changed, removed, dependsOn })
    }
    before = after
  }
  return before
}

async function seedHistory(db) {
  const { owner, essay, paper, activation } = fixture
  await db.query('begin')
  try {
    await db.query("insert into auth.users(id,email) values($1,'old-writer@example.invalid')", [owner])
    const license = (await db.query(`
      insert into public.license_codes(code_hash,code_prefix,plan,duration_days,max_activations,activation_count,status)
      values('module10-fixture-hash','IELTS-TEST','standard',30,1,1,'exhausted') returning id
    `)).rows[0].id
    await db.query(`
      update public.profiles set display_name='Old Writer',license_status='active',license_expires_at=now()+interval '23 days'
      where id=$1
    `, [owner])
    await db.query(`
      insert into public.license_activations(id,license_id,user_id,email,activated_at,expires_at,last_used_at)
      values($1,$2,$3,'old-writer@example.invalid',now()-interval '5 days',now()+interval '25 days',now()-interval '1 hour')
    `, [activation, license, owner])
    await db.query(`
      insert into public.writing_records(id,user_id,task_type,title,prompt,original_essay,evaluation,record_data)
      values($1,$2,'task1','Old essay','Synthetic Task 1 prompt','Synthetic essay from before the upgrade.',
        '{"overallBand":"6.5","summary":"Historical feedback"}',
        '{"mapSpec":{"dataVersion":"map-v1","features":[{"position":[1,2]}]},"evaluation":{"overallBand":"6.5"}}')
    `, [essay, owner])
    await db.query(`
      insert into public.writing_drafts(id,user_id,task_type,request_id,draft_data)
      values('module10-old-draft',$1,'task1','module10-old-draft','{"essay":"Old draft","task":{"mapSpec":{"dataVersion":"map-v1"}}}')
    `, [owner])
    await db.query(`
      insert into public.past_paper_questions(id,task_type,title,question_text,created_by,status,is_visible)
      values($1,'task2','Old paper','Synthetic historical topic',$2,'published',true)
    `, [paper, owner])
    await db.query(`
      insert into public.stripe_billing_customers(user_id,stripe_account_id,livemode,stripe_customer_id)
      values($1,'acct_module10_fixture',false,'cus_module10_fixture')
    `, [owner])
    await db.query(`
      insert into public.stripe_billing_payments(checkout_session_id,payment_intent_id,stripe_customer_id,user_id,
        stripe_account_id,livemode,amount,currency,paid_at,expires_at)
      values('cs_module10_fixture','pi_module10_fixture','cus_module10_fixture',$1,
        'acct_module10_fixture',false,1999,'cny',now()-interval '2 days',now()+interval '28 days')
    `, [owner])
    await db.query('commit')
  } catch (error) {
    await db.query('rollback')
    throw error
  }
}

async function historicalRows(db) {
  const { owner, essay, paper, activation } = fixture
  return (await db.query(`
    select (select jsonb_build_object('email',email,'name',display_name,'expiresAt',license_expires_at)
      from public.profiles where id=$1) account,
      (select jsonb_build_object('essay',original_essay,'evaluation',evaluation,'data',record_data)
      from public.writing_records where id=$2) essay,
      (select draft_data from public.writing_drafts where user_id=$1 and id='module10-old-draft') draft,
      (select jsonb_build_array(title,question_text,status,is_visible) from public.past_paper_questions where id=$3) paper,
      (select to_jsonb(payment) from public.stripe_billing_payments payment where checkout_session_id='cs_module10_fixture') payment,
      (select to_jsonb(a) from public.license_activations a where id=$4) activation
  `, [owner, essay, paper, activation])).rows[0]
}

async function verifyUpgrade(db, previous) {
  assert.deepEqual(await historicalRows(db), previous, 'Upgrade changed historical product data')
  const access = (await db.query(`
    select activation_source,profile_license_expires_at::text,license_plan
    from public.get_membership_access_state($1)
  `, [fixture.owner])).rows[0]
  assert.equal(access.activation_source, 'membership_migration')
  assert.equal(access.license_plan, 'standard')
  assert.equal(new Date(access.profile_license_expires_at).getTime(), Date.parse(previous.account.expiresAt))
  assert.equal((await db.query('select count(*)::int total from public.membership_invite_codes where user_id=$1',
    [fixture.owner])).rows[0].total, 1)
  const limit = (await db.query("select state from public.ai_quota_limits($1,now())", [fixture.owner])).rows[0]
  assert.equal(limit.state, 'legacy', 'Unfunded historic access must be identified before strict quota rollout')
  assert.equal((await db.query(`
    select count(*)::int total from pg_index
      where indrelid='public.past_paper_questions'::regclass and indisvalid
      and indexrelid::regclass::text in ('idx_past_paper_questions_list_query','idx_past_paper_questions_newest',
        'idx_past_paper_questions_search','idx_past_paper_questions_exam_session')
  `)).rows[0].total, 4)
  const publicRpcs = (await db.query(`
    select has_function_privilege('anon',oid,'EXECUTE') anon,
      has_function_privilege('authenticated',oid,'EXECUTE') authenticated,
      has_function_privilege('service_role',oid,'EXECUTE') service
    from pg_proc where oid='public.get_active_generation_job(uuid)'::regprocedure
  `)).rows[0]
  assert.deepEqual(publicRpcs, { anon: false, authenticated: false, service: true })
}

async function runSqlTests(db) {
  const files = (await readdir(new URL('tests/', source))).filter(name => name.endsWith('.sql')).sort()
  const results = []
  for (const name of files) {
    try {
      await db.query(await sql('tests', name))
      results.push({ name, result: 'pass' })
    } catch (error) {
      await db.query('rollback')
      results.push({ name, result: 'fail', code: error.code, message: error.message })
    }
  }
  return results
}

try {
  if (localAdvisors) {
    const certificate = spawnSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1',
      '-subj', '/CN=localhost', '-keyout', localKey, '-out', localCert], { encoding: 'utf8', timeout: 5000 })
    assert.equal(certificate.status, 0, 'Generating a local PostgreSQL advisor certificate failed')
    await chmod(localKey, 0o600)
  }
  const { version, previous } = await inCluster('original', true, async db => {
    await db.query(await readFile(new URL('module10-replay-fixture.sql', import.meta.url), 'utf8'))
    await db.query('set search_path=public,extensions')
    await replay(db, names.slice(0, cutoff))
    await seedHistory(db)
    const previous = await historicalRows(db)
    assert.ok(Object.values(previous).every(Boolean), 'Incomplete historical fixture')
    return { version: (await db.query('show server_version')).rows[0].server_version, previous }
  })
  const backupStarted = performance.now()
  await cp(join(temporary, 'original'), join(temporary, 'backup'), { recursive: true, errorOnExist: true, force: false })
  const backupMs = Math.round(performance.now() - backupStarted)
  const restoreStarted = performance.now()
  await cp(join(temporary, 'backup'), join(temporary, 'restored'), { recursive: true, errorOnExist: true, force: false })
  const results = await inCluster('restored', false, async (db, newConnection) => {
    assert.deepEqual(await historicalRows(db), previous, 'Backup restored different rows')
    const restoreMs = Math.round(performance.now() - restoreStarted)
    const upgradeStarted = performance.now()
    const upgradedCatalog = await replay(db, names.slice(cutoff))
    await verifyUpgrade(db, previous)
    const upgradeMs = Math.round(performance.now() - upgradeStarted)
    const sqlTests = await runSqlTests(db)
    assert.deepEqual(await historicalRows(db), previous, 'A test modified historical product data')
    let backendAlgorithms
    if (process.argv.includes('--backend-algorithms')) {
      const { verifyBackendMath } = await import('./backend-algorithm-postgres.mjs')
      backendAlgorithms = await verifyBackendMath(db, newConnection)
    }
    let advisorRun
    if (localAdvisors) {
      const result = spawnSync('supabase', [
        'db', 'advisors', '--db-url', 'postgresql://postgres:' + password + '@127.0.0.1:' + port + '/postgres?sslmode=require',
        '--type', 'all', '--level', 'warn', '--fail-on', 'none', '--output', 'json'
      ], { encoding: 'utf8', timeout: 15_000 })
      let findings
      try { findings = JSON.parse(result.stdout) } catch { /* Some CLI versions emit a table. */ }
      advisorRun = { exitCode: result.status, findings: Array.isArray(findings) ? findings.map(finding => ({
        name: finding.name, level: finding.level, schema: finding.metadata?.schema, object: finding.metadata?.name,
        key: finding.cache_key
      })) : null, errorCode: result.error?.code ?? null,
        diagnostic: result.status === 0 ? null : result.stderr?.replaceAll(password, '[local]')
          .trim().split('\n').filter(line => !line.startsWith('Try rerunning')).at(-1) ?? null }
    }
    return { restoreMs, upgradeMs, sqlTests, upgradedCatalog, backendAlgorithms, advisorRun }
  })
  const { upgradedCatalog, ...verification } = results
  const freshStarted = performance.now()
  const freshCatalog = await inCluster('fresh', true, async db => {
    await db.query(await readFile(new URL('module10-replay-fixture.sql', import.meta.url), 'utf8'))
    await db.query('set search_path=public,extensions')
    return replay(db, names, false)
  })
  assert.deepEqual(freshCatalog, upgradedCatalog, 'Fresh and restored catalog definitions differ')
  const evidence = {
    postgres: version, migrationFiles: names.length, applied: names.length - 1,
    preUpgradeFiles: cutoff, upgradeFiles: names.length - cutoff,
    skipped: { name: oldMap, code: '42601' }, duplicateVersions: expectedDuplicates,
    standaloneIndexFile: concurrentIndexes, historyPreserved: Object.keys(previous),
    historicalEntitlementQuota: 'legacy', backupMs, ...verification,
    freshSchemaMatchesUpgrade: true, freshMs: Math.round(performance.now() - freshStarted), inventory,
  }
  console.log(JSON.stringify(evidence, null, 2))
  if (results.sqlTests.some(test => test.result === 'fail')) process.exitCode = 1
} finally {
  await rm(temporary, { recursive: true, force: true })
}
