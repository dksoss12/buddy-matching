-- =========================================================
-- 요청 수정 기능 : SQL Editor → + (새 창)에 붙여넣고 Run
-- 모집 중이고 지원한 버디가 없을 때만, 본인 요청만 수정 가능
-- =========================================================
create or replace function public.edit_request(
  req_id bigint, p_place text, p_place_etc text, p_help text, p_help_etc text,
  p_date date, p_time time)
returns void language plpgsql security definer set search_path = public as $$
declare r public.requests;
begin
  select * into r from public.requests where id = req_id for update;
  if not found or r.student_id is distinct from auth.uid() then
    raise exception '수정할 권한이 없습니다';
  end if;
  if r.status <> 'open' then
    raise exception '매칭된 요청은 수정할 수 없습니다';
  end if;
  if exists (select 1 from public.applications where request_id = req_id) then
    raise exception '이미 지원한 버디가 있어 수정할 수 없습니다';
  end if;
  if p_date is null or p_time is null then
    raise exception '날짜와 시간은 필수 입력 사항입니다';
  end if;
  update public.requests
     set place = p_place, place_etc = p_place_etc, help_type = p_help, help_etc = p_help_etc,
         req_date = p_date, req_time = p_time
   where id = req_id;
end; $$;

grant execute on function public.edit_request(bigint, text, text, text, text, date, time) to authenticated;
