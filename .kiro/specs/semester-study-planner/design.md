# Design Document — Tensora by GreenTensor

## Overview

Tensora by GreenTensor is an AI-powered semester study planner and sustainability tracker for college students. Students upload their academic calendar and study materials; the platform returns a personalized, exam-mapped study plan, AI-generated study aids (summaries, flashcards, concept maps, viva Q&A banks), mock and practice tests, and a real-time sustainability dashboard that tracks the carbon and water footprint of every AI compute session.

The platform is built on GreenTensor's carbon-efficient AI infrastructure. Sustainability is a first-class product feature: Green Study Mode defers non-urgent AI workloads to low-carbon grid windows, and both students and universities receive detailed ESG reporting. Institutions that meet GreenTensor's carbon efficiency threshold earn the "GreenTensor Certified Campus" designation.

### Design Goals

- **Correctness**: Study plans must be consistent (no topics lost or duplicated across rescheduling). Serialization must be lossless (round-trip property). Confidence scores must converge toward accurate mastery estimates.
- **Performance**: Plan generation ≤ 30 s; dashboard loads ≤ 2 s; test scoring ≤ 5 s.
- **Sustainability**: Every AI call is metered; Green Study Mode is a first-class scheduling concern, not an afterthought.
- **Security**: JWT + SAML 2.0 SSO; passwords stored as salted hashes; student data anonymized in institutional views.
- **Scalability**: Stateless API tier; horizontally scalable worker pool; vector DB sharded by student/institution.

### Branding

Tensora by GreenTensor uses a white, green (`#2E7D32` / `#4CAF50`), and blue (`#1565C0` / `#42A5F5`) color palette with a solid, clean, modern visual design. The "Powered by Carbon-Efficient AI" badge and GreenTensor Certified Campus seal follow the same palette.

---

## Architecture

### High-Level System Diagram

```mermaid
graph TD
    subgraph Client["Client (React SPA)"]
        UI[UI Layer]
    end

    subgraph API["API Gateway (Node.js / Express)"]
        GW[REST + WebSocket Gateway]
        AUTH[Auth Middleware - JWT / SAML]
    end

    subgraph Services["Backend Microservices (Node.js + Python workers)"]
        ING[Ingestion Service]
        RAG[RAG Engine Service]
        ADP[Adaptive Engine Service]
        AID[Study Aid Generator Service]
        TST[Test Engine Service]
        SUS[Sustainability Tracker Service]
        ESG[ESG Aggregation Service]
        SUB[Subscription & Billing Service]
        NOT[Notification Service]
    end

    subgraph Storage["Storage Layer"]
        PG[(PostgreSQL — relational data)]
        VDB[(pgvector — embeddings)]
        S3[(Object Store — raw files)]
        REDIS[(Redis — cache + job queue)]
    end

    subgraph External["External Integrations"]
        OCR[OCR Provider - AWS Textract / Google Vision]
        LLM[LLM Provider - OpenAI / Anthropic]
        EMB[Embedding Provider]
        GRID[Grid Carbon Intensity API - Electricity Maps]
        STRIPE[Stripe Payments]
        CAL[iCalendar Export]
        OFFSET[Carbon Offset Provider API]
        IDP[Institution IdP - SAML 2.0]
    end

    UI --> GW
    GW --> AUTH
    AUTH --> Services
    ING --> OCR
    ING --> S3
    ING --> PG
    ING --> VDB
    RAG --> VDB
    RAG --> LLM
    AID --> LLM
    AID --> VDB
    TST --> LLM
    TST --> PG
    ADP --> PG
    ADP --> REDIS
    SUS --> GRID
    SUS --> PG
    ESG --> PG
    SUB --> STRIPE
    NOT --> PG
    AUTH --> IDP
    Services --> REDIS
```

### Data Flow: Study Session (Happy Path)

```mermaid
sequenceDiagram
    participant S as Student (Browser)
    participant GW as API Gateway
    participant ING as Ingestion Service
    participant RAG as RAG Engine
    participant ADP as Adaptive Engine
    participant SUS as Sustainability Tracker
    participant LLM as LLM Provider

    S->>GW: Upload Academic Calendar + Study Materials
    GW->>ING: Ingest files
    ING->>LLM: OCR / parse (metered)
    ING-->>S: Extracted entries for review
    S->>GW: Confirm / correct entries
    GW->>ADP: Generate Study Plan
    ADP-->>S: Study Plan (≤30s)
    S->>GW: Ask RAG question
    GW->>RAG: Query with student context
    RAG->>LLM: Augmented prompt (metered)
    RAG-->>S: Grounded answer + citation
    SUS->>SUS: Record Carbon_Score + Water_Usage_Score
    SUS-->>S: Sustainability dashboard update
```

### Deployment Architecture

- **Frontend**: React SPA deployed to CDN (Cloudflare / AWS CloudFront).
- **API Gateway**: Node.js/Express, deployed as containerized service (Docker + Kubernetes).
- **Backend Services**: Python workers (FastAPI) for ML-heavy tasks (OCR post-processing, embedding, LLM orchestration); Node.js for CRUD, auth, billing.
- **Database**: PostgreSQL 15 with `pgvector` extension for embeddings (single cluster, schema-per-tenant for institutions).
- **Cache / Queue**: Redis for session cache, job queues (BullMQ), and Green Study Mode deferred task scheduling.
- **Object Storage**: S3-compatible store for raw uploaded files.
- **CI/CD**: GitHub Actions → Docker build → Kubernetes rolling deploy.

