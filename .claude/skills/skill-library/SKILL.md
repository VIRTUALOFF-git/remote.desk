---
name: skill-library
description: Роутер ECC-поверхностей для VIRTUALOFF Remote. Что применять всегда (DAILY), а что вызывать по ключевым словам (LIBRARY). Читать, когда неясно, какой ECC-агент/skill/command подходит под стек (NestJS/Drizzle/Postgres, React/Vite/Tailwind, C++ ядро, WebRTC, Docker).
metadata:
  type: reference
---

# ECC Skill Library — роутер для VIRTUALOFF Remote

ECC установлен глобально как плагин. Файл фиксирует, какие поверхности относятся к **стеку этого репозитория**.

Стек (план на 13.12.2026): `remote-service` на NestJS + Drizzle + PostgreSQL; веб на React + Vite + Tailwind; ядро соединения на C++ (WebRTC, сборка под Windows, позже macOS/Linux); связь с Service Desk через REST и Kafka; Docker Compose на одном сервере (без k8s, без Redis); ретранслятор TURN. Тесты: Jest в сервисе, Vitest в вебе.

## DAILY — применять без раздумий

**Ревью-агенты:** `typescript-reviewer`, `react-reviewer`, `cpp-reviewer`, `database-reviewer`, `security-reviewer`, `code-reviewer`, `silent-failure-hunter`.

**Workflow-агенты:** `planner`, `architect`, `code-architect`, `code-explorer`, `tdd-guide`, `refactor-cleaner`, `code-simplifier`, `build-error-resolver`, `react-build-resolver`, `cpp-build-resolver`, `doc-updater`, `performance-optimizer`.

**Skills:** `ecc:nestjs-patterns`, `ecc:backend-patterns`, `ecc:api-design`, `ecc:error-handling`, `ecc:react-patterns`, `ecc:react-performance`, `ecc:react-testing`, `ecc:vite-patterns`, `ecc:frontend-patterns`, `ecc:accessibility`, `ecc:postgres-patterns`, `ecc:database-migrations`, `ecc:cpp-coding-standards`, `ecc:cpp-testing`, `ecc:docker-patterns`, `ecc:deployment-patterns`, `ecc:git-workflow`, `ecc:github-ops`, `ecc:coding-standards`, `ecc:tdd-workflow`, `ecc:security-review`.

**Commands:** `/ecc:code-review`, `/ecc:security-scan`, `/ecc:react-review`, `/ecc:react-build`, `/ecc:cpp-review`, `/ecc:cpp-build`, `/ecc:cpp-test`, `/ecc:build-fix`, `/ecc:test-coverage`, `/ecc:plan`, `/ecc:pr`.

## LIBRARY — только по ключевым словам

| Ключевые слова | Поверхности | Почему не DAILY |
| --- | --- | --- |
| e2e, playwright, браузер, smoke | `e2e-runner`, `ecc:e2e-testing`, `ecc:browser-qa`, `ecc:windows-desktop-e2e` | поднять в DAILY, когда появится веб-консоль сеанса |
| kafka, события, интеграция с деском | `ecc:backend-patterns`, `ecc:api-design` | интеграция — шаг 5 плана |
| сеть, NAT, TURN, порты | `ecc:network-troubleshooter`, `ecc:network-config-validation` | при настройке ретранслятора |
| установщик, MSI, подпись | `ecc:generating-python-installer` (только идеи), `ecc:deployment-patterns` | шаг 6 плана |
| kubernetes, redis, prisma, python, go, rust, java, php, flutter, vue | соответствующие поверхности | не используются |

## Как пользоваться

1. Задача в стеке — бери DAILY напрямую.
2. Совпало ключевое слово LIBRARY — вызови именно эту поверхность.
3. Появился новый слой — перенеси поверхность в DAILY и обнови файл.
