-- =========================================================
-- 중국인 유학생 생활 도움 요청·버디 매칭 시스템 : DB 설정
-- Supabase → SQL Editor → New query 에 전체를 붙여넣고 Run
-- =========================================================

-- 1) 표 3개
create table public.profiles (
  id    uuid primary key references auth.users on delete cascade,
  email text not null,
  role  text not null check (role in ('student', 'buddy'))   -- student=유학생, buddy=버디
);

create table public.requests (
  id         bigint generated always as identity primary key,
  student_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  place      text not null,                                      -- 병원·은행·통신사·행정기관·기타
  place_etc  text check (char_length(place_etc) <= 20),          -- 기타 직접 입력 (20자)
  help_type  text not null,                                      -- 동행·통역·서류 작성 도움·기타
  help_etc   text check (char_length(help_etc) <= 20),
  req_date   date not null,                                      -- FR-02: 날짜 필수
  req_time   time not null,                                      -- FR-02: 시간 필수
  status     text not null default 'open' check (status in ('open', 'matched')),  -- 모집 중 / 매칭 완료
  buddy_id   uuid references public.profiles(id),
  created_at timestamptz not null default now(),                 -- 등록 시각
  matched_at timestamptz                                         -- 매칭 시각
);

create table public.applications (
  id         bigint generated always as identity primary key,
  request_id bigint not null references public.requests(id) on delete cascade,
  buddy_id   uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (request_id, buddy_id)                                  -- 같은 요청에 두 번 지원 불가
);

-- 2) 가입하면 사용자 표에 자동 등록 + 한국외대 이메일이 아니면 서버에서도 거절 (FR-03)
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.email not like '%@hufs.ac.kr' then
    raise exception '한국외대 이메일만 가입할 수 있습니다';
  end if;
  insert into public.profiles (id, email, role)
  values (new.id, new.email, coalesce(new.raw_user_meta_data ->> 'role', 'student'));
  return new;
end; $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- 내 역할(유학생/버디)을 알려주는 도우미
create or replace function public.my_role()
returns text language sql stable security definer set search_path = public as $$
  select role from public.profiles where id = auth.uid()
$$;

-- 3) 열람 규칙 (로그인 안 하면 아무것도 못 봄 = NFR-01)
alter table public.profiles     enable row level security;
alter table public.requests     enable row level security;
alter table public.applications enable row level security;

-- 사용자: 내 정보 + 약속 시간 전까지 매칭 상대의 이메일만
create policy "내 프로필 보기" on public.profiles for select to authenticated
  using (id = auth.uid());
create policy "매칭 상대 이메일 보기" on public.profiles for select to authenticated
  using (exists (
    select 1 from public.requests r
    where r.status = 'matched'
      and ((r.student_id = auth.uid() and r.buddy_id = profiles.id)
        or (r.buddy_id = auth.uid() and r.student_id = profiles.id))
      and (r.req_date + r.req_time) > (now() at time zone 'Asia/Seoul')
  ));

-- 요청: 유학생은 내 요청, 버디는 '모집 중' 요청과 내가 매칭된 요청
create policy "유학생: 내 요청 보기" on public.requests for select to authenticated
  using (student_id = auth.uid());
create policy "버디: 모집 중·내 매칭 보기" on public.requests for select to authenticated
  using (public.my_role() = 'buddy' and (status = 'open' or buddy_id = auth.uid()));
create policy "유학생: 요청 등록" on public.requests for insert to authenticated
  with check (student_id = auth.uid() and public.my_role() = 'student'
              and status = 'open' and buddy_id is null);
create policy "유학생: 지원자 중 매칭 확정" on public.requests for update to authenticated
  using (student_id = auth.uid() and status = 'open')
  with check (student_id = auth.uid() and status = 'matched'
              and exists (select 1 from public.applications a
                          where a.request_id = requests.id and a.buddy_id = requests.buddy_id));

-- 지원: 버디는 모집 중 요청에만 지원, 유학생은 내 요청의 지원자만 보기
create policy "버디: 지원하기" on public.applications for insert to authenticated
  with check (buddy_id = auth.uid() and public.my_role() = 'buddy'
              and exists (select 1 from public.requests r
                          where r.id = request_id and r.status = 'open'));
create policy "지원 내역 보기" on public.applications for select to authenticated
  using (buddy_id = auth.uid()
         or exists (select 1 from public.requests r
                    where r.id = request_id and r.student_id = auth.uid()));
