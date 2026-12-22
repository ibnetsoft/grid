# AIR GRID P01 — Local Mock Controller

이 프로젝트는 OKX 내장 Futures Grid Bot 관리 UI의 격리된 로컬 검증용입니다. 거래 API, 실계좌 키, 주문 엔진, 배포 기능은 없습니다. P01의 사용자는 테스트 계정으로 제한됩니다. 모든 거래 관련 숫자는 Mock 입력 또는 예시 데이터입니다.

## 로컬 실행

```powershell
cd grid
npm ci --legacy-peer-deps
npm run dev
```

브라우저: `http://127.0.0.1:3100` (로컬 전용)

| Mock 계정 | 암호 | 권한 |
|---|---|---|
| demo-a@airgrid.local | demo-only | 사용자 A |
| demo-b@airgrid.local | demo-only | 사용자 B |
| admin@airgrid.local | demo-only | 집계 조회 전용 관리자 |

로컬 서버 프로세스가 종료되면 Mock 봇·명령·세션은 초기화됩니다. 저장된 데이터나 실제 실시간 가격이 아닙니다. 사용자 A와 B 데이터가 분리되고 관리자는 명령을 실행할 수 없습니다. 예시 투자금·레버리지·가격은 권고가 아닙니다.

## 테스트

```powershell
npm run typecheck
npm run lint
npm test
npm run build
# 별도 PowerShell에서 npm run start 실행 후:
node tests/http-check.mjs
# 또는 동일 프로세스에서 서버를 시작하고 HTTP/브라우저 QA 실행 후 종료:
node tests/local-qa.cjs
```

`supabase/schema-p01.sql`은 DB 설계 구현용 SQL이며 hosted 프로젝트에는 적용하지 않았습니다. `tests/rls.test.mjs`는 별도 PGlite PostgreSQL 엔진에서 auth.uid/역할을 재현해 정책과 제약을 검증합니다. 실제 GoTrue/PostgREST E2E와 영속 저장소 연결은 별도 검증 필요.

선택 사항: `.env.local`에 `.env.example`의 로컬 Supabase URL + publishable key를 설정하는 경우 서버측 실제 로컬 Supabase Auth signInWithPassword/getUser 경로를 사용합니다. 원격 URL은 차단되며, 사전에 격리된 로컬 인증 계정을 생성해야 합니다. 설정하지 않으면 Mock 인증만 사용합니다. 실제 API key/secret/passphrase는 입력하지 마세요. Vercel 런타임 및 MOCK 이외 환경은 API 차단합니다. 로컬 전용이므로 cookie는 SameSite=Strict/HttpOnly이며 인터넷에 공개하지 않습니다.

가격 범위/수량 변경, 증거금 조정, Slippage/Trailing, 실시간 거래소 데이터와 MCP Core 연동은 의도적으로 비활성화되어 있습니다. Mock 자체도 실제 그리드 주문을 생성하지 않고 봇의 구성·상태만 모의합니다.

## P01-R1 저장 모드

기존 `npm run dev` 메모리 Mock은 그대로 유지합니다. 다음은 별도의 **파일 영속 PGlite PostgreSQL + Mock 인증** 모드입니다. 실제 Supabase Auth가 아닙니다.

```powershell
$env:AIR_GRID_MODE='MOCK'
$env:AIR_GRID_PERSISTENT_MOCK='1'
$env:AIR_GRID_PG_TEST_NAME='default'
npm run dev
```

프로세스 재시작 후 재로그인하면 봇, 설정, 명령, 감사기록이 보존됩니다. 파일은 프로젝트 `test-results/r1-db/default`에 저장하며 테스트 이름이 다르면 격리됩니다. 쿠키 세션은 보안상 재시작 후 무효화합니다. 사용자의 기존 메모리 Mock test-data를 자동 이전하지 않습니다.

### 실제 로컬 Supabase 모드 (Docker 필요, 미실증)

Supabase CLI로 생성된 `supabase/config.toml`의 project id `air-grid-p01-r1-local`과 전용 API 포트 55431을 다른 프로젝트와 분리합니다. Docker Desktop에서 다른 프로젝트가 실행 중이라면 충돌 여부 확인 후 해당 프로젝트만 시작합니다. `supabase start`는 이 작업 폴더에서만 실행합니다. 원격 link/push 금지. CLI migration 두 개로 생성되는 로컬 DB만 사용합니다.

`AIR_GRID_LOCAL_SUPABASE_URL=http://127.0.0.1:55431`, `AIR_GRID_LOCAL_SUPABASE_PUBLISHABLE_KEY`에는 이 격리 프로젝트에서 생성된 로컬 publishable/anon key만 설정합니다. 운영 키를 사용하지 않습니다. 앱 회원가입은 `@airgrid.local` 이메일·12자 이상 암호에 제한되며 로컬 autoconfirm 구성입니다. 실제 로그인 세션의 JWT는 서버에서 getUser로 검증 후 PostgREST RLS 및 제한된 Mock RPC를 호출합니다. 소스에 service-role key는 넣지 않습니다.

```powershell
node tests/r1-restart.cjs     # PGlite + Mock 인증의 실제 Next 서버 재시작
npm test                     # 기존 8개 + R1 SQL 1개(9개 세부 항목)
node tests/local-qa.cjs       # 기존 HTTP/브라우저 회귀; 별도 포트
# 로컬 Supabase가 정상적으로 시작된 후, 위 로컬 env만 지정하고 실행:
node tests/supabase-local-e2e.mjs
```

현재 패키지 Next.js 14.2.35는 공식 보안 지원 종료 버전입니다. 로컬 전용이며 인터넷에 공개하지 않습니다. 지원 LTS 보안 업데이트와 온라인 최신 의존성 검증 전에는 운영 배포하지 않습니다. 실제 Supabase 연결과 JWT E2E는 Docker가 실행되지 않아 이번 단계에서 완료하지 못했습니다.


## P01-R3 account settings extension
Demo only. No trading API calls. Encrypted credential vault holds unverified Demo credentials, never returned by API. Signup/recovery email requires configured Supabase Redirect URL on the protected Preview branch alias.

## Shared strategy (P01 Mock)
Only the verified controller can publish; members save independent investment and ON/OFF preferences. The shared version is read by all members. Legacy bot records are read-only and legacy mutation RPC permissions revoked. No native OKX calls. Preview QA allowlist remains in effect.

## Member directory (P01 Mock)
Signup collects self-reported name, phone and optional referrer. Only the confirmed strategy controller can read the member directory; indexed user fields only, no credential material. Initial/current balance and cumulative return are null until verified exchange data exists. Preview allowlist and email verification remain enabled.

## Referral organization (P01 Mock)
Reference: ibnetsoft/jmusdt main, docs/ORGANIZATION.md, db/organization.sql, src/components/organization.tsx and organization.css. Referral-only; required code at signup, immutable relationship captured by auth insert trigger, verified members only in downline, admin may inspect confirmed root trees. No placement or compensation. Existing accounts retain independent roots. Mobile fixed navigation and pan/zoom tree. Preview allowlist/email restrictions unchanged.

## Independent member execution (P01 Mock)
Controller can save a full member-specific strategy and start/stop a single member from the directory. Each start records an immutable config, investment, unique run ID, actor and time; common defaults do not amend active runs. One active run per member, replay-safe admin request keys and per-member serialization. Users can still start/stop their own approved strategy and change investment only when stopped. Legacy ON flags without a run are reset to OFF, never fabricated. No OKX requests or starting fill prices. Preview only.
