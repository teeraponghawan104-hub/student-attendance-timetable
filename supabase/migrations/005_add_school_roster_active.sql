-- Support marking graduated/withdrawn students inactive in master school roster
alter table public.school_roster_students
  add column if not exists is_active boolean not null default true;

create index if not exists school_roster_students_active_classroom_idx
  on public.school_roster_students (classroom, student_no)
  where is_active = true;
