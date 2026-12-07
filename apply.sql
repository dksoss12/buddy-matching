-- =========================================================
-- 지원할 때 중국어 실력 + 선택 항목 : SQL Editor → + (새 창)에 붙여넣고 Run
-- =========================================================
alter table public.applications
  add column if not exists zh_level text check (zh_level in ('basic', 'daily', 'fluent')),   -- 기초 / 일상 대화 / 능숙
  add column if not exists tags text[] not null default '{}'
    check (tags <@ array['visited', 'experienced', 'free_time', 'first_time']);             -- 미리 정한 항목만
