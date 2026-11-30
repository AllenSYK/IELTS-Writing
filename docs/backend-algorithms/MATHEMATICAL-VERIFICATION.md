# 数学复现与重复执行

Python 标准库实现位于 `research/algorithm_reference`。TypeScript 验收直接导入生产模块，PostgreSQL 验收用现有的冷备还原及完整迁移测试器。随机种子为 20261130。浮点对照绝对容差为 TypeScript `1e-10`、SQL `1e-12`。金额参考采用 Decimal，生产采用 PostgreSQL numeric。

```sh
PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -s research/algorithm_reference -v
node --experimental-strip-types --loader ./tests/alias-loader.mjs tests/audit/backend-algorithm-math.mjs
node tests/audit/module10-migration-replay.mjs /absolute/path/to/embedded-postgres-install --backend-algorithms
npm run ci
npm run migration:check
```

SQL 测试器需要 npm 目录中的 `embedded-postgres@17.12.0-beta.19`，只创建本机回环实例并校验新旧库目录。历史地图脚本原样保留并复现既有 42601。测试器单独跳过该文件，验证历史数据和过渡对象。

应用集成使用统一的回环构建参数。

```sh
NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:47330 \
NEXT_PUBLIC_SUPABASE_ANON_KEY=local-fixture-anon \
SUPABASE_SERVICE_ROLE_KEY=local-fixture-service \
NEXT_TELEMETRY_DISABLED=1 npm run build
node tests/audit/backend-algorithm-api.mjs
node tests/audit/browser-baseline.mjs /tmp/ielts-algorithm-charts docs/refactor-v8/evidence/task1
```

HTTP 测试走实际 Next 路由，Supabase REST 由回环替身提供。SQL 事务、RLS、并发和评分回执来自独立数据库。合成结果描述工程正确性，教学验证需要授权的人工评级和真实时间序列。[机器证据](verification.json)
