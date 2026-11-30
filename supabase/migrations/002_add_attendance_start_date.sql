-- Add configurable attendance start date per teacher
alter table public.teacher_settings
  add column if not exists attendance_start_date date;
