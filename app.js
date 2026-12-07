import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';

// ==========================================================
// ① 여기 두 줄만 바꾸면 돼요 (Supabase → Project Settings → API)
//    anon public 키만 넣고, service_role 키는 절대 넣지 마세요.
// ==========================================================
const SUPABASE_URL = 'https://iajonclsmcfemqdbkrhj.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_QQYhGMXLIhAahbQpvz-dBQ_MxE5ZVM3';

const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
const DOMAIN = '@hufs.ac.kr';
const MATCH_NOTICE = '매칭이 완료되었습니다! 상대방의 학교 이메일로 연락해 편한 연락 방법(전화번호, 메신저 등)과 만날 곳을 정해주세요. 약속 시간이 지나면 이메일 정보는 화면에서 사라집니다.';

const $ = (id) => document.getElementById(id);
let me = null; // { id, email, role }

// ---------- 공통 도우미 ----------
function show(viewId) {
  document.querySelectorAll('.view').forEach((v) => { v.hidden = v.id !== viewId; });
}
function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function setMsg(id, text, isError = false) {
  const el = $(id);
  el.textContent = text;
  el.className = 'msg' + (isError ? ' error' : '');
}
function label(main, etc) { return main === '기타' ? `기타(${etc})` : main; }
function whenText(r) { return `${r.req_date} ${String(r.req_time).slice(0, 5)}`; }
function isPast(r) { return new Date(`${r.req_date}T${r.req_time}`) < new Date(); }

// FR-03: 이메일 앞부분만 입력, @가 들어가면 거절
function emailFrom(inputId, msgId) {
  const local = $(inputId).value.trim();
  if (!local || local.includes('@')) {
    setMsg(msgId, '올바르지 않은 이메일 형식입니다', true);
    return null;
  }
  return local + DOMAIN;
}

// ---------- 로그인 · 회원가입 ----------
$('tab-login').onclick = () => { $('login-form').hidden = false; $('signup-form').hidden = true; $('tab-login').classList.add('on'); $('tab-signup').classList.remove('on'); };
$('tab-signup').onclick = () => { $('login-form').hidden = true; $('signup-form').hidden = false; $('tab-signup').classList.add('on'); $('tab-login').classList.remove('on'); };

$('signup-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const email = emailFrom('su-id', 'su-msg');
  if (!email) return;
  const password = $('su-pw').value;
  if (password.length < 6) return setMsg('su-msg', '비밀번호는 6자 이상이어야 합니다', true);
  const { data, error } = await sb.auth.signUp({
    email, password,
    options: { data: { role: $('su-role').value }, emailRedirectTo: location.origin },
  });
  if (error) return setMsg('su-msg', '가입에 실패했습니다: ' + error.message, true);
  if (data.session) setMsg('su-msg', '가입되었습니다.');
  else setMsg('su-msg', `${email}로 인증 메일을 보냈습니다. 메일의 링크를 누른 뒤 로그인해 주세요.`);
});

$('login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const email = emailFrom('li-id', 'li-msg');
  if (!email) return;
  const { error } = await sb.auth.signInWithPassword({ email, password: $('li-pw').value });
  if (error) {
    const notConfirmed = /confirm/i.test(error.message);
    setMsg('li-msg', notConfirmed ? '인증 메일의 링크를 먼저 눌러 주세요' : '이메일 또는 비밀번호가 맞지 않습니다', true);
  }
});

$('logout').onclick = () => sb.auth.signOut();

async function refresh() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) {
    me = null;
    $('topbar').hidden = true;
    show('view-auth');
    return;
  }
  const { data, error } = await sb.from('profiles').select('id,email,role').eq('id', session.user.id).single();
  if (error || !data) {
    setMsg('li-msg', '사용자 정보를 불러오지 못했습니다', true);
    await sb.auth.signOut();
    return;
  }
  me = data;
  $('topbar').hidden = false;
  const roleName = { student: '유학생', buddy: '버디', admin: '국제교류팀 담당자' }[me.role];
  $('who').textContent = `${me.email} · ${roleName}`;
  if (me.role === 'student') { show('view-student'); loadStudent(); }
  else if (me.role === 'admin') { show('view-admin'); loadAdmin(); }
  else { show('view-buddy'); loadBuddy(); }
}
// 로그인 상태가 바뀔 때마다 화면을 다시 그림
sb.auth.onAuthStateChange(() => setTimeout(refresh, 0));

// ---------- 유학생: 요청 등록 (FR-01, FR-02) ----------
function toggleEtc(selectId, boxId) {
  $(selectId).onchange = () => { $(boxId).hidden = $(selectId).value !== '기타'; };
}
toggleEtc('place', 'place-etc-box');
toggleEtc('help', 'help-etc-box');