---

## Components and Interfaces

### 1. Ingestion Service

Responsible for receiving, parsing, cleaning, and organizing uploaded files.

**Responsibilities**:
- Accept PDF, PPTX, JPEG, PNG, TIFF uploads (≤100 MB per file, ≤500 MB per student per semester).
- Route to appropriate parser: PDF → `pdfplumber`; PPTX → `python-pptx`; images → OCR provider.
- Deduplicate content when multiple files are uploaded for the same subject.
- Serialize extracted content via the Pretty Printer into structured JSON.
- Enqueue embedding jobs for the RAG Engine.

**Key API Endpoints**:

```
POST   /api/v1/ingestion/calendar          Upload academic calendar
POST   /api/v1/ingestion/materials         Upload study material(s)
GET    /api/v1/ingestion/calendar/{id}     Get extracted calendar entries
PUT    /api/v1/ingestion/calendar/{id}     Correct / add calendar entries
GET    /api/v1/ingestion/materials/{id}    Get subject knowledge base outline
DELETE /api/v1/ingestion/materials/{id}    Remove a study material
```

**Internal Interface** (service-to-service):

```typescript
interface IngestionJob {
  jobId: string;
  studentId: string;
  fileType: "pdf" | "pptx" | "jpeg" | "png" | "tiff";
  s3Key: string;
  subjectId: string | null;   // null for calendar uploads
  uploadType: "calendar" | "material";
}

interface IngestionResult {
  jobId: string;
  status: "success" | "partial" | "failed";
  extractedContent: CalendarEntrySet | SubjectKnowledgeBase;
  errorMessage?: string;
}
```

### 2. RAG Engine Service

Answers student questions using their own uploaded materials as the knowledge base.

**Responsibilities**:
- Embed student questions using the same embedding model used during ingestion.
- Retrieve top-k relevant chunks from the student's vector store partition.
- Construct an augmented prompt with retrieved context and call the LLM.
- Return the answer with source document, page/slide citation.
- Meter LLM token usage for sustainability tracking.

**Key API Endpoints**:

```
POST   /api/v1/rag/query                   Submit a question
GET    /api/v1/rag/history/{studentId}     Retrieve Q&A history
```

**Internal Interface**:

```typescript
interface RAGQuery {
  studentId: string;
  subjectId?: string;          // optional scope filter
  question: string;
  sessionId: string;
}

interface RAGResponse {
  answer: string;
  citations: Citation[];
  confidence: number;          // 0–1, model self-reported
  tokensUsed: number;          // for sustainability metering
  foundInMaterials: boolean;
}

interface Citation {
  documentId: string;
  documentName: string;
  pageOrSlide: number;
  excerpt: string;
}
```

### 3. Adaptive Engine Service

Generates and maintains the study plan; adjusts scheduling and question difficulty based on performance.

**Responsibilities**:
- Generate initial Study_Plan from calendar entries and subject knowledge bases.
- Reschedule missed sessions across remaining days before each exam.
- Adjust Practice_Test question difficulty based on Confidence_Scores.
- Enforce the topic-count consistency invariant: total topics before rescheduling = total topics after.
- Alert students when remaining days are insufficient to cover pending topics.

**Key API Endpoints**:

```
POST   /api/v1/plan/generate               Generate study plan
GET    /api/v1/plan/{studentId}            Get current study plan
PUT    /api/v1/plan/{studentId}/complete   Mark session complete
POST   /api/v1/plan/{studentId}/reschedule Trigger rescheduling
GET    /api/v1/plan/{studentId}/alerts     Get insufficiency alerts
```

**Core Algorithm — Study Plan Generation**:

```
Input: CalendarEntrySet C, SubjectKnowledgeBase[] KB, currentDate D
Output: StudyPlan P

For each subject S in KB:
  examDate = earliest exam entry in C for S
  availableDays = workingDays(D, examDate)
  topics = S.topics sorted by dependency order
  sessionsPerDay = ceil(len(topics) / availableDays)
  Assign topics to days, separating theory vs. lab sessions
  Buffer last 2 days before exam for revision

Invariant check: sum(P.sessions[s].topicCount) == sum(KB[s].topicCount) for all s
```

**Core Algorithm — Rescheduling**:

```
Input: StudyPlan P, completedSessionIds[], currentDate D
Output: Updated StudyPlan P'

pendingTopics = P.sessions.filter(not completed).flatMap(topics)
remainingDays = workingDays(D, examDate)
Redistribute pendingTopics evenly across remainingDays
If remainingDays < ceil(len(pendingTopics) / maxTopicsPerDay):
  Emit InsufficientTimeAlert

Invariant check: len(pendingTopics) == sum(P'.sessions.topicCount)
```

### 4. Study Aid Generator Service

Produces summaries, flashcards, concept maps, and viva Q&A banks from subject knowledge bases.

**Responsibilities**:
- Generate per-topic summaries, flashcards, concept maps, and viva question banks (≥10 questions/topic).
- Identify cross-subject concept links.
- Support "simpler explanation" re-generation at lower complexity.
- Enqueue generation jobs; support Green Study Mode deferral.

**Key API Endpoints**:

