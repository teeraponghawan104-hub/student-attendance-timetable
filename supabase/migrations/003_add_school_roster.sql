-- Master school student rosters separated by classroom (shared read for active teachers, admin write)
create table if not exists public.school_roster_students (
  id bigint generated always as identity primary key,
  classroom text not null,
  student_no integer not null check (student_no > 0),
  student_code text not null default '',
  full_name text not null,
  created_at timestamptz not null default now(),
  unique (classroom, student_no)
);

create index if not exists school_roster_students_classroom_idx
  on public.school_roster_students (classroom, student_no);

alter table public.school_roster_students enable row level security;

create policy school_roster_read_active_teachers on public.school_roster_students
  for select
  to authenticated
  using ((select private.is_active_teacher()));

create policy school_roster_admin_write on public.school_roster_students
  for all
  to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));
