create schema if not exists private;

create table public.teacher_accounts (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null unique,
  display_name text not null default '',
  role text not null default 'teacher' check (role in ('admin', 'teacher')),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create or replace function private.is_active_teacher()
returns boolean
language sql
security definer
stable
set search_path = ''
as $$
  select exists (
    select 1 from public.teacher_accounts
    where id = (select auth.uid()) and is_active = true
  );
$$;

create or replace function private.is_admin()
returns boolean
language sql
security definer
stable
set search_path = ''
as $$
  select exists (
    select 1 from public.teacher_accounts
    where id = (select auth.uid()) and role = 'admin' and is_active = true
  );
$$;

revoke execute on function private.is_active_teacher() from public, anon;
grant execute on function private.is_active_teacher() to authenticated;
revoke execute on function private.is_admin() from public, anon;
grant execute on function private.is_admin() to authenticated;

create table public.teacher_settings (
  teacher_id uuid primary key references public.teacher_accounts(id) on delete cascade,
  school_name text not null default 'โรงเรียนมัธยมสาธิต',
  teacher_name text not null default 'ครูผู้สอน',
  semester text not null default '2',
  academic_year text not null default '2569',
  min_attendance_pct numeric(5,2) not null default 80 check (min_attendance_pct >= 0 and min_attendance_pct <= 100),
  count_late_as_present boolean not null default true,
  late_penalty_every integer not null default 0 check (late_penalty_every >= 0),
  count_leave_as_present boolean not null default false,
  lunch_after_period integer not null default 4,
  periods jsonb not null default '[]'::jsonb,
  is_seeded boolean not null default false,
  updated_at timestamptz not null default now()
);

create table public.courses (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references public.teacher_accounts(id) on delete cascade,
  code text not null,
  name text not null,
  classroom text not null,
  room text not null default '',
  created_at timestamptz not null default now()
);
create index courses_teacher_id_idx on public.courses (teacher_id);

create table public.students (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references public.teacher_accounts(id) on delete cascade,
  course_id uuid not null references public.courses(id) on delete cascade,
  student_no integer not null check (student_no > 0),
  student_code text not null default '',
  full_name text not null,
  created_at timestamptz not null default now()
);
create index students_teacher_id_idx on public.students (teacher_id);
create index students_course_id_idx on public.students (course_id, student_no);

create table public.timetable_slots (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references public.teacher_accounts(id) on delete cascade,
  course_id uuid not null references public.courses(id) on delete cascade,
  day_of_week smallint not null check (day_of_week between 1 and 7),
  period_number smallint not null check (period_number between 1 and 12),
  note text not null default '',
  created_at timestamptz not null default now(),
  unique (teacher_id, day_of_week, period_number)
);
create index timetable_slots_teacher_id_idx on public.timetable_slots (teacher_id);
create index timetable_slots_course_id_idx on public.timetable_slots (course_id);

create table public.attendance_sessions (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references public.teacher_accounts(id) on delete cascade,
  course_id uuid not null references public.courses(id) on delete cascade,
  session_date date not null,
  period_number smallint not null check (period_number between 1 and 12),
  topic text not null default '',
  is_retroactive boolean not null default false,
  retro_reason text not null default '',
  updated_at timestamptz not null default now(),
  unique (teacher_id, course_id, session_date, period_number)
);
create index attendance_sessions_teacher_id_idx on public.attendance_sessions (teacher_id);
create index attendance_sessions_course_date_idx on public.attendance_sessions (course_id, session_date, period_number);

create table public.attendance_records (
  id bigint generated always as identity primary key,
  teacher_id uuid not null references public.teacher_accounts(id) on delete cascade,
  session_id uuid not null references public.attendance_sessions(id) on delete cascade,
  student_id uuid not null references public.students(id) on delete cascade,
  status text not null check (status in ('present', 'late', 'leave', 'absent')),
  note text not null default '',
  updated_at timestamptz not null default now(),
  unique (session_id, student_id)
);
create index attendance_records_teacher_id_idx on public.attendance_records (teacher_id);
create index attendance_records_session_id_idx on public.attendance_records (session_id);
create index attendance_records_student_id_idx on public.attendance_records (student_id);

create or replace view public.course_student_percentage_view
with (security_invoker = true) as
select
  s.teacher_id,
  s.course_id,
  c.code as course_code,
  c.name as course_name,
  c.classroom,
  s.id as student_id,
  s.student_no,
  s.student_code,
  s.full_name,
  count(ar.id) as recorded_sessions,
  count(*) filter (where ar.status = 'present') as present_count,
  count(*) filter (where ar.status = 'late') as late_count,
  count(*) filter (where ar.status = 'leave') as leave_count,
  count(*) filter (where ar.status = 'absent') as absent_count,
  case
    when count(ar.id) = 0 then null
    else round(
      (count(*) filter (where ar.status in ('present', 'late'))::numeric / count(ar.id)::numeric) * 100,
      2
    )
  end as attendance_pct
from public.students s
join public.courses c on c.id = s.course_id
left join public.attendance_records ar on ar.student_id = s.id
group by s.teacher_id, s.course_id, c.code, c.name, c.classroom, s.id, s.student_no, s.student_code, s.full_name;

alter table public.teacher_accounts enable row level security;
alter table public.teacher_settings enable row level security;
alter table public.courses enable row level security;
alter table public.students enable row level security;
alter table public.timetable_slots enable row level security;
alter table public.attendance_sessions enable row level security;
alter table public.attendance_records enable row level security;

grant usage on schema public to anon, authenticated;
revoke all on all tables in schema public from anon;
grant select on public.teacher_accounts to authenticated;
grant select, insert, update, delete on
  public.teacher_settings,
  public.courses,
  public.students,
  public.timetable_slots,
  public.attendance_sessions,
  public.attendance_records
to authenticated;
grant usage, select on sequence public.attendance_records_id_seq to authenticated;
grant select on public.course_student_percentage_view to authenticated;

create policy teacher_accounts_select on public.teacher_accounts
  for select to authenticated
  using (id = (select auth.uid()) or (select private.is_admin()));

create policy teacher_settings_select on public.teacher_settings for select to authenticated using (teacher_id = (select auth.uid()) and (select private.is_active_teacher()));
create policy teacher_settings_insert on public.teacher_settings for insert to authenticated with check (teacher_id = (select auth.uid()) and (select private.is_active_teacher()));
create policy teacher_settings_update on public.teacher_settings for update to authenticated using (teacher_id = (select auth.uid()) and (select private.is_active_teacher())) with check (teacher_id = (select auth.uid()) and (select private.is_active_teacher()));
create policy teacher_settings_delete on public.teacher_settings for delete to authenticated using (teacher_id = (select auth.uid()) and (select private.is_active_teacher()));

create policy courses_select on public.courses for select to authenticated using (teacher_id = (select auth.uid()) and (select private.is_active_teacher()));
create policy courses_insert on public.courses for insert to authenticated with check (teacher_id = (select auth.uid()) and (select private.is_active_teacher()));
create policy courses_update on public.courses for update to authenticated using (teacher_id = (select auth.uid()) and (select private.is_active_teacher())) with check (teacher_id = (select auth.uid()) and (select private.is_active_teacher()));
create policy courses_delete on public.courses for delete to authenticated using (teacher_id = (select auth.uid()) and (select private.is_active_teacher()));

create policy students_select on public.students for select to authenticated using (teacher_id = (select auth.uid()) and (select private.is_active_teacher()));
create policy students_insert on public.students for insert to authenticated with check (teacher_id = (select auth.uid()) and (select private.is_active_teacher()));
create policy students_update on public.students for update to authenticated using (teacher_id = (select auth.uid()) and (select private.is_active_teacher())) with check (teacher_id = (select auth.uid()) and (select private.is_active_teacher()));
create policy students_delete on public.students for delete to authenticated using (teacher_id = (select auth.uid()) and (select private.is_active_teacher()));

create policy timetable_slots_select on public.timetable_slots for select to authenticated using (teacher_id = (select auth.uid()) and (select private.is_active_teacher()));
create policy timetable_slots_insert on public.timetable_slots for insert to authenticated with check (teacher_id = (select auth.uid()) and (select private.is_active_teacher()));
create policy timetable_slots_update on public.timetable_slots for update to authenticated using (teacher_id = (select auth.uid()) and (select private.is_active_teacher())) with check (teacher_id = (select auth.uid()) and (select private.is_active_teacher()));
create policy timetable_slots_delete on public.timetable_slots for delete to authenticated using (teacher_id = (select auth.uid()) and (select private.is_active_teacher()));

create policy attendance_sessions_select on public.attendance_sessions for select to authenticated using (teacher_id = (select auth.uid()) and (select private.is_active_teacher()));
create policy attendance_sessions_insert on public.attendance_sessions for insert to authenticated with check (teacher_id = (select auth.uid()) and (select private.is_active_teacher()));
create policy attendance_sessions_update on public.attendance_sessions for update to authenticated using (teacher_id = (select auth.uid()) and (select private.is_active_teacher())) with check (teacher_id = (select auth.uid()) and (select private.is_active_teacher()));
create policy attendance_sessions_delete on public.attendance_sessions for delete to authenticated using (teacher_id = (select auth.uid()) and (select private.is_active_teacher()));

create policy attendance_records_select on public.attendance_records for select to authenticated using (teacher_id = (select auth.uid()) and (select private.is_active_teacher()));
create policy attendance_records_insert on public.attendance_records for insert to authenticated with check (teacher_id = (select auth.uid()) and (select private.is_active_teacher()));
create policy attendance_records_update on public.attendance_records for update to authenticated using (teacher_id = (select auth.uid()) and (select private.is_active_teacher())) with check (teacher_id = (select auth.uid()) and (select private.is_active_teacher()));
create policy attendance_records_delete on public.attendance_records for delete to authenticated using (teacher_id = (select auth.uid()) and (select private.is_active_teacher()));