function mark(inputId, errId, bad) {
  $(inputId).classList.toggle('invalid', bad);
  $(errId).hidden = !bad;
  return bad;
}

$('req-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const place = $('place').value;
  const help = $('help').value;
  const placeEtc = $('place-etc').value.trim();
  const helpEtc = $('help-etc').value.trim();

  // 빈 칸이면 빨간 테두리 + "필수 입력 사항입니다", 저장하지 않음
  const bad = [
    mark('req-date', 'date-err', !$('req-date').value),
    mark('req-time', 'time-err', !$('req-time').value),
    mark('place-etc', 'place-etc-err', place === '기타' && !placeEtc),
    mark('help-etc', 'help-etc-err', help === '기타' && !helpEtc),
  ].some(Boolean);
  if (bad) return;

  const { error } = await sb.from('requests').insert({
    place, place_etc: place === '기타' ? placeEtc : null,
    help_type: help, help_etc: help === '기타' ? helpEtc : null,
    req_date: $('req-date').value, req_time: $('req-time').value,
  });
  if (error) return setMsg('req-msg', '등록에 실패했습니다: ' + error.message, true);

  setMsg('req-msg', '');
  $('req-form').reset();
  $('place-etc-box').hidden = true;
  $('help-etc-box').hidden = true;
  $('req-form').hidden = true;
  $('req-done').hidden = false;
  loadStudent();
});

$('new-req').onclick = () => { $('req-done').hidden = true; $('req-form').hidden = false; };

async function emailsOf(ids) {
  if (!ids.length) return {};
  const { data } = await sb.from('profiles').select('id,email').in('id', ids);
  return Object.fromEntries((data || []).map((p) => [p.id, p.email]));
}

async function loadStudent() {
  const box = $('my-requests');
  const { data: reqs, error } = await sb.from('requests').select('*').eq('student_id', me.id).order('req_date').order('req_time');
  if (error) { box.innerHTML = `<div class="empty">불러오지 못했습니다: ${esc(error.message)}</div>`; return; }

  // 매칭됐고 약속 시간이 지난 요청은 화면에서 사라짐
  const visible = reqs.filter((r) => !(r.status === 'matched' && isPast(r)));
  if (!visible.length) { box.innerHTML = '<div class="empty">등록한 요청이 없습니다.</div>'; return; }

  const ids = visible.map((r) => r.id);
  const { data: apps } = await sb.from('applications').select('*').in('request_id', ids).order('created_at');
  const emails = await emailsOf(visible.filter((r) => r.status === 'matched').map((r) => r.buddy_id));

  box.innerHTML = visible.map((r) => {
    const head = `<div class="title">${esc(label(r.place, r.place_etc))} · ${esc(label(r.help_type, r.help_etc))}`;
    if (r.status === 'matched') {
      return `<div class="item">${head}<span class="badge matched">매칭 완료</span></div>
        <div class="meta">${esc(whenText(r))}</div>
        <div class="notice">버디 이메일: <b>${esc(emails[r.buddy_id] || '')}</b><br>${MATCH_NOTICE}</div></div>`;
    }
    if (isPast(r)) {
      return `<div class="item">${head}<span class="badge past">기간 지남</span></div>
        <div class="meta">${esc(whenText(r))} · 매칭되지 않았습니다</div></div>`;
    }
    const mine = (apps || []).filter((a) => a.request_id === r.id);
    const list = mine.length
      ? mine.map((a, i) => `<div class="applicant">지원자 ${i + 1} · ${new Date(a.created_at).toLocaleString('ko-KR')}
          <button data-req="${r.id}" data-buddy="${a.buddy_id}" class="pick">선택</button></div>`).join('')
      : '<div class="empty">아직 지원한 버디가 없습니다.</div>';
    return `<div class="item">${head}<span class="badge open">모집 중</span></div>
      <div class="meta">${esc(whenText(r))}</div>${list}</div>`;
  }).join('');

  box.querySelectorAll('.pick').forEach((btn) => {
    btn.onclick = async () => {
      if (!confirm('이 버디로 매칭을 확정할까요?')) return;
      btn.disabled = true;
      const { error: err } = await sb.from('requests')
        .update({ status: 'matched', buddy_id: btn.dataset.buddy, matched_at: new Date().toISOString() })
        .eq('id', btn.dataset.req).eq('status', 'open');
      if (err) { alert('매칭에 실패했습니다: ' + err.message); btn.disabled = false; return; }
      loadStudent();
    };
  });
}

