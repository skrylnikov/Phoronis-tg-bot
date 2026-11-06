# Design

## Context

Мотивация и границы — в `proposal.md`. Снимок репозитория на 6 ноября 2026 года: 22 runtime-зависимости, 6 dev-зависимостей и 10 точных overrides. По решению пользователя обновляются 25 прямых зависимостей, а три пакета Prisma сохраняются на `7.9.1`; версии остальных `@prisma/*` в lockfile также сохраняются. `packageManager`, Dockerfile и CI задают Bun `1.4.0`, локальная команда `bun --version` возвращает `1.3.9`. Текущая локальная версия не является подходящей базой для подтверждения обновлённого runtime.

| Группа | Объявленные версии до обновления |
| --- | --- |
| AI | `ai ^7.0.77`, `@ai-sdk/openai-compatible ^3.0.35`, `zod ^4.4.3` |
| Tracing | `@langfuse/otel ^5.10.1`, `@langfuse/tracing ^5.10.1`, `@langfuse/vercel-ai-sdk 5.10.1`, `@opentelemetry/sdk-node ^0.221.0` |
| База данных | `prisma 7.9.1`, `@prisma/client 7.9.1`, `@prisma/adapter-pg 7.9.1`, `pg 8.23.0`, `pgvector ^0.3.0` |
| Telegram | `grammy ^1.45.1`, `@grammyjs/parse-mode ^2.3.0`, `telegramify-markdown ^1.3.3`; dev: `@grammyjs/types ^4.0.0` |
| Медиа и storage | `ffmpeg.js ^4.2.9003`, `s3mini ^1.0.0`; dev: `@types/ffmpeg.js ^3.1.6` |
| Runtime-утилиты | `lru-cache ^11.5.2`, `nanoid ^6.0.1`, `node-cron ^4.6.0`, `pino ^10.3.1`, `pino-pretty ^13.1.3` |
| Инструменты | `@biomejs/biome 2.5.10`, `@types/bun ^1.4.0`, `typescript ^7.0.2`, `vitest ^4.1.11` |

Overrides: `@grpc/grpc-js 1.14.5`, `@playwright/test 1.50.0`, `deepmerge-ts 8.0.0`, `fast-uri 4.1.4`, `form-data 4.0.6`, `js-yaml 4.3.1`, `langsmith 0.9.0`, `lodash 4.18.1`, `mysql2 3.22.0`, `undici 8.10.2`.

Это значения манифеста, а не доказательство актуальности или фактических версий всех узлов lockfile. Например, lockfile содержит отдельный `@ai-sdk/otel` с зависимостью от другой patch-версии `ai`; совместимость telemetry нужно проверять по реально разрешённому графу. В коде также напрямую импортируются транзитивные `@langfuse/core`, несколько `@opentelemetry/*` и `dotenv/config`.

CI уже выполняет frozen install, миграции, lint, typecheck, Vitest unit tests и Bun integration tests с PostgreSQL/pgvector, затем собирает и сканирует production image. Docker устанавливает production-зависимости с `--omit=dev --omit=optional --omit=peer`; успешной dev-установки недостаточно для подтверждения контейнера.

## Goals / Non-Goals

**Goals:**

- Получить полный, проверяемый список обновлений на дату реализации с совместимым графом зависимостей и воспроизводимым lockfile.
- Адаптировать только затронутые API и конфигурацию, используя существующую архитектуру и тестовые наборы.
- Сохранить пользовательское поведение, данные, границы приватности и обработку ошибок.

**Non-Goals:**

- Новые функции, замена библиотек по предпочтению, новый тестовый framework или автоматизация регулярных обновлений.
- Обновление `prisma`, `@prisma/client`, `@prisma/adapter-pg` и остальных `@prisma/*`, миграция API или схемы Prisma.
- Обновление PostgreSQL/pgvector/TEI images, embedding-модели, GitHub Actions либо удалённых сервисов; deployment и миграция production-данных.
- Принудительный перевод всех транзитивных пакетов на их собственный latest-major вопреки ограничениям родительских библиотек.

## Decisions

### 1. Выбирать стабильные версии на момент реализации

