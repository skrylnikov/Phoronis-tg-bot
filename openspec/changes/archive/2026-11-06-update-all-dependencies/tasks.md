# Tasks

## 1. Сверка и исходное состояние

- [x] 1.1 Разрешённым способом сверить 25 обновляемых прямых зависимостей, 10 overrides и Bun с опубликованными стабильными релизами; дополнить `design.md` матрицей текущая/целевая версия, источник, дата, peer/engine constraints и миграция. Три прямых пакета Prisma отметить как сохранённые на `7.9.1` по решению пользователя и зафиксировать исходные версии всех `@prisma/*`, включая вложенные копии. Проверка: все 28 прямых пакетов учтены, prerelease исключены, Prisma не включена в список обновления.
- [x] 1.2 На совместимой закреплённой версии Bun зафиксировать baseline `bun run lint`, `bun run typecheck`, `bun run test:unit` и `bun audit`; для integration tests применить существующие миграции к отдельной тестовой PostgreSQL/pgvector. Проверка: в `design.md` записаны результаты и исходные ошибки, подтверждено использование тестовой БД.

## 2. Bun и инструменты разработки

- [x] 2.1 Синхронизировать выбранный стабильный Bun в `packageManager`, Dockerfile и CI, согласовать `engines.bun` и `@types/bun`, обновить требование runtime в README. Проверка: фактическая версия для проверок совпадает с pins, установка выбранным runtime проходит.
- [x] 2.2 Обновить TypeScript, Biome и Vitest, при необходимости адаптировать `tsconfig.json`, `biome.json` с `$schema` и `vitest.config.ts`. Проверка: `bun run lint`, `bun run typecheck` и `bun run test:unit`; integration files по-прежнему исключены из Vitest, новые реальные ошибки записаны и устранены без отключения проверок.

## 3. Драйверы БД и совместимость с сохранённой Prisma

- [x] 3.1 Обновить только `pg` и `pgvector` до версий, совместимых с сохранённой Prisma; адаптировать используемые API драйверов только при необходимости и проверить генерацию клиента Prisma `7.9.1`. Проверка: `bun run db:generate`, `bun run typecheck`, focused db-lifecycle/health/repository tests; `prisma`, `@prisma/client`, `@prisma/adapter-pg` остаются на `7.9.1`, версии остальных `@prisma/*` сохранены, diff схемы и SQL-миграций пуст.
- [x] 3.2 На отдельной PostgreSQL/pgvector выполнить `bun run db:deploy` и `bun run test:integration`, включая repository, queue, vector и privacy paths; дополнить существующий тест при нетривиальной адаптации. Проверка: результаты и точные версии записаны в `design.md`, данные тестов не попадают в production.

## 4. AI и наблюдаемость

- [x] 4.1 Совместно обновить `ai`, provider, Zod, Langfuse и OpenTelemetry; проверить peer ranges, дубликаты SDK и прямые импорты `@langfuse/core`/`@opentelemetry/*`, явно объявить используемые пакеты при необходимости. Адаптировать вызовы и моки без новых wrappers. Проверка: typecheck и focused AI routing, generation, tools, structured output, stream/cancel tests проходят; новые ветки адаптации покрыты существующим набором.
- [x] 4.2 Проверить и при необходимости адаптировать trace integration/processor, instrumentation и существующий smoke script. Проверка: langfuse, trace-data, analytics-instrumentation, privacy и shutdown tests подтверждают sanitization, non-fatal telemetry и отсутствие повторного model/tool execution; в `design.md` отмечено, проводился ли live smoke.

## 5. Telegram, медиа и остальные пакеты

- [x] 5.1 Обновить Grammy, parse-mode, Telegram types и Markdown formatter, адаптировать реальные обращения к API и связанные моки. Проверка: typecheck и focused transport, process-message, Telegram stream, update queue/idempotency, subscription/quota/payment tests проходят.
- [x] 5.2 Обновить `ffmpeg.js`, его типы и `s3mini`; сохранить обработку ограничений, отмены и удаления временных объектов. Проверка: guest, voice-private-persistence, speechkit и telegram-file tests; новая нетривиальная адаптация имеет регрессионную проверку.
- [x] 5.3 Обновить LRU cache, nanoid, node-cron, pino и pino-pretty, адаптировать используемые API только по необходимости. Проверка: typecheck, scheduler, logger, runtime/readiness/shutdown и существующие quota/subscription tests проходят; итоговые версии внесены в матрицу.

## 6. Overrides и полный граф

- [x] 6.1 Пересмотреть каждый override по его родителям и advisory: удалить неиспользуемый/ненужный либо обновить необходимый с подтверждённой совместимостью. Отдельно проверить `undici` и фактические требования HTTP-клиентов. Проверка: `bun why`, diff lockfile и `bun audit`; для каждого сохранённого pin в `design.md` есть причина.
- [x] 6.2 Обновить оставшиеся транзитивные зависимости в рамках совместимости родителей, исключая `prisma` и `@prisma/*`, и проверить полноту матрицы относительно итогового манифеста. Проверка: ни один прямой пакет не пропущен, версии Prisma совпадают с исходными и новые версии Prisma не добавлены, ограничения latest явно перечислены, новые прямые зависимости используются кодом, несовместимость не скрыта overrides.

## 7. Итоговая интеграция

- [x] 7.1 Проверить чистую `bun install --frozen-lockfile` выбранной версией Bun, генерацию сохранённой Prisma `7.9.1` и полный существующий набор `bun run lint`, `bun run typecheck`, `bun run test:unit`, `bun run test:integration` на тестовой БД. Проверка: команды успешны, frozen install не изменяет lockfile, все версии `prisma`/`@prisma/*` сохранены; неуспешная или недоступная проверка не отмечается выполненной.
- [x] 7.2 Собрать production Docker image с реальными omit-флагами и выполнить изолированный smoke загрузки зависимостей, БД и health/readiness с локальными сервисами/заглушками. Проверка: контейнер собирается, использует выбранный Bun и корректно завершается; реальный Telegram consumer и пользовательские side effects не запускаются.
- [x] 7.3 Сопоставить `bun audit` и существующий container scan с baseline, выполнить `openspec validate update-all-dependencies --strict` и зафиксировать итоговые версии, результаты проверок, исключения и порядок отката в `design.md`. Проверка: новые исправимые high/critical findings устранены либо явно разобраны, diff ограничен обновлением зависимостей и необходимыми адаптациями; deployment не выполнялся.
