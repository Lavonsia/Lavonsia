create table if not exists public.faculty_reviews (
  id bigint generated always as identity primary key,
  session_id uuid not null references public.sessions(id) on delete cascade,
  reviewer_name text,
  overall_rating integer check (overall_rating >= 1 and overall_rating <= 5),
  overall_comment text,
  message_labels jsonb default '[]'::jsonb,
  data_quality_score integer check (data_quality_score >= 0 and data_quality_score <= 100),
  is_approved_for_training boolean default false,
  created_at timestamptz not null default now()
);

alter table public.faculty_reviews enable row level security;

create policy "Service role full access on faculty_reviews" on public.faculty_reviews for all using (true) with check (true);

create index if not exists idx_faculty_reviews_session_id on public.faculty_reviews(session_id);
