# AAY Studio

<p align="center">
  <strong>아이디어부터 숏폼 영상 제작까지, 생성 흐름을 하나로 연결한 AI 콘텐츠 스튜디오</strong>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=111" alt="React 19" />
  <img src="https://img.shields.io/badge/TypeScript-6-3178C6?logo=typescript&logoColor=white" alt="TypeScript" />
  <img src="https://img.shields.io/badge/NestJS-11-E0234E?logo=nestjs&logoColor=white" alt="NestJS 11" />
  <img src="https://img.shields.io/badge/Supabase-Auth%20%2B%20PostgreSQL-3FCF8E?logo=supabase&logoColor=white" alt="Supabase" />
  <img src="https://img.shields.io/badge/Google%20Cloud-Run%20%2B%20Tasks-4285F4?logo=googlecloud&logoColor=white" alt="Google Cloud" />
  <img src="https://img.shields.io/badge/Cloudflare-R2-F38020?logo=cloudflare&logoColor=white" alt="Cloudflare R2" />
</p>

AAY Studio는 캐릭터와 세계관을 유지하며 새로운 이야기를 만들거나, 자유로운 아이디어를 장면별 숏폼 영상으로 발전시키는 개인 프로젝트입니다. Gemini 기반 텍스트·이미지 생성과 Veo 기반 장면 영상 생성, 장시간 작업의 비동기 처리, 크레딧 원장, 파일 저장, 최종 영상 조합, YouTube 채널 연결까지 실제 서비스 운영에 필요한 흐름을 구현했습니다.

> 현재 저장소는 프론트엔드와 백엔드를 함께 관리하는 모노레포이며, 비공개 베타 운영을 전제로 구성되어 있습니다.

## Screenshots