```
POST   /api/v1/aids/generate               Request aid generation for a subject
GET    /api/v1/aids/{subjectId}/summary    Get topic summaries
GET    /api/v1/aids/{subjectId}/flashcards Get flashcards
GET    /api/v1/aids/{subjectId}/conceptmap Get concept map
GET    /api/v1/aids/{subjectId}/viva       Get viva question bank
GET    /api/v1/aids/cross-subject          Get cross-subject concept links
POST   /api/v1/aids/simplify               Request simpler explanation
```

### 5. Test Engine Service

Generates, administers, and scores Practice Tests and Mock Tests.

**Responsibilities**:
- Generate Practice Tests (5–30 questions) and Mock Tests (30–180 min, full subject coverage).
- Score submissions within 5 seconds; provide per-question explanations.
- Auto-submit Mock Tests when timer expires.
- Feed scores to Adaptive Engine for Confidence_Score updates.
- Generate predicted exam questions after ≥2 Practice Tests per subject.

**Key API Endpoints**:

```
POST   /api/v1/tests/practice              Generate practice test
POST   /api/v1/tests/mock                  Generate mock test
POST   /api/v1/tests/{testId}/submit       Submit answers
GET    /api/v1/tests/{testId}/results      Get scored results
GET    /api/v1/tests/{subjectId}/predicted Get predicted exam questions
```

### 6. Sustainability Tracker Service

Meters, records, and reports carbon and water usage per AI session.

**Responsibilities**:
- Compute Carbon_Score (gCO₂e) and Water_Usage_Score (liters equivalent) per session from token counts, model energy coefficients, and Grid_Carbon_Intensity.
- Poll Grid Carbon Intensity API (Electricity Maps) for the student's region.
- Manage Green Study Mode: defer non-urgent jobs when grid intensity exceeds threshold.
- Award Sustainability Badges.
- Process Carbon Offset purchases via the offset provider API.
- Generate weekly sustainability reports.

**Key API Endpoints**:

```
GET    /api/v1/sustainability/dashboard    Get student sustainability dashboard
GET    /api/v1/sustainability/grid         Get current grid carbon intensity
PUT    /api/v1/sustainability/green-mode   Enable / disable Green Study Mode
GET    /api/v1/sustainability/badges       Get earned badges
POST   /api/v1/sustainability/offset       Initiate carbon offset purchase
GET    /api/v1/sustainability/report/weekly Get weekly report
```

**Carbon Score Formula**:

```
Carbon_Score (gCO₂e) =
  tokensUsed × energyPerToken_kWh × gridCarbonIntensity_gCO2e_per_kWh × PUE_factor

Water_Usage_Score (liters) =
  tokensUsed × energyPerToken_kWh × waterUsageEfficiency_liters_per_kWh
```

Where:
- `energyPerToken_kWh` is a model-specific constant (e.g., ~0.0003 kWh / 1000 tokens for GPT-4-class models).
- `gridCarbonIntensity_gCO2e_per_kWh` is fetched from the Electricity Maps API for the student's region.
- `PUE_factor` is GreenTensor's infrastructure Power Usage Effectiveness (advertised as below industry average).
- `waterUsageEfficiency_liters_per_kWh` reflects GreenTensor's reduced cooling requirements.

### 7. ESG Aggregation Service

Aggregates sustainability metrics at the institutional level.

**Responsibilities**:
- Aggregate Carbon_Scores and Water_Usage_Scores by institution, week, month, semester.
- Anonymize student-level data before exposure to institution admins.
- Evaluate GreenTensor Certified Campus threshold weekly.
- Generate PDF and CSV ESG report exports.

**Key API Endpoints**:

```
GET    /api/v1/esg/dashboard               Get institutional ESG dashboard
GET    /api/v1/esg/report                  Download ESG report (PDF/CSV)
GET    /api/v1/esg/certification           Get certification status
GET    /api/v1/esg/leaderboard             Get anonymized carbon leaderboard
```

### 8. Authentication & Authorization Service

**Responsibilities**:
- Email/password registration with bcrypt-hashed passwords (min 12 chars).
- JWT issuance (access token: 15 min; refresh token: 7 days).
- Account lockout after 5 failed attempts (15-min lockout).
- Password reset via time-limited email link (30-min expiry).
- SAML 2.0 SSO for institutional IdPs.
- Role-based access control: `student`, `institution_admin`, `super_admin`.

**Key API Endpoints**:

```
POST   /api/v1/auth/register               Register new student
POST   /api/v1/auth/login                  Login (email/password)
POST   /api/v1/auth/refresh                Refresh JWT
POST   /api/v1/auth/logout                 Logout (revoke refresh token)
POST   /api/v1/auth/password-reset/request Request password reset
POST   /api/v1/auth/password-reset/confirm Confirm password reset
GET    /api/v1/auth/saml/login             Initiate SAML SSO
POST   /api/v1/auth/saml/callback          SAML assertion callback
DELETE /api/v1/auth/account                Delete account (GDPR)
```

### 9. Subscription & Billing Service

**Responsibilities**:
- Manage monthly ($12–15) and semester (120-day, $49) plans via Stripe.
- Provision institutional bulk licenses (seat management).
- Enforce grace period (7 days) on payment failure.
- Restrict AI features on expiry; retain read-only access for 30 days.
- Provide billing history.

**Key API Endpoints**:

```
POST   /api/v1/billing/subscribe           Subscribe to a plan
POST   /api/v1/billing/cancel              Cancel subscription
GET    /api/v1/billing/history             Get billing history
POST   /api/v1/billing/institution/license Purchase institutional license
PUT    /api/v1/billing/institution/seats   Update seat count
POST   /api/v1/billing/webhook             Stripe webhook handler
```

