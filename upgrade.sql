-- =========================================================
-- 취소·재모집 / 매칭 전 삭제 / 작성자 정보 정리 추가
-- SQL Editor → + (새 창) 에 전체 붙여넣고 Run
-- =========================================================

-- 1) 기록에서 작성자 정보를 지울 수 있도록
alter table public.requests alter column student_id drop not null;

-- 2) 취소 기록 (상대방에게 취소 안내를 보여주기 위해)
create table public.cancellations (
  id          bigint generated always as identity primary key,
  request_id  bigint not null references public.requests(id) on delete cascade,
  student_id  uuid references public.profiles(id) on delete cascade,
  buddy_id    uuid references public.profiles(id) on delete cascade,
  canceled_by text not null check (canceled_by in ('student', 'buddy')),
  created_at  timestamptz not null default now()
);
alter table public.cancellations enable row level security;
create policy "취소 안내 보기" on public.cancellations for select to authenticated
  using (student_id = auth.uid() or buddy_id = auth.uid());
grant select on public.cancellations to authenticated;

-- 3) 매칭 취소 → 다시 '모집 중' (약속 시간 전에만, 당사자만 가능)
create or replace function public.cancel_match(req_id bigint)
returns void language plpgsql security definer set search_path = public as $$
declare r public.requests; who text;
begin
  select * into r from public.requests where id = req_id for update;
  if not found or r.status <> 'matched' then
    raise exception '매칭된 요청이 아닙니다';
  end if;
  if r.student_id = auth.uid() then who := 'student';
  elsif r.buddy_id = auth.uid() then who := 'buddy';
  else raise exception '취소할 권한이 없습니다';
  end if;
  if (r.req_date + r.req_time) <= (now() at time zone 'Asia/Seoul') then
    raise exception '약속 시간이 지난 요청은 취소할 수 없습니다';
  end if;
  insert into public.cancellations (request_id, student_id, buddy_id, canceled_by)
    values (r.id, r.student_id, r.buddy_id, who);
  delete from public.applications where request_id = r.id and buddy_id = r.buddy_id;
  update public.requests set status = 'open', buddy_id = null, matched_at = null where id = r.id;
end; $$;

-- 4) 유학생은 매칭 전 요청만 삭제 가능
create policy "유학생: 매칭 전 요청 삭제" on public.requests for delete to authenticated
  using (student_id = auth.uid() and status = 'open');
grant delete on public.requests to authenticated;

-- 5) 약속 시간이 지난 매칭 건은 작성자 정보를 지우고 통계용 기록만 남김
--    (장소·도움 종류·날짜·등록 시각·매칭 시각만 남음)
--    매칭되지 않은 요청은 담당자 조치를 위해 남겨둠 (요청서 5-1 원칙)
create or replace function public.cleanup_past()
returns void language sql security definer set search_path = public as $$
  delete from public.applications a using public.requests r
   where a.request_id = r.id and r.status = 'matched'
     and (r.req_date + r.req_time) <= (now() at time zone 'Asia/Seoul');
  delete from public.cancellations c using public.requests r
   where c.request_id = r.id
     and (r.req_date + r.req_time) <= (now() at time zone 'Asia/Seoul');
  update public.requests set student_id = null, buddy_id = null
   where status = 'matched' and student_id is not null
     and (req_date + req_time) <= (now() at time zone 'Asia/Seoul');
$$;

grant execute on function public.cancel_match(bigint) to authenticated;
grant execute on function public.cleanup_past() to authenticated;