화면 설계는 [Figma](https://www.figma.com/design/s1vcVinETNj4YPpZH4z35B/AAY?node-id=0-1)에서 관리합니다.

| 랜딩 | 제작 방식 선택 |
| --- | --- |
| <img src="docs/images/readme/01-landing.png" alt="AAY Studio 랜딩 화면" width="100%" /> | <img src="docs/images/readme/02-create-method.png" alt="템플릿 및 직접 만들기 선택 화면" width="100%" /> |

| 캐릭터 라이브러리 | 영상 라이브러리 |
| --- | --- |
| <img src="docs/images/readme/03-character-library.png" alt="캐릭터 라이브러리 화면" width="100%" /> | <img src="docs/images/readme/04-video-library.png" alt="영상 라이브러리 화면" width="100%" /> |

## 핵심 기능

### AI 콘텐츠 제작

- Gemini 기반 세계관·스토리 초안 생성
- 캐릭터 이미지와 장면 이미지 생성
- R2의 참고 이미지를 불러와 캐릭터 외형을 다음 생성 요청에 전달
- Veo 기반 장면 영상 생성과 작업 상태 조회
- 장면 영상을 순서대로 연결해 최종 MP4 생성

### 브라우저와 분리된 비동기 영상 생성

장시간 실행되는 영상 생성은 요청-응답 안에서 끝내지 않습니다. API는 입력 검증, 크레딧 예약, 작업 생성과 Cloud Tasks 등록까지만 수행하고 즉시 `jobId`를 반환합니다. Worker가 AI 제공자 작업의 시작·상태 확인·결과 저장을 이어서 처리하므로 사용자가 화면을 닫아도 작업은 서버에서 계속됩니다.

- 시작 작업과 상태 확인 작업을 분리한 Cloud Tasks 큐
- 고정 작업 이름을 이용한 중복 시작 방지
- 제공자 작업 상태 폴링과 실패 재시도
- Worker 엔드포인트의 OIDC audience·서비스 계정 검증
- DB에 저장된 상태만 조회하는 프론트엔드 폴링 API

### 크레딧과 AI 비용 통제

- PostgreSQL RPC에서 `available → reserved → consumed/refunded`를 원자적으로 처리
- Idempotency Key로 중복 호출과 이중 차감 방지
- 실제 사용량에 따라 소비 금액을 확정하고 남은 예약분 환불
- 기능·제공자·모델별 사용량과 처리 시간 기록
- 서비스 전체 일간·월간 AI 비용 상한 및 사용자별 영상 생성 제한

### 인증·스토리지·외부 연동

- Supabase Auth 기반 Google 로그인과 보호 라우트
- 비공개 베타 테스터 활성화·비활성화 및 크레딧 조정 CLI
- Cloudflare R2 Signed URL과 `users/{userId}/...` 경로 소유권 검사
- YouTube OAuth 팝업 기반 채널 연결·조회·해제
- OAuth state HMAC 서명과 일회성 nonce 쿠키를 이용한 CSRF 방어
- YouTube 토큰 AES-256-GCM 암호화 저장

## Architecture

```mermaid
flowchart LR
    U["React client"] -->|"Supabase JWT"| API["NestJS API · Cloud Run"]
    U -->|"로그인"| AUTH["Supabase Auth"]
    API --> DB["Supabase PostgreSQL"]
    API -->|"Signed URL / 생성 결과"| R2["Cloudflare R2"]
    API -->|"텍스트 · 이미지"| GEMINI["Gemini API"]
    API -->|"장면 영상 Job 등록"| TASKS["Google Cloud Tasks"]
    TASKS -->|"OIDC 인증"| WORKER["Scene video worker"]
    WORKER -->|"생성 · 상태 확인"| VEO["Veo API"]
    WORKER --> R2
    WORKER --> DB
    API -->|"장면 영상 조회"| DB
    API -->|"concat demuxer"| FFMPEG["FFmpeg"]
    API -->|"OAuth 채널 연결"| YOUTUBE["YouTube API"]
```

### 영상 생성 상태 흐름

```text
요청 → 크레딧 예약 → Job 생성 → Cloud Tasks 등록 → Worker 시작
     → Provider 상태 확인 → R2 저장 → 크레딧 소비 → SUCCEEDED
                              └ 실패 확정 → 크레딧 환불 → FAILED
```

## 구현에서 집중한 지점

1. **긴 작업을 HTTP 수명과 분리** — Cloud Tasks의 재시도와 DB 작업 상태를 결합해 브라우저 세션에 의존하지 않는 생성 흐름을 만들었습니다.

2. **재시도 가능한 결제성 로직** — 예약·소비·환불을 PostgreSQL 함수와 Idempotency Key로 묶어 동일 요청이 다시 들어와도 잔액이 한 번만 변하도록 했습니다.

3. **신뢰 경계별 인증** — 사용자 API는 Supabase JWT, 내부 Worker는 Google OIDC, YouTube 콜백은 서명된 state와 nonce로 각각 검증합니다.

4. **사용자별 파일 격리** — Object Key를 사용자 경로 아래로 제한하고 다운로드·참고 이미지 조회 시 서버에서 소유권을 다시 확인합니다.

5. **비용과 결과의 추적 가능성** — 생성 Job, 크레딧 원장, AI 사용 로그, 생성 자산을 분리해 실패 원인과 실제 비용을 추적할 수 있게 구성했습니다.

## Tech Stack

| 영역 | 기술 |
| --- | --- |
| Frontend | React 19, TypeScript, Vite, React Router, Sass Modules |
| Backend | NestJS 11, TypeScript, Jest |
| Auth / Database | Supabase Auth, PostgreSQL, Row Level Security, RPC |
| AI | Google Gen AI SDK, Gemini text/image models, Veo video model |
| Async processing | Google Cloud Tasks, Cloud Run, OIDC |
| Storage / Media | Cloudflare R2, AWS S3-compatible SDK, FFmpeg |
| Integration | Google OAuth 2.0, YouTube Data API |
| Deployment | Vercel (frontend), Cloud Run container (backend) |

## Repository Structure

```text
aay_studio/
├── src/
│   ├── components/       # 공통 UI와 레이아웃
│   ├── hooks/            # 세션·화면 설정 훅
│   ├── lib/              # Supabase, YouTube, Analytics 클라이언트
│   ├── pages/            # 제작·라이브러리·마이페이지 화면
│   ├── router/           # 라우팅과 인증 가드
│   └── styles/           # 전역 스타일과 디자인 토큰
├── backend/
│   ├── scripts/testers/  # 비공개 베타 운영 CLI
│   └── src/
│       ├── ai/           # 텍스트·이미지 생성, FFmpeg 렌더링
│       ├── tasks/        # Cloud Tasks 등록, OIDC Guard, Worker
│       ├── credits/      # 크레딧 조회·예약·소비·환불
│       ├── storage/      # R2 Signed URL과 Object 처리
│       ├── youtube/      # OAuth, 토큰 암호화, 채널 연결
│       └── auth/         # Supabase JWT 검증
├── supabase/migrations/  # 스키마, RLS, 크레딧 RPC
├── docs/spec/            # 제품·정책·인프라 명세
└── docs/images/readme/   # README용 Figma 화면
```

## Local Development

### Prerequisites

- Node.js 22
- npm
- Supabase 프로젝트
- Google AI API, Cloudflare R2, Google OAuth 자격 증명
- 비동기 영상 생성을 실행하려면 Google Cloud Tasks와 접근 가능한 Worker URL

### Frontend

```bash
cp .env.example .env.local
npm ci
npm run dev
```

`.env.local`에 다음 값을 설정합니다.

```dotenv
VITE_API_BASE_URL=http://localhost:8080
VITE_SUPABASE_URL=...
VITE_SUPABASE_ANON_KEY=...
VITE_GA4_MEASUREMENT_ID=...
```

### Backend

```bash
cd backend
cp .env.example .env
npm ci
npm run start:dev
```

백엔드 환경 변수는 `backend/.env.example`에 기능별로 정리되어 있습니다. Supabase `service_role` 키, AI 키, R2 비밀키, YouTube 토큰 암호화 키는 프론트엔드 환경 변수에 노출하지 않습니다.

### Database

Supabase CLI가 연결된 환경에서 저장소 루트의 마이그레이션을 적용합니다.

```bash
supabase db push
```

## Validation

```bash
# Frontend
npm run lint
npm run build

# Backend
cd backend
npm run lint -- --no-fix
npm test -- --runInBand
npm run build
```

백엔드 단위 테스트는 R2 경로 소유권, Cloud Tasks 등록과 OIDC 검증, Worker 재시도·크레딧 정산, YouTube OAuth state 및 토큰 암호화를 검증합니다.

## Current Scope

- FFmpeg 최종 렌더링은 현재 장면 영상을 재인코딩 없이 순서대로 연결합니다.
- YouTube 연동 범위는 채널 OAuth 연결·조회·해제입니다.
- 결제는 비활성화 가능한 구조이며, 비공개 베타에서는 운영 CLI로 테스터와 크레딧을 관리합니다.