### 10. Notification Service

Delivers in-app, email, and push notifications for: spaced repetition reminders, exam proximity alerts, Green Study Mode deferrals, badge awards, subscription events.

---

## Data Models

### Student

```sql
CREATE TABLE students (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email           TEXT UNIQUE NOT NULL,
  password_hash   TEXT,                        -- null for SSO-only accounts
  institution_id  UUID REFERENCES institutions(id),
  subscription_id UUID REFERENCES subscriptions(id),
  green_mode      BOOLEAN NOT NULL DEFAULT FALSE,
  region_code     TEXT,                        -- for Grid Carbon Intensity lookup
  onboarding_done BOOLEAN NOT NULL DEFAULT FALSE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at      TIMESTAMPTZ                  -- soft delete; hard delete within 30 days
);
```

### Institution

```sql
CREATE TABLE institutions (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name            TEXT NOT NULL,
  saml_metadata   TEXT,                        -- SAML 2.0 IdP metadata XML
  license_id      UUID REFERENCES licenses(id),
  carbon_leaderboard_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

### Academic Calendar Entry

```sql
CREATE TABLE calendar_entries (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id      UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  subject_name    TEXT NOT NULL,
  entry_type      TEXT NOT NULL CHECK (entry_type IN ('exam','deadline','lab')),
  entry_date      DATE NOT NULL,
  corrected       BOOLEAN NOT NULL DEFAULT FALSE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

**JSON Serialization (Pretty Printer output)**:

```json
{
  "calendarEntrySet": {
    "studentId": "uuid",
    "entries": [
      {
        "id": "uuid",
        "subjectName": "Thermodynamics",
        "entryType": "exam",
        "entryDate": "2025-11-15",
        "corrected": false
      }
    ],
    "serializedAt": "2025-07-01T10:00:00Z",
    "version": "1"
  }
}
```

### Subject Knowledge Base

```sql
CREATE TABLE subjects (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id      UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  name            TEXT NOT NULL,
  total_topics    INTEGER NOT NULL DEFAULT 0,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE topics (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  subject_id      UUID NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  title           TEXT NOT NULL,
  content_chunks  JSONB,                       -- extracted text chunks
  topic_type      TEXT NOT NULL CHECK (topic_type IN ('theory','lab','practical')),
  order_index     INTEGER NOT NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE topic_embeddings (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  topic_id        UUID NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
  chunk_index     INTEGER NOT NULL,
  embedding       vector(1536),                -- pgvector; dimension matches embedding model
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

**JSON Serialization (Pretty Printer output)**:

```json
{
  "subjectKnowledgeBase": {
    "subjectId": "uuid",
    "subjectName": "Thermodynamics",
    "studentId": "uuid",
    "topics": [
      {
        "id": "uuid",
        "title": "First Law of Thermodynamics",
        "topicType": "theory",
        "orderIndex": 0,
        "chunkCount": 4
      }
    ],
    "totalTopics": 12,
    "serializedAt": "2025-07-01T10:00:00Z",
    "version": "1"
  }
}
```

### Study Plan

```sql
CREATE TABLE study_plans (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id      UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  generated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  total_topics    INTEGER NOT NULL,            -- invariant anchor
  version         INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE study_sessions (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  plan_id         UUID NOT NULL REFERENCES study_plans(id) ON DELETE CASCADE,
  subject_id      UUID NOT NULL REFERENCES subjects(id),
  session_date    DATE NOT NULL,
  session_type    TEXT NOT NULL CHECK (session_type IN ('theory','lab','revision')),
  completed       BOOLEAN NOT NULL DEFAULT FALSE,
  completed_at    TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE session_topics (
  session_id      UUID NOT NULL REFERENCES study_sessions(id) ON DELETE CASCADE,
  topic_id        UUID NOT NULL REFERENCES topics(id),
  PRIMARY KEY (session_id, topic_id)
);
```

### Confidence Score & Progress

```sql
CREATE TABLE confidence_scores (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id      UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  topic_id        UUID NOT NULL REFERENCES topics(id),
  score           SMALLINT NOT NULL CHECK (score BETWEEN 0 AND 100),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (student_id, topic_id)
);

CREATE TABLE spaced_repetition_schedule (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id      UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  topic_id        UUID NOT NULL REFERENCES topics(id),
  next_review_at  TIMESTAMPTZ NOT NULL,
  interval_days   SMALLINT NOT NULL DEFAULT 1,
  ease_factor     NUMERIC(4,2) NOT NULL DEFAULT 2.5,  -- SM-2 algorithm
  repetitions     SMALLINT NOT NULL DEFAULT 0,
  UNIQUE (student_id, topic_id)
);
```

### Sustainability Records

```sql
CREATE TABLE sustainability_sessions (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id      UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  session_id      UUID,                        -- study session reference (nullable for ad-hoc AI use)
  features_used   TEXT[] NOT NULL,             -- e.g. ['rag_query','flashcard_gen']
  tokens_used     INTEGER NOT NULL,
  carbon_score    NUMERIC(10,4) NOT NULL,      -- gCO2e
  water_score     NUMERIC(10,4) NOT NULL,      -- liters equivalent
  grid_intensity  NUMERIC(8,4),               -- gCO2e/kWh at time of session
  green_mode      BOOLEAN NOT NULL DEFAULT FALSE,
  recorded_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE sustainability_badges (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id      UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  badge_type      TEXT NOT NULL,               -- 'carbon_conscious_learner', 'green_study_streak', etc.
  semester        TEXT NOT NULL,               -- e.g. '2025-Fall'
  awarded_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (student_id, badge_type, semester)
);

CREATE TABLE carbon_offsets (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id      UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  amount_gco2e    NUMERIC(10,4) NOT NULL,
  cost_usd        NUMERIC(8,2) NOT NULL,
  certificate_ref TEXT NOT NULL,
  provider        TEXT NOT NULL,
  purchased_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

**JSON Serialization (Pretty Printer output)**:

```json
{
  "sustainabilityRecord": {
    "sessionId": "uuid",
    "studentId": "uuid",
    "featuresUsed": ["rag_query", "flashcard_gen"],
    "tokensUsed": 4200,
    "carbonScore": 0.0126,
    "waterScore": 0.0084,
    "gridIntensity": 210.5,
    "greenMode": true,
    "recordedAt": "2025-07-01T10:00:00Z",
    "version": "1"
  }
}
```

### Subscription & License

```sql
CREATE TABLE subscriptions (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id      UUID REFERENCES students(id) ON DELETE CASCADE,
  plan_type       TEXT NOT NULL CHECK (plan_type IN ('monthly','semester')),
  stripe_sub_id   TEXT UNIQUE,
  status          TEXT NOT NULL CHECK (status IN ('active','grace','restricted','cancelled')),
  started_at      TIMESTAMPTZ NOT NULL,
  expires_at      TIMESTAMPTZ NOT NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE licenses (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id  UUID NOT NULL REFERENCES institutions(id),
  seat_count      INTEGER NOT NULL,
  seats_used      INTEGER NOT NULL DEFAULT 0,
  stripe_sub_id   TEXT UNIQUE,
  status          TEXT NOT NULL CHECK (status IN ('active','expired')),
  started_at      TIMESTAMPTZ NOT NULL,
  expires_at      TIMESTAMPTZ NOT NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

### Test & Assessment

```sql
CREATE TABLE tests (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id      UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  subject_id      UUID NOT NULL REFERENCES subjects(id),
  test_type       TEXT NOT NULL CHECK (test_type IN ('practice','mock')),
  duration_mins   SMALLINT,                    -- null for practice tests
  status          TEXT NOT NULL CHECK (status IN ('pending','active','submitted','scored')),
  started_at      TIMESTAMPTZ,
  submitted_at    TIMESTAMPTZ,
  score_pct       NUMERIC(5,2),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE test_questions (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  test_id         UUID NOT NULL REFERENCES tests(id) ON DELETE CASCADE,
  topic_id        UUID NOT NULL REFERENCES topics(id),
  question_text   TEXT NOT NULL,
  options         JSONB,                       -- for MCQ; null for open-ended
  correct_answer  TEXT NOT NULL,
  explanation     TEXT NOT NULL,
  difficulty      SMALLINT NOT NULL CHECK (difficulty BETWEEN 1 AND 5),
  student_answer  TEXT,
  is_correct      BOOLEAN
);
```

---

## New Feature Components

### 11. College & Department Service

Manages the institution/department taxonomy and College_Department_Profile for students and professors.

**Responsibilities**:
- Serve the two-level dropdown: institutions list → departments list filtered by institution.
- Store and update College_Department_Profile for students and professors.
- Filter template and syllabus visibility by profile match.
- Support a minimum of 50 institutions × 20 departments.

**Key API Endpoints**:

```
GET    /api/v1/onboarding/institutions          List all institutions
GET    /api/v1/onboarding/departments           List departments for an institution
PUT    /api/v1/onboarding/profile               Save student/professor College_Department_Profile
GET    /api/v1/onboarding/profile/{userId}      Get current profile
```

**Data Model**:

```sql
CREATE TABLE colleges (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name            TEXT NOT NULL,
  institution_id  UUID NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE departments (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name            TEXT NOT NULL,
  college_id      UUID NOT NULL REFERENCES colleges(id) ON DELETE CASCADE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE college_department_profiles (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         UUID NOT NULL,               -- student or professor id
  user_role       TEXT NOT NULL CHECK (user_role IN ('student','professor')),
  institution_id  UUID NOT NULL REFERENCES institutions(id),
  college_id      UUID NOT NULL REFERENCES colleges(id),
  department_id   UUID NOT NULL REFERENCES departments(id),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, user_role)
);
```

---

### 12. Theory/Practical Toggle Service

Manages per-subject mode state and routes AI aid generation and test generation to the correct content type.

**Responsibilities**:
- Store and serve the Theory_Practical_Toggle state per subject per student.
- On toggle switch, re-route Study Aid Generator and Test Engine to theory or practical content.
- Preserve previously generated content for both modes.
- Expose separate Confidence_Scores per mode per subject.

**Key API Endpoints**:

```
GET    /api/v1/subjects/{subjectId}/mode        Get current toggle mode
PUT    /api/v1/subjects/{subjectId}/mode        Set toggle mode (theory | practical)
GET    /api/v1/subjects/{subjectId}/confidence  Get per-mode confidence scores
```

**Data Model**:

```sql
ALTER TABLE subjects
  ADD COLUMN active_mode TEXT NOT NULL DEFAULT 'theory'
    CHECK (active_mode IN ('theory', 'practical'));

CREATE TABLE subject_mode_confidence (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id      UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  subject_id      UUID NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  mode            TEXT NOT NULL CHECK (mode IN ('theory', 'practical')),
  score           SMALLINT NOT NULL CHECK (score BETWEEN 0 AND 100) DEFAULT 0,
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (student_id, subject_id, mode)
);
```

**Internal Interface**:

```typescript
interface ToggleModeRequest {
  studentId: string;
  subjectId: string;
  mode: "theory" | "practical";
}

interface ToggleModeResponse {
  subjectId: string;
  activeMode: "theory" | "practical";
  theoryConfidence: number;
  practicalConfidence: number;
  updatedAt: string;
}
```

---

### 13. Report Editor Service

Provides the LaTeX and rich-text document editor backend: compilation, template management, AI writing assistance, and PDF export.

**Responsibilities**:
- Compile LaTeX source to PDF using a sandboxed LaTeX engine (e.g., `pdflatex` via Docker container).
- Serve pre-built templates (lab report, research paper, assignment, thesis chapter).
- Apply professor-uploaded Format_Templates when a profile match exists.
- AI writing assistance: structure suggestions and citation formatting (APA, MLA, IEEE, Chicago).
- Real-time collaborative editing via Operational Transformation (OT) or CRDT over WebSocket.
- Serialize document content via Pretty Printer for round-trip safety.

**Key API Endpoints**:

```
POST   /api/v1/editor/documents                Create new document
GET    /api/v1/editor/documents/{docId}        Get document
PUT    /api/v1/editor/documents/{docId}        Save document
DELETE /api/v1/editor/documents/{docId}        Delete document
POST   /api/v1/editor/documents/{docId}/compile Compile LaTeX → PDF
GET    /api/v1/editor/templates                List available templates (built-in + professor)
POST   /api/v1/editor/documents/{docId}/ai-assist Request AI writing assistance
GET    /api/v1/editor/documents/{docId}/export  Export as PDF
```

**Data Model**:

```sql
CREATE TABLE editor_documents (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id        UUID NOT NULL,               -- student id
  title           TEXT NOT NULL,
  content_latex   TEXT NOT NULL DEFAULT '',
  report_type     TEXT NOT NULL CHECK (report_type IN ('lab_report','research_paper','assignment','thesis_chapter','custom')),
  citation_style  TEXT NOT NULL DEFAULT 'apa' CHECK (citation_style IN ('apa','mla','ieee','chicago')),
  template_id     UUID REFERENCES format_templates(id),
  is_collaborative BOOLEAN NOT NULL DEFAULT FALSE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE document_collaborators (
  document_id     UUID NOT NULL REFERENCES editor_documents(id) ON DELETE CASCADE,
  student_id      UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  role            TEXT NOT NULL DEFAULT 'editor' CHECK (role IN ('owner','editor','viewer')),
  joined_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (document_id, student_id)
);
```

**JSON Serialization (Pretty Printer output)**:

```json
{
  "editorDocument": {
    "documentId": "uuid",
    "ownerId": "uuid",
    "title": "Lab Report — Thermodynamics Experiment 3",
    "reportType": "lab_report",
    "citationStyle": "ieee",
    "contentHash": "sha256-abc123",
    "collaboratorCount": 2,
    "serializedAt": "2025-07-01T10:00:00Z",
    "version": "1"
  }
}
```

---

### 14. Jam Board Service

Manages real-time collaborative study sessions: whiteboard, sticky notes, mind maps, shared flashcard decks, and collaborative notes.

**Responsibilities**:
- Create and manage Jam_Board sessions tied to a subject.
- Broadcast real-time edits via WebSocket with ≤500 ms latency.
- Persist all canvas state (whiteboard strokes, sticky notes, mind map nodes, flashcard decks, notes).
- Track per-participant topic coverage and session duration; feed into progress tracker on session end.
- Split Carbon_Score equally among active participants via Sustainability Tracker.
- Send email invitations and manage join link lifecycle.

**Key API Endpoints**:

```
POST   /api/v1/jamboard                        Create Jam Board session
GET    /api/v1/jamboard/{boardId}              Get board state
DELETE /api/v1/jamboard/{boardId}              End / delete session
POST   /api/v1/jamboard/{boardId}/invite       Send email invitation
PUT    /api/v1/jamboard/{boardId}/link         Activate / deactivate join link
WS     /api/v1/jamboard/{boardId}/ws           WebSocket connection for real-time sync
GET    /api/v1/jamboard/{boardId}/participants Get active participants
```

**Data Model**:

```sql
CREATE TABLE jam_boards (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  subject_id      UUID NOT NULL REFERENCES subjects(id),
  creator_id      UUID NOT NULL REFERENCES students(id),
  title           TEXT NOT NULL,
  join_link_token TEXT UNIQUE,
  link_active     BOOLEAN NOT NULL DEFAULT TRUE,
  canvas_state    JSONB NOT NULL DEFAULT '{}',  -- whiteboard strokes, sticky notes, mind map
  notes_content   TEXT NOT NULL DEFAULT '',
  status          TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','ended')),
  started_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  ended_at        TIMESTAMPTZ
);

CREATE TABLE jam_board_participants (
  board_id        UUID NOT NULL REFERENCES jam_boards(id) ON DELETE CASCADE,
  student_id      UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  joined_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  left_at         TIMESTAMPTZ,
  topics_covered  TEXT[] NOT NULL DEFAULT '{}',
  PRIMARY KEY (board_id, student_id)
);

CREATE TABLE jam_board_flashcard_decks (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  board_id        UUID NOT NULL REFERENCES jam_boards(id) ON DELETE CASCADE,
  title           TEXT NOT NULL,
  cards           JSONB NOT NULL DEFAULT '[]',  -- [{front, back}]
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

**WebSocket Message Protocol**:

```typescript
// Client → Server
interface JamBoardEvent {
  type: "stroke" | "sticky_note" | "mind_map_node" | "note_edit" | "cursor_move" | "flashcard_update";
  boardId: string;
  studentId: string;
  payload: object;   // type-specific data
  timestamp: string;
}

// Server → All Clients
interface JamBoardBroadcast {
  type: string;
  studentId: string;   // originator
  payload: object;
  timestamp: string;
}
```

---

### 15. Professor Portal Service

Manages professor accounts, Format_Template uploads, template visibility, and anonymized analytics.

**Responsibilities**:
- Separate professor login role with the same credential security as student accounts.
- Accept Format_Template uploads (PDF, DOCX, .tex) tagged by subject, assignment type, and academic year.
- Propagate template visibility to matching students within 5 minutes of upload.
- Notify students when a template they have used is updated or retired.
- Serve anonymized usage analytics (usage count, average document length) per template.
- Enforce access control: professors cannot read individual student documents without explicit sharing.

**Key API Endpoints**:

```
POST   /api/v1/professor/auth/register         Register professor account
POST   /api/v1/professor/templates             Upload Format_Template
GET    /api/v1/professor/templates             List professor's templates
PUT    /api/v1/professor/templates/{id}        Update template
DELETE /api/v1/professor/templates/{id}        Retire template
GET    /api/v1/professor/templates/{id}/stats  Get anonymized usage stats
```

**Data Model**:

```sql
CREATE TABLE professors (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email           TEXT UNIQUE NOT NULL,
  password_hash   TEXT NOT NULL,
  institution_id  UUID NOT NULL REFERENCES institutions(id),
  college_id      UUID NOT NULL REFERENCES colleges(id),
  department_id   UUID NOT NULL REFERENCES departments(id),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE format_templates (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  professor_id    UUID NOT NULL REFERENCES professors(id) ON DELETE CASCADE,
  institution_id  UUID NOT NULL REFERENCES institutions(id),
  college_id      UUID NOT NULL REFERENCES colleges(id),
  department_id   UUID NOT NULL REFERENCES departments(id),
  subject_name    TEXT NOT NULL,
  assignment_type TEXT NOT NULL CHECK (assignment_type IN ('lab_report','essay','project_report','assignment','thesis_chapter')),
  academic_year   TEXT NOT NULL,               -- e.g. '2025-2026'
  file_format     TEXT NOT NULL CHECK (file_format IN ('pdf','docx','tex')),
  s3_key          TEXT NOT NULL,
  status          TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','retired')),
  version         INTEGER NOT NULL DEFAULT 1,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE template_usage (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  template_id     UUID NOT NULL REFERENCES format_templates(id) ON DELETE CASCADE,
  student_id      UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  document_id     UUID NOT NULL REFERENCES editor_documents(id) ON DELETE CASCADE,
  page_count      SMALLINT,
  first_used_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_used_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (template_id, student_id, document_id)
);
```


---

## Correctness Properties

These are the formal properties the system must satisfy, validated via property-based testing.

### P1 — Study Plan Topic-Count Invariant
For any valid study plan, the total number of topics assigned across all sessions must equal the total number of topics in the subject knowledge base, both before and after any rescheduling operation.

```
∀ plan P, subject S:
  sum(session.topicCount for session in P.sessions where session.subjectId == S.id)
  == S.totalTopics
```

### P2 — Serialization Round-Trip (Pretty Printer)
For all serializable data structures (CalendarEntrySet, SubjectKnowledgeBase, SustainabilityRecord, EditorDocument), serializing then deserializing then re-serializing must produce an identical JSON string.

```
∀ valid data structure D:
  serialize(deserialize(serialize(D))) == serialize(D)
```

### P3 — Confidence Score Monotonic Convergence
A student's Confidence_Score for a topic must not decrease when they answer a question correctly, and must not increase when they answer incorrectly.

```
∀ topic T, test submission R:
  R.isCorrect  → newScore(T) >= oldScore(T)
  !R.isCorrect → newScore(T) <= oldScore(T)
```

### P4 — Carbon Score Non-Negativity
All computed Carbon_Score and Water_Usage_Score values must be non-negative.

```
∀ session S: S.carbonScore >= 0 ∧ S.waterScore >= 0
```

### P5 — Green Study Mode Deferral Safety
When Green Study Mode is active, no non-urgent AI task may be executed during a high-carbon grid window. Urgent tasks (direct student-initiated RAG queries) are exempt.

```
∀ task T where T.priority == 'non-urgent' ∧ greenModeActive:
  T must not execute while gridCarbonIntensity > threshold
```

### P6 — Template Visibility Isolation
A student must only see Format_Templates whose College_Department_Profile exactly matches the student's own profile.

```
∀ template T, student S:
  T visible to S ↔
    T.institutionId == S.institutionId ∧
    T.collegeId == S.collegeId ∧
    T.departmentId == S.departmentId
```

### P7 — Carbon Score Splitting (Jam Board)
The sum of all participant Carbon_Score shares for a Jam Board session must equal the total session Carbon_Score.

```
∀ Jam Board session J with participants P:
  sum(participant.carbonShare for participant in P) == J.totalCarbonScore
```

### P8 — ESG Anonymization
No individual student identifier may appear in any ESG Dashboard response or export.

```
∀ ESG response R: R contains no studentId, email, or name fields
```

---

## UI/UX Design

### Color System

| Token | Hex | Usage |
|-------|-----|-------|
| `green-900` | `#1B5E20` | Primary headings, nav active state |
| `green-700` | `#2E7D32` | Primary buttons, badges |
| `green-500` | `#4CAF50` | Accents, progress bars, icons |
| `green-100` | `#C8E6C9` | Card backgrounds, hover states |
| `blue-900`  | `#0D47A1` | Secondary headings |
| `blue-700`  | `#1565C0` | Links, secondary buttons |
| `blue-400`  | `#42A5F5` | Info chips, highlights |
| `white`     | `#FFFFFF` | Page background, card surfaces |
| `gray-100`  | `#F5F5F5` | Subtle section dividers |
| `gray-700`  | `#616161` | Body text |

### Key Screens

**1. Onboarding Flow**
- Step 1: Email + password registration
- Step 2: College dropdown → Department dropdown (dependent)
- Step 3: Sustainability onboarding screen (carbon comparison, Green Study Mode opt-in)
- Step 4: Upload academic calendar

**2. Dashboard (Home)**
- Semester timeline bar at top (exam dates, today marker)
- Today's study sessions (theory/practical chips per subject)
- Sustainability mini-widget: today's Carbon_Score + grid intensity indicator (green/amber/red dot)
- Quick actions: Upload material, Start practice test, Open Jam Board

**3. Subject View**
- Theory / Practical toggle (pill switch, green = active)
- Tabs: Study Plan | Flashcards | Concept Map | Viva Bank | Practice Test | Mock Test
- Progress ring per mode (theory confidence, practical confidence)

**4. Sustainability Dashboard**
- Carbon_Score card (session / week / semester)
- Water_Usage_Score card
- Carbon comparison statement ("equivalent to driving X km")
- Grid Carbon Intensity gauge (live, color-coded)
- Green Study Mode toggle
- Badges shelf
- Carbon Offset CTA
- Weekly report download

**5. Report Editor**
- Split-pane: LaTeX source (left) | Live PDF preview (right)
- Template picker sidebar (built-in + professor templates, filtered by profile)
- AI Assist panel: structure suggestions, citation formatter
- Collaborators avatars + invite button

**6. Jam Board**
- Full-canvas whiteboard with toolbar (pen, shapes, sticky note, text)
- Mind map panel (collapsible, right side)
- Shared flashcard deck (bottom drawer)
- Collaborative notes (collapsible, left side)
- Participant list with live cursors (colored per participant)
- Carbon split indicator (bottom bar: "This session: X gCO₂e shared among N participants")

**7. Professor Portal**
- Template library (cards: subject, type, year, usage count)
- Upload modal: drag-and-drop, tag fields, preview
- Analytics per template: usage count, avg page count (anonymized)
- Department cohort overview (student count, no individual data)

**8. University ESG Dashboard**
- Aggregate carbon + water charts (week/month/semester toggle)
- GreenTensor Certified Campus progress bar
- Per-subject and per-feature breakdown table
- Export button (PDF / CSV)

---

## Error Handling and Edge Cases

| Scenario | Handling |
|----------|----------|
| OCR fails on handwritten note | Notify student with file name; prompt re-upload or manual entry |
| LLM provider timeout | Retry up to 3 times with exponential backoff; surface error after 3rd failure |
| Grid Carbon Intensity API unavailable | Fall back to regional 24-hour average; log unavailability; do not block Green Study Mode |
| LaTeX compilation error | Return compiler error log to student; highlight offending line in editor |
| Jam Board WebSocket disconnect | Client auto-reconnects with exponential backoff; server holds state for 60 s |
| Mock Test timer expires with no submission | Auto-submit current answers; score partial submission |
| Student uploads duplicate material | Deduplicate at content hash level; notify student that content was merged |
| Professor retires a template mid-document | Student document retains snapshot of template at time of application; student notified |
| Carbon Offset provider API unavailable | Queue purchase request; retry within 1 hour; notify student of delay |
| Subscription payment fails | 7-day grace period; daily email reminders; restrict AI features after grace period |

---

## Security Considerations

- **Authentication**: JWT (15-min access / 7-day refresh) for students; same for professors. SAML 2.0 for institutional SSO.
- **Password storage**: bcrypt with cost factor ≥ 12. No plaintext passwords stored.
- **Account lockout**: 5 consecutive failures → 15-min lockout. Lockout state stored in Redis.
- **Data isolation**: All queries scoped by `student_id` or `institution_id`. No cross-tenant data leakage.
- **File uploads**: Virus scan on all uploaded files before ingestion. File type validated by magic bytes, not extension.
- **LaTeX sandbox**: LaTeX compilation runs in an isolated Docker container with no network access and a 30-second timeout to prevent shell injection.
- **Jam Board access**: Join links are single-use tokens (UUID v4). Deactivated links return 403.
- **Professor document access**: Enforced at API layer — professor endpoints never return student document content without explicit student sharing grant.
- **ESG anonymization**: Student IDs stripped and replaced with salted pseudonyms before aggregation queries.
- **GDPR / data deletion**: Soft delete on account deletion; hard delete of all PII and uploaded files within 30 days via scheduled job.

