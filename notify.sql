-- =========================================================
-- 앱 안 알림 : SQL Editor → + (새 창)에 붙여넣고 Run
-- 지원 / 매칭 확정 / 매칭 취소가 생기면 상대방에게 알림이 쌓임
-- =========================================================
create table public.notifications (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references public.profiles(id) on delete cascade,   -- 알림 받는 사람
  kind       text not null check (kind in ('applied', 'matched', 'canceled_by_student', 'canceled_by_buddy')),
  request_id bigint,
  place text, place_etc text, help_type text, help_etc text, req_date date, req_time time,  -- 어떤 요청인지 (이메일 등 개인정보는 저장 안 함)
  is_read    boolean not null default false,
  created_at timestamptz not null default now()
);
alter table public.notifications enable row level security;
create policy "내 알림 보기" on public.notifications for select to authenticated
  using (user_id = auth.uid());
create policy "내 알림 읽음 표시" on public.notifications for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, update on public.notifications to authenticated;

create or replace function public.add_notification(uid uuid, k text, r public.requests)
returns void language sql security definer set search_path = public as $$
  insert into public.notifications (user_id, kind, request_id, place, place_etc, help_type, help_etc, req_date, req_time)
  select uid, k, r.id, r.place, r.place_etc, r.help_type, r.help_etc, r.req_date, r.req_time
  where uid is not null
$$;

-- 버디가 지원하면 → 유학생에게
create or replace function public.on_application_added()
returns trigger language plpgsql security definer set search_path = public as $$
declare r public.requests;
begin
  select * into r from public.requests where id = new.request_id;
  perform public.add_notification(r.student_id, 'applied', r);
  return new;
end; $$;
create trigger notify_on_application after insert on public.applications
  for each row execute function public.on_application_added();

-- 유학생이 매칭을 확정하면 → 버디에게
create or replace function public.on_request_matched()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if old.status = 'open' and new.status = 'matched' then
    perform public.add_notification(new.buddy_id, 'matched', new);
  end if;
  return new;
end; $$;
create trigger notify_on_match after update on public.requests
  for each row execute function public.on_request_matched();

-- 누가 취소하면 → 상대방에게
create or replace function public.on_match_canceled()
returns trigger language plpgsql security definer set search_path = public as $$
declare r public.requests;
begin
  select * into r from public.requests where id = new.request_id;
  if new.canceled_by = 'student' then
    perform public.add_notification(new.buddy_id, 'canceled_by_student', r);
  else
    perform public.add_notification(new.student_id, 'canceled_by_buddy', r);
  end if;
  return new;
end; $$;
create trigger notify_on_cancel after insert on public.cancellations
  for each row execute function public.on_match_canceled();

-- 정리 기능에 '2주 지난 알림 삭제' 추가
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
  delete from public.notifications where created_at < now() - interval '14 days';
$$;
