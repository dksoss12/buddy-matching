-- =========================================================
-- 회원 탈퇴 : SQL Editor → + (새 창)에 붙여넣고 Run
-- 진행 중인 매칭이 있으면 탈퇴 불가 / 지난 요청은 작성자 정보 없이 통계로만 남김
-- =========================================================

-- 계정이 지워지면 요청 기록은 지우지 않고 작성자·버디 칸만 비우도록
alter table public.requests drop constraint if exists requests_student_id_fkey;
alter table public.requests add constraint requests_student_id_fkey
  foreign key (student_id) references public.profiles(id) on delete set null;
alter table public.requests drop constraint if exists requests_buddy_id_fkey;
alter table public.requests add constraint requests_buddy_id_fkey
  foreign key (buddy_id) references public.profiles(id) on delete set null;

create or replace function public.delete_my_account()
returns void language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid();
begin
  if uid is null then
    raise exception '로그인이 필요합니다';
  end if;
  -- 약속 시간이 아직 안 지난 매칭이 있으면 탈퇴 불가
  if exists (select 1 from public.requests
             where status = 'matched' and (student_id = uid or buddy_id = uid)
               and (req_date + req_time) > (now() at time zone 'Asia/Seoul')) then
    raise exception 'ACTIVE_MATCH';
  end if;
  -- 아직 모집 중인 내 요청은 삭제 (지원 기록도 함께 삭제됨)
  delete from public.requests
   where student_id = uid and status = 'open'
     and (req_date + req_time) > (now() at time zone 'Asia/Seoul');
  -- 계정 삭제 → 프로필·지원·취소·알림 기록 삭제, 지난 요청은 작성자 정보만 비워짐
  delete from auth.users where id = uid;
end; $$;

grant execute on function public.delete_my_account() to authenticated;
