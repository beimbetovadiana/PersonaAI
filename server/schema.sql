CREATE EXTENSION IF NOT EXISTS vector;

-- Модуль 1. Оргструктура и доступ
CREATE TABLE IF NOT EXISTS org_units (
  id serial PRIMARY KEY,
  parent_id int REFERENCES org_units(id),
  name text NOT NULL,
  type text NOT NULL CHECK (type IN ('hq','branch','region','department')),
  external_id text UNIQUE
);
CREATE TABLE IF NOT EXISTS users (
  id serial PRIMARY KEY,
  email text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  full_name text NOT NULL,
  role text NOT NULL CHECK (role IN ('hr_director','recruiter','manager','senior_manager','mentor','admin')),
  org_unit_id int NOT NULL REFERENCES org_units(id),
  active boolean NOT NULL DEFAULT true
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash text PRIMARY KEY,
  user_id int NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS settings (key text PRIMARY KEY, value jsonb NOT NULL);

CREATE TABLE IF NOT EXISTS files (
  id serial PRIMARY KEY, name text NOT NULL, mime text NOT NULL, size int NOT NULL,
  storage_key text NOT NULL, created_by int REFERENCES users(id), created_at timestamptz NOT NULL DEFAULT now()
);

-- Модуль 4. Компетенции
CREATE TABLE IF NOT EXISTS competencies (
  id serial PRIMARY KEY, name text NOT NULL UNIQUE, description text NOT NULL DEFAULT '',
  indicators jsonb NOT NULL DEFAULT '[]', scale jsonb NOT NULL DEFAULT '[]',
  version int NOT NULL DEFAULT 1, active boolean NOT NULL DEFAULT true
);
CREATE TABLE IF NOT EXISTS competency_versions (
  competency_id int NOT NULL REFERENCES competencies(id), version int NOT NULL, data jsonb NOT NULL,
  changed_by int REFERENCES users(id), changed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (competency_id, version)
);
-- profile: [{competency_id, weight}]
CREATE TABLE IF NOT EXISTS positions (
  id serial PRIMARY KEY, title text NOT NULL, org_unit_id int REFERENCES org_units(id),
  profile jsonb NOT NULL DEFAULT '[]'
);

-- Модули 5, 6. Должностные инструкции
CREATE TABLE IF NOT EXISTS job_descriptions (
  id serial PRIMARY KEY, position_id int NOT NULL REFERENCES positions(id), title text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('uploaded','generated')), content text NOT NULL,
  analysis jsonb, status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','approved')),
  file_id int REFERENCES files(id), created_by int REFERENCES users(id), approved_by int REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Модуль 2. Заявки и вакансии
CREATE TABLE IF NOT EXISTS requisitions (
  id serial PRIMARY KEY, org_unit_id int NOT NULL REFERENCES org_units(id), position_id int NOT NULL REFERENCES positions(id),
  headcount int NOT NULL DEFAULT 1 CHECK (headcount > 0), justification text NOT NULL, requirements text NOT NULL DEFAULT '', desired_date date,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','pending','approved','rejected')),
  created_by int NOT NULL REFERENCES users(id), created_at timestamptz NOT NULL DEFAULT now(), approved_at timestamptz
);
CREATE TABLE IF NOT EXISTS vacancies (
  id serial PRIMARY KEY, requisition_id int UNIQUE REFERENCES requisitions(id), position_id int NOT NULL REFERENCES positions(id),
  org_unit_id int NOT NULL REFERENCES org_units(id), title text NOT NULL, description text NOT NULL DEFAULT '', requirements text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'approved' CHECK (status IN ('draft','pending','approved','in_progress','paused','closed')),
  profile jsonb NOT NULL DEFAULT '[]', interview_questions jsonb NOT NULL DEFAULT '[]',
  pass_score int NOT NULL DEFAULT 60, headcount int NOT NULL DEFAULT 1, recruiter_id int REFERENCES users(id),
  published boolean NOT NULL DEFAULT false, hh_vacancy_id text, times_opened int NOT NULL DEFAULT 0,
  approved_at timestamptz, opened_at timestamptz, closed_at timestamptz,
  close_reason text CHECK (close_reason IN ('hired','cancelled','frozen')), created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS vacancy_history (
  id serial PRIMARY KEY, vacancy_id int NOT NULL REFERENCES vacancies(id), status text NOT NULL, comment text,
  user_id int REFERENCES users(id), at timestamptz NOT NULL DEFAULT now()
);
-- Единый механизм согласований: заявки и решения о найме
CREATE TABLE IF NOT EXISTS approvals (
  id serial PRIMARY KEY, entity text NOT NULL CHECK (entity IN ('requisition','decision')), entity_id int NOT NULL, step int NOT NULL,
  role text NOT NULL, org_unit_id int NOT NULL REFERENCES org_units(id), created_by int NOT NULL REFERENCES users(id),
  status text NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting','pending','approved','rejected','skipped')),
  comment text, decided_by int REFERENCES users(id), pending_since timestamptz, decided_at timestamptz,
  UNIQUE (entity, entity_id, step)
);

-- Модуль 3. Кандидаты
CREATE TABLE IF NOT EXISTS candidates (
  id serial PRIMARY KEY, full_name text NOT NULL, phone text, email text, birth_date date,
  source text NOT NULL CHECK (source IN ('hh','career_site','referral','internal','manual')),
  resume_text text NOT NULL DEFAULT '', resume_file_id int REFERENCES files(id), external_id text UNIQUE,
  consent_status text NOT NULL DEFAULT 'none' CHECK (consent_status IN ('none','granted','withdrawn')),
  consent_at timestamptz, consent_expires_at timestamptz, language text NOT NULL DEFAULT 'ru',
  merged_into int REFERENCES candidates(id), anonymized_at timestamptz,
  created_by int REFERENCES users(id), created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS candidate_history (
  id serial PRIMARY KEY, candidate_id int NOT NULL REFERENCES candidates(id), event text NOT NULL, data jsonb,
  user_id int REFERENCES users(id), at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS applications (
  id serial PRIMARY KEY, candidate_id int NOT NULL REFERENCES candidates(id), vacancy_id int NOT NULL REFERENCES vacancies(id),
  source text NOT NULL, stage text NOT NULL DEFAULT 'new', stage_since timestamptz NOT NULL DEFAULT now(),
  screening jsonb, report jsonb, pool_suggestion jsonb, created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (candidate_id, vacancy_id)
);
CREATE TABLE IF NOT EXISTS stage_history (
  id serial PRIMARY KEY, application_id int NOT NULL REFERENCES applications(id), stage text NOT NULL,
  entered_at timestamptz NOT NULL DEFAULT now(), left_at timestamptz, user_id int REFERENCES users(id), comment text
);
CREATE INDEX IF NOT EXISTS stage_history_app ON stage_history(application_id);
CREATE TABLE IF NOT EXISTS comments (
  id serial PRIMARY KEY, application_id int NOT NULL REFERENCES applications(id), user_id int NOT NULL REFERENCES users(id),
  text text NOT NULL, at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS portal_tokens (
  token_hash text PRIMARY KEY, application_id int REFERENCES applications(id), employee_id int, expires_at timestamptz NOT NULL
);

-- Модуль 8. Тесты. questions: [{id,type,competency_id,text,options,correct,source}]
CREATE TABLE IF NOT EXISTS tests (
  id serial PRIMARY KEY, vacancy_id int NOT NULL REFERENCES vacancies(id), title text NOT NULL,
  time_limit_min int NOT NULL DEFAULT 30, max_attempts int NOT NULL DEFAULT 1,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','approved')), questions jsonb NOT NULL DEFAULT '[]',
  ai_generated boolean NOT NULL DEFAULT false, created_by int REFERENCES users(id), created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS test_assignments (
  id serial PRIMARY KEY, test_id int NOT NULL REFERENCES tests(id), application_id int NOT NULL REFERENCES applications(id),
  assigned_at timestamptz NOT NULL DEFAULT now(), UNIQUE (test_id, application_id)
);
CREATE TABLE IF NOT EXISTS test_attempts (
  id serial PRIMARY KEY, assignment_id int NOT NULL REFERENCES test_assignments(id), questions jsonb NOT NULL,
  status text NOT NULL DEFAULT 'started' CHECK (status IN ('started','needs_review','done')),
  answers jsonb NOT NULL DEFAULT '{}', grades jsonb NOT NULL DEFAULT '{}', by_competency jsonb NOT NULL DEFAULT '{}',
  total numeric, passed boolean, started_at timestamptz NOT NULL DEFAULT now(), deadline timestamptz NOT NULL, finished_at timestamptz, reviewed_at timestamptz
);

-- Модуль 9. AI-собеседование
CREATE TABLE IF NOT EXISTS ai_interviews (
  id serial PRIMARY KEY, application_id int NOT NULL UNIQUE REFERENCES applications(id),
  status text NOT NULL DEFAULT 'sent' CHECK (status IN ('sent','in_progress','finished')),
  questions jsonb NOT NULL, answers jsonb NOT NULL DEFAULT '[]', result jsonb, created_at timestamptz NOT NULL DEFAULT now(), finished_at timestamptz
);

-- Модуль 10. Оценки. scores: [{competency_id, score, comment}]
CREATE TABLE IF NOT EXISTS evaluations (
  id serial PRIMARY KEY, application_id int NOT NULL REFERENCES applications(id), evaluator_id int NOT NULL REFERENCES users(id),
  side text NOT NULL CHECK (side IN ('hr','manager')), scores jsonb NOT NULL, comment text NOT NULL DEFAULT '',
  recommendation text NOT NULL CHECK (recommendation IN ('hire','reject','reserve','extra')), submitted_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (application_id, side)
);

-- Модуль 11. Решение и оффер
CREATE TABLE IF NOT EXISTS decisions (
  id serial PRIMARY KEY, application_id int NOT NULL REFERENCES applications(id),
  decision text NOT NULL CHECK (decision IN ('hire','reject','reserve','extra')), reason text NOT NULL,
  status text NOT NULL CHECK (status IN ('pending','approved','rejected')), user_id int NOT NULL REFERENCES users(id), at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS offers (
  id serial PRIMARY KEY, application_id int NOT NULL UNIQUE REFERENCES applications(id),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','sent','accepted','declined','processing','started')),
  salary text, start_date date, checklist jsonb NOT NULL DEFAULT '[]', sent_at timestamptz, decided_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);

-- Модуль 12. Кадровый резерв
CREATE TABLE IF NOT EXISTS talent_pool (
  id serial PRIMARY KEY, candidate_id int NOT NULL UNIQUE REFERENCES candidates(id), reason text NOT NULL DEFAULT '',
  positions jsonb NOT NULL DEFAULT '[]', added_by int REFERENCES users(id), added_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL
);

-- Модуль 13. Адаптация
CREATE TABLE IF NOT EXISTS onboarding_templates (
  id serial PRIMARY KEY, name text NOT NULL, position_id int REFERENCES positions(id), org_unit_id int REFERENCES org_units(id),
  items jsonb NOT NULL DEFAULT '[]'
);
CREATE TABLE IF NOT EXISTS employees (
  id serial PRIMARY KEY, candidate_id int REFERENCES candidates(id), application_id int UNIQUE REFERENCES applications(id), full_name text NOT NULL,
  email text, org_unit_id int NOT NULL REFERENCES org_units(id), position_id int NOT NULL REFERENCES positions(id), manager_id int REFERENCES users(id),
  mentor_id int REFERENCES users(id), recruiter_id int REFERENCES users(id), start_date date NOT NULL, probation_end date NOT NULL,
  status text NOT NULL DEFAULT 'probation' CHECK (status IN ('probation','passed','extended','failed')), outcome_reason text, outcome_at timestamptz,
  risk jsonb, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS onboarding_items (
  id serial PRIMARY KEY, employee_id int NOT NULL REFERENCES employees(id),
  kind text NOT NULL CHECK (kind IN ('task','training','checkpoint')), title text NOT NULL, due_date date NOT NULL, done_at timestamptz, notes text
);
CREATE TABLE IF NOT EXISTS surveys (
  id serial PRIMARY KEY, employee_id int NOT NULL REFERENCES employees(id), day int NOT NULL,
  respondent text NOT NULL CHECK (respondent IN ('employee','manager')), due_date date NOT NULL, answers jsonb, comment text, invited_at timestamptz, submitted_at timestamptz,
  UNIQUE (employee_id, day, respondent)
);

-- Модуль 7. База знаний
CREATE TABLE IF NOT EXISTS documents (
  id serial PRIMARY KEY, title text NOT NULL, category text NOT NULL, org_unit_id int REFERENCES org_units(id),
  hr_only boolean NOT NULL DEFAULT false, content text NOT NULL, file_id int REFERENCES files(id),
  created_by int REFERENCES users(id), created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS doc_chunks (
  id serial PRIMARY KEY, document_id int NOT NULL REFERENCES documents(id) ON DELETE CASCADE, idx int NOT NULL, text text NOT NULL, embedding vector(256) NOT NULL
);

-- Модули 14, 15 и журналы
CREATE TABLE IF NOT EXISTS notifications (
  id serial PRIMARY KEY, user_id int NOT NULL REFERENCES users(id), type text NOT NULL, title text NOT NULL, link text,
  dedupe text, read_at timestamptz, at timestamptz NOT NULL DEFAULT now(), UNIQUE (user_id, dedupe)
);
CREATE TABLE IF NOT EXISTS outbox (
  id serial PRIMARY KEY, channel text NOT NULL CHECK (channel IN ('email','hris','lms')), recipient text, subject text NOT NULL, payload jsonb NOT NULL,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','sent','failed')), attempts int NOT NULL DEFAULT 0, error text,
  created_at timestamptz NOT NULL DEFAULT now(), sent_at timestamptz
);
CREATE TABLE IF NOT EXISTS calendar_events (
  id serial PRIMARY KEY, title text NOT NULL, kind text NOT NULL CHECK (kind IN ('interview','meeting','task')), starts_at timestamptz NOT NULL, ends_at timestamptz NOT NULL,
  application_id int REFERENCES applications(id), participants int[] NOT NULL DEFAULT '{}', location text NOT NULL DEFAULT '', created_by int REFERENCES users(id), CHECK (ends_at > starts_at)
);
CREATE TABLE IF NOT EXISTS audit_log (
  id serial PRIMARY KEY, user_id int REFERENCES users(id), action text NOT NULL, entity text NOT NULL, entity_id int, data jsonb, at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS ai_log (
  id serial PRIMARY KEY, operation text NOT NULL, prompt_version text NOT NULL, provider text NOT NULL, model text NOT NULL, input text NOT NULL, output jsonb,
  error text, duration_ms int NOT NULL, input_tokens int, output_tokens int, user_id int REFERENCES users(id), entity text, entity_id int, at timestamptz NOT NULL DEFAULT now()
);