// ---------- 버디: 목록 보기 · 지원하기 ----------
async function loadBuddy() {
  // 내 매칭 (약속 시간 전까지만 보임)
  const { data: matched } = await sb.from('requests').select('*').eq('buddy_id', me.id).eq('status', 'matched').order('req_date');
  const myMatches = (matched || []).filter((r) => !isPast(r));
  const emails = await emailsOf(myMatches.map((r) => r.student_id));
  $('my-matches').innerHTML = myMatches.length
    ? myMatches.map((r) => `<div class="item"><div class="title">${esc(label(r.place, r.place_etc))} · ${esc(label(r.help_type, r.help_etc))}
        <span class="badge matched">매칭 완료</span></div><div class="meta">${esc(whenText(r))}</div>
        <div class="notice">유학생 이메일: <b>${esc(emails[r.student_id] || '')}</b><br>${MATCH_NOTICE}</div></div>`).join('')
    : '<div class="empty">아직 매칭된 요청이 없습니다.</div>';

  // 모집 중 요청 목록 (지난 요청은 보이지 않음)
  const { data: open } = await sb.from('requests')
    .select('id,place,place_etc,help_type,help_etc,req_date,req_time,status')
    .eq('status', 'open').order('req_date').order('req_time');
  const { data: myApps } = await sb.from('applications').select('request_id').eq('buddy_id', me.id);
  const applied = new Set((myApps || []).map((a) => a.request_id));
  const list = (open || []).filter((r) => !isPast(r));

  $('open-requests').innerHTML = list.length
    ? list.map((r) => `<div class="item"><div class="title">${esc(label(r.place, r.place_etc))} · ${esc(label(r.help_type, r.help_etc))}</div>
        <div class="meta">${esc(whenText(r))}</div>
        <button class="apply ${applied.has(r.id) ? 'light' : ''}" data-req="${r.id}" ${applied.has(r.id) ? 'disabled' : ''} style="margin-top:8px">
          ${applied.has(r.id) ? '지원 완료' : '지원하기'}</button></div>`).join('')
    : '<div class="empty">지금 모집 중인 요청이 없습니다.</div>';

  $('open-requests').querySelectorAll('.apply:not([disabled])').forEach((btn) => {
    btn.onclick = async () => {
      btn.disabled = true;
      const { error } = await sb.from('applications').insert({ request_id: Number(btn.dataset.req) });
      if (error) { alert(error.code === '23505' ? '이미 지원한 요청입니다' : '지원에 실패했습니다: ' + error.message); }
      loadBuddy();
    };
  });
}

// ---------- 관리자(국제교류팀): 운영 현황 · 미매칭 요청 (BR-04) ----------
function minutesText(m) {
  if (m == null) return '-';
  if (m < 60) return `${m}분`;
  return `${Math.floor(m / 60)}시간 ${m % 60}분`;
}
function bars(rows) {
  if (!rows.length) return '<div class="empty">아직 요청이 없습니다.</div>';
  const max = Math.max(...rows.map((r) => r.cnt));
  return rows.map((r) => `<div class="bar-row"><span class="name">${esc(r.name)}</span>
    <span class="bar" style="width:${Math.max(6, (r.cnt / max) * 180)}px"></span><span class="cnt">${r.cnt}건</span></div>`).join('');
}

async function loadAdmin() {
  const { data: s, error } = await sb.rpc('admin_stats');
  if (error) { $('admin-stats').innerHTML = `<div class="empty">불러오지 못했습니다: ${esc(error.message)}</div>`; return; }
  $('admin-stats').innerHTML = `<div class="stats">
    <div class="stat"><div class="num">${s.total}</div><div class="lbl">전체 요청</div></div>
    <div class="stat"><div class="num">${s.matched}</div><div class="lbl">매칭 완료</div></div>
    <div class="stat"><div class="num">${s.open}</div><div class="lbl">모집 중</div></div>
    <div class="stat"><div class="num">${s.expired}</div><div class="lbl">기간 지남 (미매칭)</div></div>
    <div class="stat" style="grid-column: span 2"><div class="num">${minutesText(s.avg_minutes)}</div>
      <div class="lbl">요청 등록부터 매칭까지 평균 시간</div></div></div>`;
  $('admin-by-place').innerHTML = bars(s.by_place);
  $('admin-by-help').innerHTML = bars(s.by_help);

  const { data: list } = await sb.rpc('admin_unmatched');
  $('admin-unmatched').innerHTML = (list && list.length)
    ? list.map((r) => `<div class="item"><div class="title">${esc(label(r.place, r.place_etc))} · ${esc(label(r.help_type, r.help_etc))}
        <span class="badge ${r.expired ? 'past' : 'open'}">${r.expired ? '기간 지남' : '모집 중'}</span></div>
        <div class="meta">${esc(whenText(r))} · 지원자 ${r.applicants}명</div>
        <div class="meta">유학생: ${esc(r.student_email)}</div>
        <a class="mail" href="mailto:${encodeURIComponent(r.student_email)}">유학생에게 메일 보내기</a></div>`).join('')
    : '<div class="empty">매칭되지 않은 요청이 없습니다.</div>';
}
