-- Replace 'late' with 'activity' (กิจกรรม) and add 'truant' (โดดเรียน)
alter table public.teacher_settings
  add column if not exists count_activity_as_present boolean not null default true;

alter table public.attendance_records
  drop constraint if exists attendance_records_status_check;

alter table public.attendance_records
  add constraint attendance_records_status_check
  check (status in ('present', 'activity', 'leave', 'absent', 'truant', 'late'));

alter view public.course_student_percentage_view
  rename column late_count to activity_count;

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
  count(*) filter (where ar.status = 'activity') as activity_count,
  count(*) filter (where ar.status = 'leave') as leave_count,
  count(*) filter (where ar.status = 'absent') as absent_count,
  case
    when count(ar.id) = 0 then null
    else round(
      (count(*) filter (where ar.status in ('present', 'activity'))::numeric / count(ar.id)::numeric) * 100,
      2
    )
  end as attendance_pct,
  count(*) filter (where ar.status = 'truant') as truant_count
from public.students s
join public.courses c on c.id = s.course_id
left join public.attendance_records ar on ar.student_id = s.id
group by s.teacher_id, s.course_id, c.code, c.name, c.classroom, s.id, s.student_no, s.student_code, s.full_name;