Перед изменением манифеста составить в этом документе матрицу: пакет, версия из манифеста/lockfile, стабильная целевая версия, источник и дата, необходимые адаптации. Охватить все 28 прямых зависимостей, все overrides и Bun, включая пакеты без обновлений. Для трёх прямых пакетов Prisma указать сохранение `7.9.1` по решению пользователя; новую целевую версию для них не искать. Для остальных использовать разрешённые запросы к публичному реестру и официальные release notes; проверить prerelease-маркеры, `engines`, peer ranges и deprecations. Цели и дата разрешённой сверки реестра зафиксированы ниже в Version Review.

Для обновляемых пакетов выбор — последний стабильный релиз, включая major. Если `latest` указывает на prerelease, выбирать последний стабильный опубликованный релиз. Несовместимость с другим latest-пакетом или сохранённой Prisma устраняется без обновления Prisma либо фиксируется как конкретное исключение с причиной и условием снятия. В итоговом отчёте явно указывать исключение Prisma и другие ограничения latest. Пакет без нового релиза сохраняется, deprecated-пакет не заменяется без проверки фактической необходимости.

Обновление только внутри текущих semver-диапазонов не выполняет запрос для пакетов в scope. По [документации Bun](https://bun.com/docs/pm/cli/update) для выхода за диапазоны используется `--latest`. Обновлять явно выбранные пакеты, исключая `prisma` и `@prisma/*`, а не выполнять неограниченный `bun update --latest`; точные pins, overrides и сохранение Prisma дополнительно проверяются по итоговому diff. Lockfile создаётся менеджером пакетов и не редактируется вручную.

### 2. Обновлять совместимые группы, не смешивая диагностику

Сначала выбрать Bun и синхронизировать его pins и минимальную поддерживаемую версию. `@types/bun` выбирать по совместимости с выбранным runtime, без требования совпадения patch-номера. Не обновлять глобальные инструменты пользователя скрытно: проверки выполнять доступным бинарником нужной версии.

Далее обновлять pg/pgvector, AI/tracing, Telegram/медиа/утилиты и dev tooling, проверяя изменения после каждой группы. Финальный lockfile обновляет транзитивные версии в пределах совместимости родителей, исключая версии пакетов `prisma` и `@prisma/*`. Сохранить существующий способ задания версий: точные pins остаются точными, диапазоны — диапазонами.

Prisma CLI, client и adapter сохранить точно на `7.9.1`; остальные `@prisma/*`, включая вложенные копии, сохранить на версиях исходного lockfile. Проверить, что обновление других пакетов не добавило новые версии Prisma. `pg`, `pgvector`, Bun и TypeScript должны оставаться совместимыми с этим стеком; при конфликте ограничить обновление соответствующего пакета и явно записать причину. Общие транзитивные зависимости можно обновлять в пределах совместимости, но без подмены версий Prisma или глобальных overrides для её принудительного обновления. Выполнить `bun run db:generate` неизменённой Prisma как проверку совместимости. Схему, SQL-миграции и сохранённые данные не менять; сгенерированные файлы вручную не исправлять.

AI SDK, openai-compatible provider, Zod, Langfuse и OpenTelemetry проверять одной группой по реальным peer ranges и импортируемым типам. Точки адаптации — `src/ai/ai.ts`, generation, stream, tools, `trace-integration.ts`, `trace-processor.ts`, `src/instrumentation.ts` и smoke script. Сохранять маршрутизацию моделей, reasoning, structured output, tools, отмену и non-fatal tracing. [Официальные migration guides AI SDK](https://ai-sdk.dev/docs/migration-guides) использовать только при соответствующем переходе. Не подавлять несовместимость через `any`, отключение проверок или маскировку ошибки.

Альтернатива — один массовый bump без промежуточной проверки — затрудняет определение причины регрессии. Постоянные compatibility wrappers не нужны: достаточно минимальной адаптации существующих вызовов.

### 3. Каждый override должен иметь причину

Проверить родителей через lockfile/`bun why` и актуальные advisory. Override, больше не влияющий на граф, удалить. Если обновлённый родитель уже получает безопасную версию без override, снять pin и перепроверить граф. Необходимый security override обновлять только с подтверждением совместимости и фиксировать причину его сохранения здесь.

Особое внимание — глобальному `undici` override и runtime requirements зависимостей HTTP-клиента. Сам факт успешной установки не подтверждает совместимость major API. Не добавлять новые глобальные overrides ради сокрытия peer-конфликтов.

Прямые импорты из транзитивных пакетов проверить при чистой установке и production install. Если приложение использует публичный API установленного транзитивного пакета, объявить его прямой зависимостью совместимой версии, чтобы результат не зависел от hoisting; не добавлять неиспользуемые пакеты. Альтернатива — оставить случайную доступность из `node_modules` — делает сборку нестабильной при обновлении родителей.

### 4. Проверять существующие контракты, не добавляя продуктовую спецификацию

Использовать существующие unit/integration tests и OpenSpec как критерии регрессии. Дополнять тест только для фактического нетривиального изменения поведения адаптера или новой ветки совместимости; не зеркалировать версии манифеста отдельными тестами.

Приоритетные наборы: AI routing/generation/tools/stream; tracing и очистка private payload; Prisma repositories, pgvector и lifecycle; Grammy transport, update retry/lease/idempotency; квоты и платежи; voice/S3 cleanup; scheduler, readiness и shutdown. Моки адаптировать под реальный API, сохраняя проверяемые контракты.

Конфигурацию Biome (включая `$schema`), TypeScript и Vitest менять только по необходимости новой версии. Ошибки новых правил исправлять в затронутом коде без массового отключения lint/type safety.

## Risks / Trade-offs

- [Версии меняются после сверки] → цели зафиксированы на дату Version Review; дальнейшие публикации не меняют результаты этой проверки.
- [Несовместимые AI/tracing API или несколько копий SDK] → проверить фактический граф и существующие tests; tracing не должен повторять model/tool execution или экспортировать private payload.
- [Удалённый override возвращает уязвимость] → аудит до/после, проверка родителей и сохранение необходимых security pins; не обещать отсутствие всех CVE по одному сканеру.
- [Docker omit-флаги удаляют нужный peer/optional пакет] → чистая production-установка и container smoke; при подтверждённой необходимости минимально изменить зависимости или флаги.
- [Новый runtime/tooling ломает сборку] → одна версия Bun в проверках и pins, генерация Prisma и полный существующий CI-набор.
- [Новая версия пакета несовместима с Prisma 7.9.1] → сохранить Prisma и выбрать совместимую версию этого пакета с явным исключением; findings самой сохранённой Prisma фиксировать, не устраняя их скрытым обновлением.
- [Моки не обнаружат отличие внешнего API] → отделить локальные/контейнерные проверки от live smoke, явно перечислить недоступные проверки; не запускать настоящего Telegram consumer ради проверки сборки.

## Migration Plan

1. На выбранной версии Bun получить baseline checks, сверить версии и зафиксировать цели/исключения. Использовать отдельную тестовую БД; integration suite пишет данные и не должна обращаться к production.
2. Обновить совместимые группы, адаптировать реальные вызовы и overrides, сгенерировать клиент неизменённой Prisma, проверить сохранение всех версий `prisma`/`@prisma/*`, затем выполнить чистую `bun install --frozen-lockfile` без изменения lockfile.
3. На тестовой PostgreSQL/pgvector применить существующие миграции и выполнить lint, typecheck, unit и integration suites. Собрать production Docker image; проверить генерацию Prisma, загрузку runtime-зависимостей и health/readiness с локальными сервисами или управляемыми заглушками. Проверка не должна регистрировать webhook, опрашивать реальный бот или отправлять пользовательские сообщения.
4. Сопоставить audit и container scan с baseline, записать результаты и исключения. Подготовить изменение к ревью; публикация и production rollout в этот change не входят.
5. Откат — вернуть единым набором манифест, lockfile, runtime pins и адаптации кода либо использовать предыдущий рабочий image. Изменение не требует отката схемы или пользовательских данных.

## Version Review — 2026-11-06

Сверка публичного npm выполнена после проверки списка публичных пакетов; прежнее ограничение запроса разрешено. Источник каждой цели — метаданные npm по ссылке пакета. Prisma исключена по решению пользователя.

| Пакет | Манифест / lock до | Цель | Ограничение / адаптация |
| --- | --- | --- | --- |
| [@ai-sdk/openai-compatible](https://registry.npmjs.org/@ai-sdk/openai-compatible) | `^3.0.35` / `3.0.35` | `3.0.85` | Проверить существующим набором |
| [@grammyjs/parse-mode](https://registry.npmjs.org/@grammyjs/parse-mode) | `^2.3.0` / `2.3.0` | `2.3.0` | Проверить существующим набором |
| [@langfuse/otel](https://registry.npmjs.org/@langfuse/otel) | `^5.10.1` / `5.10.1` | `6.1.1` | Major: миграция по официальному руководству |
| [@langfuse/tracing](https://registry.npmjs.org/@langfuse/tracing) | `^5.10.1` / `5.10.1` | `6.1.1` | Major: миграция по официальному руководству |
| [@langfuse/vercel-ai-sdk](https://registry.npmjs.org/@langfuse/vercel-ai-sdk) | `5.10.1` / `5.10.1` | `6.1.1` | Major: миграция по официальному руководству |
| [@opentelemetry/sdk-node](https://registry.npmjs.org/@opentelemetry/sdk-node) | `^0.221.0` / `0.221.0` | `0.223.0` | Совместимая ветка Langfuse; latest 0.301.0 несовместима |
| [@prisma/adapter-pg](https://registry.npmjs.org/@prisma/adapter-pg) | `7.9.1` / `7.9.1` | `7.9.1` | Сохранить по решению пользователя |
| [@prisma/client](https://registry.npmjs.org/@prisma/client) | `7.9.1` / `7.9.1` | `7.9.1` | Сохранить по решению пользователя |
| [ai](https://registry.npmjs.org/ai) | `^7.0.77` / `7.0.77` | `7.0.163` | Проверить существующим набором |
| [ffmpeg.js](https://registry.npmjs.org/ffmpeg.js) | `^4.2.9003` / `4.2.9003` | `4.2.9003` | Проверить существующим набором |
| [grammy](https://registry.npmjs.org/grammy) | `^1.45.1` / `1.45.1` | `1.46.0` | Проверить существующим набором |
| [lru-cache](https://registry.npmjs.org/lru-cache) | `^11.5.2` / `11.5.2` | `11.5.3` | Проверить существующим набором |
| [nanoid](https://registry.npmjs.org/nanoid) | `^6.0.1` / `6.0.1` | `6.0.2` | Проверить существующим набором |
| [node-cron](https://registry.npmjs.org/node-cron) | `^4.6.0` / `4.6.0` | `4.6.0` | Проверить существующим набором |
| [pg](https://registry.npmjs.org/pg) | `8.23.0` / `8.23.0` | `8.23.1` | Проверить существующим набором |
| [pgvector](https://registry.npmjs.org/pgvector) | `^0.3.0` / `0.3.0` | `0.3.1` | Проверить существующим набором |
| [pino](https://registry.npmjs.org/pino) | `^10.3.1` / `10.3.1` | `10.4.0` | Проверить существующим набором |
| [pino-pretty](https://registry.npmjs.org/pino-pretty) | `^13.1.3` / `13.1.3` | `13.2.0` | Проверить существующим набором |
| [prisma](https://registry.npmjs.org/prisma) | `7.9.1` / `7.9.1` | `7.9.1` | Сохранить по решению пользователя |
| [s3mini](https://registry.npmjs.org/s3mini) | `^1.0.0` / `1.0.0` | `1.0.3` | Проверить существующим набором |
| [telegramify-markdown](https://registry.npmjs.org/telegramify-markdown) | `^1.3.3` / `1.3.3` | `1.3.3` | Проверить существующим набором |
| [zod](https://registry.npmjs.org/zod) | `^4.4.3` / `4.4.3` | `4.6.7` | Проверить существующим набором |
| [@biomejs/biome](https://registry.npmjs.org/@biomejs/biome) | `2.5.10` / `2.5.10` | `2.6.5` | Проверить существующим набором |
| [@grammyjs/types](https://registry.npmjs.org/@grammyjs/types) | `^4.0.0` / `4.0.0` | `5.0.0` | Major: миграция по официальному руководству |
| [@types/bun](https://registry.npmjs.org/@types/bun) | `^1.4.0` / `1.4.0` | `1.4.4` | Проверить существующим набором |
| [@types/ffmpeg.js](https://registry.npmjs.org/@types/ffmpeg.js) | `^3.1.6` / `3.1.6` | `3.1.6` | Проверить существующим набором |
| [typescript](https://registry.npmjs.org/typescript) | `^7.0.2` / `7.0.2` | `7.0.2` | Проверить существующим набором |
| [vitest](https://registry.npmjs.org/vitest) | `^4.1.11` / `4.1.11` | `5.1.0` | Major: миграция по официальному руководству |
| [Bun](https://bun.com/blog/bun-v1.4.4) | pins `1.4.0`, локально `1.3.9` | `1.4.4` | Временный официальный бинарник, integrity проверена; глобальная установка не меняется |

### Overrides Review

| Override | До | Latest в npm | Итоговое решение |
| --- | --- | --- | --- |
| [@grpc/grpc-js](https://registry.npmjs.org/@grpc/grpc-js) | `1.14.5` | `1.14.7` | Удалён; совместимая версия родителя прошла audit |
| [@playwright/test](https://registry.npmjs.org/@playwright/test) | `1.50.0` | `1.65.0` | Удалён: не используется графом |
| [deepmerge-ts](https://registry.npmjs.org/deepmerge-ts) | `8.0.0` | `8.0.2` | Сохранить security override 8.0.2: Prisma фиксирует уязвимую 7.1.5 (GHSA-ggr8-5vv4-36mx) |
| [fast-uri](https://registry.npmjs.org/fast-uri) | `4.1.4` | `4.2.3` | Удалён; совместимая версия родителя прошла audit |
| [form-data](https://registry.npmjs.org/form-data) | `4.0.6` | `4.0.6` | Удалён: не используется графом |
| [js-yaml](https://registry.npmjs.org/js-yaml) | `4.3.1` | `5.5.0` | Удалён: не используется графом |
| [langsmith](https://registry.npmjs.org/langsmith) | `0.9.0` | `0.11.8` | Удалён: не используется графом |
| [lodash](https://registry.npmjs.org/lodash) | `4.18.1` | `4.18.1` | Удалён; совместимая версия родителя прошла audit |
| [mysql2](https://registry.npmjs.org/mysql2) | `3.22.0` | `3.24.6` | Сохранить security override 3.24.6: Prisma фиксирует уязвимую 3.15.3 (GHSA-rgwj-5xj2-c3m3) |
| [undici](https://registry.npmjs.org/undici) | `8.10.2` | `8.12.4` | Удалён; совместимая версия родителя прошла audit |

### Compatibility Constraints

- Langfuse server health: `OK`, версия `4.76.0` (read-only запрос без ключей). SDK v6 требует server >=4.59.0; обновление сервера не нужно. [Миграция v5 → v6](https://langfuse.com/docs/observability/sdk/upgrade-path/js-v5-to-v6): убрать `setTraceIO`, проверить JSON metadata и gzip exporter.
- Langfuse 6.1.1 требует OpenTelemetry core/trace 2.x и OTLP exporter `<0.300.0`; выбирается sdk-node `0.223.0`, resources/trace-base `2.12.0`, API `1.9.1`. Новая ветка sdk-node `0.301.0` использует core 3.x и API 1.10; не форсировать несовместимые peers.
- Объявить уже используемые напрямую `@langfuse/core`, `@opentelemetry/api`, `@opentelemetry/resources`, `@opentelemetry/sdk-trace` и `dotenv` с совместимыми версиями. Type-import переведён на `sdk-trace`; deprecated `sdk-trace-base` остаётся транзитивным peer Langfuse/NodeSDK. Миграция на OTel 3.x отложена до поддержки Langfuse.
- [Vitest 5 migration](https://main.vitest.dev/guide/migration/): Node >=22.12, Vite >=6.4; новый default clearMocks и hoisted mocks проверить существующим набором. Локальный Node `26.13.0`.
- Исходные 18 разрешений `prisma`/`@prisma/*`, включая вложенные копии, сохранены для сравнения перед и после обновления.

### Baseline Checks

- Bun `1.4.4`: lint и typecheck успешны, Vitest `4.1.11`: 73 файла, 392 теста успешны.
- Baseline npm audit обнаружил findings у `@vitest/mocker`, `fast-copy`, `fast-uri`, `mysql2`, `source-map-js`, `undici`, `vite`, `zod`, включая high. Исправления проверяются итоговым audit; тексты пользовательских данных в реестр не отправлялись.

- Baseline БД: существующие миграции успешно применены к одноразовой PostgreSQL/pgvector 0.8.2/PG18 без volume; integration suite: 32 pass, 1 skip (decision journal требует отдельную БД `phoronis_jev_test`, будет проверен отдельно).
- Bun pins, минимальный runtime и README обновлены до 1.4.4; установка и генерация Prisma 7.9.1 успешны. Для Vitest 5 в CI добавлена установка Node 26 через официальный setup-node; остальные Actions не обновляются.

- Tooling: Biome 2.6.5, types Bun 1.4.4, Vitest 5.1.0 установлены; lint/typecheck и 392 unit-теста успешны. Новый Markdown/YAML formatter выключен для сохранения прежнего охвата; две рекомендации Math.max для Date подавлены точечно, т.к. меняли бы тип результата.

- Драйверы `pg 8.23.1`, `pgvector 0.3.1`: генерация Prisma, typecheck и 20 focused unit tests успешны; все 18 Prisma resolutions сохранены. Integration suite: 32 pass, guarded decision journal отдельно на `phoronis_jev_test`: 1 pass, итого все 33 сценария выполнены. Схема и миграции не менялись.

- AI/tracing: установлены AI 7.0.163, provider 3.0.85, Zod 4.6.7, Langfuse 6.1.1 и совместимая ветка OTel. Прямой type-import переведён с deprecated `sdk-trace-base` на уже установленный `sdk-trace 2.12.0`. Удалён `setTraceIO`; custom metadata кодируется JSON v6, лимит propagated metadata проверяет JSON-длину.
- Native privacy guards нового AI SDK скрывают output в telemetry events. Технический статус structured tool-error определяется в application callback до redaction; приватный payload не сохраняется. Полный unit suite: 393 pass; typecheck успешен; локальный synthetic smoke: 75 spans / 21 generation / 9 exported tools, private exclusion, outage isolation и SIGTERM flush успешны. Live provider generation и экспорт на настоящий Langfuse не запускались.

### Additional Direct Imports

| Пакет | Lock до | Цель / установлен | Причина |
| --- | --- | --- | --- |
| `@langfuse/core` | `5.10.1` | `6.1.1` | Прямой import configureGlobalLogger |
| `@opentelemetry/api` | `1.9.1` | `1.9.1` | Прямые imports, диапазон `~1.9.1` исключает несовместимую API 1.10 |
| `@opentelemetry/resources` | `2.10.0` | `2.12.0` | Прямой import resourceFromAttributes, совместимая ветка OTel |
| `@opentelemetry/sdk-trace` | `2.10.0` | `2.12.0` | Публичные типы вместо deprecated sdk-trace-base |
| `dotenv` | `17.4.2` | `18.0.9` | Прямой import из prisma.config.ts |

- Остальные группы: Grammy 1.46.0 / Telegram types 5.0.0, S3mini 1.0.3, LRU 11.5.3, nanoid 6.0.2, Pino 10.4.0 / pretty 13.2.0 установлены. ffmpeg.js, его типы, parse-mode, Markdown formatter, node-cron и TypeScript уже соответствуют latest; замен не потребовалось.
- [Telegram Bot API 10.3](https://core.telegram.org/bots/api-changelog#august-24-2026): для ephemeral sendMessage `receiver_user_id` перенесён в `ephemeral_message_parameters`; оба вызова и fixtures/tests обновлены без изменения получателя или fallback.
- Транзитивные пакеты обновлены через Bun в допустимых диапазонах с исключением Prisma. AI SDK больше не дублируется: `ai 7.0.163`, `@ai-sdk/otel 1.0.163`; OTel API/core также имеют одну версию.
- 8 ненужных overrides удалены. Сохранены только deepmerge-ts 8.0.2 и mysql2 3.24.6: без них закреплённая Prisma возвращает high/moderate findings. Итоговый `bun audit --json`: `{}`, findings отсутствуют.
- Полный unit suite после остальных обновлений: 73 файла, 393 pass; lint и typecheck успешны. Проверки covers Telegram ephemeral/stream/updates, квоты/платежи, media/S3 cleanup, scheduler/logger/readiness/shutdown. Чистая dev frozen-install в отдельном каталоге без `.env` успешна, Prisma 7.9.1 сгенерирована, hash lockfile не изменился.
- Bun заблокировал необязательный postinstall `protobufjs`; доверие не расширялось. Unit tests и synthetic tracing не требуют его выполнения.

### Final Integration Checks

- После всех обновлений: lint/typecheck успешны; unit: 393 pass; PostgreSQL integration: 32 pass и guarded decision journal отдельно: 1 pass. Все 28 существующих миграций применены только к одноразовым тестовым БД.
- Чистая dev-установка frozen lockfile и генерация Prisma успешны; hash lockfile сохранён. Production image на `oven/bun:1.4.4-alpine` собран с существующими omit-флагами, production install и генерация Prisma успешны.
- Smoke внутри финального Linux arm64 production image: runtime imports AI, Telegram, voice/S3, scheduler и instrumentation успешны; реальная временная PostgreSQL/pgvector доступна; local mock TEI используется только для health. `/healthz` = 200, `/readyz` = 200, после beginShutdown `/readyz` = 503. Telegram consumer, scheduler и настоящий tracing exporter не запускались, реальные ключи в контейнер не передавались.
- Схема, SQL-миграции и сгенерированные Prisma-файлы не имеют diff; все 18 разрешений Prisma совпадают с исходными. Deployment не выполнялся.

### Security Scan and Completion

| Проверка | Baseline | После обновления |
| --- | --- | --- |
| npm audit | Findings в 8 пакетах, включая high | `{}` — findings отсутствуют |
| Trivy production image, HIGH/CRITICAL, ignore-unfixed | 4 HIGH в undici 8.10.2 | 0 HIGH/CRITICAL с доступным исправлением |

Trivy использовал одну vulnerability DB для обоих image, scanner `aquasec/trivy@sha256:8f6bb947dbc528902e11f2f5be52f7b519f6a39d5d148f41166f2040499768fb`; анализировались локальные tar без Docker socket, исходники и секреты никуда не загружались. Baseline image построен из Git HEAD на Bun 1.4.0; финальный — из рабочего дерева на Bun 1.4.4. Локальные JSON-отчёты: `/tmp/phoronis-trivy/baseline.json`, `/tmp/phoronis-trivy/final.json`. Результат scan ограничен указанными severity и ignore-unfixed, не является утверждением об отсутствии всех возможных CVE.

Итог: все задачи выполнены. Prisma CLI/client/adapter остаются `7.9.1`, все 18 разрешений Prisma сохранены. OpenTelemetry ограничена совместимостью актуального Langfuse: sdk-node `0.223.0`, core/resources/trace `2.12.0`, API `1.9.1`. Остальные исходные прямые зависимости соответствуют stable latest на дату сверки. Сохранены только 2 обоснованных security overrides.

Откат: вернуть единым набором package.json, bun.lock, Docker/CI pins и адаптации SDK, выполнить frozen install старой версией Bun либо использовать предыдущий image. Схема и данные не требуют отката. Production deployment, реальные Telegram/RouterAI запросы, S3 и отправка новых traces в настоящий Langfuse не выполнялись; server health/version проверены read-only, остальные внешние взаимодействия покрыты mocks и synthetic smoke.
