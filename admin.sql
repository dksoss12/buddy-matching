-- =========================================================
-- 관리자(국제교류팀 담당자) 모드 추가 : SQL Editor에 전체 붙여넣고 Run
-- =========================================================

-- 1) 역할에 '관리자(admin)' 추가
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check
  check (role in ('student', 'buddy', 'admin'));

-- 2) 가입할 때는 유학생/버디만 고를 수 있게 (스스로 관리자가 되는 것 방지)
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare picked text := new.raw_user_meta_data ->> 'role';
begin
  if new.email not like '%@hufs.ac.kr' then
    raise exception '한국외대 이메일만 가입할 수 있습니다';
  end if;
  insert into public.profiles (id, email, role)
  values (new.id, new.email, case when picked in ('student', 'buddy') then picked else 'student' end);
  return new;
end; $$;

-- 3) 통계: 개인을 알아볼 수 없는 숫자만 돌려줌 (BR-04)
create or replace function public.admin_stats()
returns json language plpgsql stable security definer set search_path = public as $$
declare result json;
begin
  if coalesce(public.my_role(), '') <> 'admin' then
    raise exception '관리자만 볼 수 있습니다';
  end if;
  select json_build_object(
    'total',   (select count(*) from requests),
    'matched', (select count(*) from requests where status = 'matched'),
    'open',    (select count(*) from requests where status = 'open'
                  and (req_date + req_time) >  (now() at time zone 'Asia/Seoul')),
    'expired', (select count(*) from requests where status = 'open'
                  and (req_date + req_time) <= (now() at time zone 'Asia/Seoul')),
    'avg_minutes', (select round(avg(extract(epoch from (matched_at - created_at)) / 60))
                    from requests where matched_at is not null),
    'by_place', (select coalesce(json_agg(t), '[]') from
                  (select place as name, count(*) as cnt from requests group by place order by cnt desc) t),
    'by_help',  (select coalesce(json_agg(t), '[]') from
                  (select help_type as name, count(*) as cnt from requests group by help_type order by cnt desc) t)
  ) into result;
  return result;
end; $$;

-- 4) 미매칭 요청 목록: 담당자는 '매칭되지 않은 요청'만 개인 단위로 봄 (요청서 5-1 원칙)
create or replace function public.admin_unmatched()
returns table (id bigint, place text, place_etc text, help_type text, help_etc text,
               req_date date, req_time time, created_at timestamptz,
               applicants bigint, student_email text, expired boolean)
language sql stable security definer set search_path = public as $$
  select r.id, r.place, r.place_etc, r.help_type, r.help_etc, r.req_date, r.req_time, r.created_at,
         (select count(*) from applications a where a.request_id = r.id),
         p.email,
         (r.req_date + r.req_time) <= (now() at time zone 'Asia/Seoul')
  from requests r join profiles p on p.id = r.student_id
  where r.status = 'open' and public.my_role() = 'admin'
  order by r.req_date, r.req_time
$$;

grant execute on function public.admin_stats() to authenticated;
grant execute on function public.admin_unmatched() to authenticated;

-- 5) 관리자 계정 만들기
--    앱에서 admin01 아이디로 먼저 가입한 뒤(역할은 아무거나), 아래 한 줄만 따로 Run
-- update public.profiles set role = 'admin' where email = 'admin01@hufs.ac.kr';
