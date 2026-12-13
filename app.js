import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
import { TEXT } from './i18n.js';

import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js'; // 열쇠는 config.js에 (한 번만 설정)

const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
const DOMAIN = '@hufs.ac.kr';

const $ = (id) => document.getElementById(id);
let me = null; // { id, email, role }
let otpEmail = null; // 인증번호를 기다리는 이메일

// ---------- 한국어 | 中文 전환 (NFR-02) ----------
let lang = 'ko';
try { lang = localStorage.getItem('lang') === 'zh' ? 'zh' : 'ko'; } catch (e) { /* 저장 불가 시 한국어 */ }
const t = (key, vars = {}) => Object.entries(vars).reduce((s, [k, v]) => s.replace(`{${k}}`, v), TEXT[lang][key] ?? key);
const cat = (word) => TEXT[lang].cat[word] ?? word; // 미리 정한 선택지만 번역

function applyLang() {
  document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'ko';
  document.querySelectorAll('.pw-toggle').forEach((b) => { b.dataset.i18n = $(b.dataset.target).type === 'password' ? 'showPw' : 'hidePw'; });
  document.querySelectorAll('[data-i18n]').forEach((el) => { el.textContent = t(el.dataset.i18n); });
  document.querySelectorAll('[data-i18n-ph]').forEach((el) => { el.placeholder = t(el.dataset.i18nPh); });
  document.querySelectorAll('option[data-cat]').forEach((el) => { el.textContent = cat(el.dataset.cat); });
  document.querySelectorAll('.langbar button').forEach((b) => b.classList.toggle('on', b.dataset.lang === lang));
  document.title = t('appTitle');
  if (otpEmail) $('otp-info').textContent = t('otpSent', { email: otpEmail });
  if (me) renderWho();
}
document.querySelectorAll('.langbar button').forEach((b) => {
  b.onclick = () => {
    lang = b.dataset.lang;
    try { localStorage.setItem('lang', lang); } catch (e) { /* 무시 */ }
    applyLang();
    reloadView(); // 목록도 다시 그림 (사용자가 입력한 내용은 그대로)
  };
});

// ---------- 공통 도우미 ----------
// 사이트 디자인에 맞춘 확인 창 / 안내 창 (브라우저 기본 팝업 대신)
function askConfirm(message, { okKey = 'ok', danger = false } = {}) {
  return new Promise((resolve) => {
    const dlg = $('dlg');
    $('dlg-msg').textContent = message;
    $('dlg-ok').textContent = t(okKey);
    $('dlg-ok').classList.toggle('danger', danger);
    $('dlg-cancel').hidden = false;
    $('dlg-cancel').textContent = t('cancel');
    dlg.onclose = () => resolve(dlg.returnValue === 'ok');
    dlg.returnValue = '';
    dlg.showModal();
    $('dlg-cancel').focus(); // 실수 방지: 기본 선택은 '취소'
  });
}
function showAlert(message) {
  return new Promise((resolve) => {
    const dlg = $('dlg');
    $('dlg-msg').textContent = message;
    $('dlg-ok').textContent = t('ok');
    $('dlg-ok').classList.remove('danger');
    $('dlg-cancel').hidden = true;
    dlg.onclose = () => resolve();
    dlg.showModal();
    $('dlg-ok').focus();
  });
}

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
function label(main, etc) { return main === '기타' ? `${cat('기타')}(${etc})` : cat(main); }
function whenText(r) { return `${r.req_date} ${String(r.req_time).slice(0, 5)}`; }
function isPast(r) { return new Date(`${r.req_date}T${r.req_time}`) < new Date(); }
function shortTime(iso) { // 예: 12/7 19:23
  const d = new Date(iso);
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}
function locale() { return lang === 'zh' ? 'zh-CN' : 'ko-KR'; }

// FR-03: 이메일 앞부분만 입력, @가 들어가면 거절
function emailFrom(inputId, msgId) {
  const local = $(inputId).value.trim();
  if (!local || local.includes('@')) {
    setMsg(msgId, t('invalidEmail'), true);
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
  if (password.length < 6) return setMsg('su-msg', t('pw6'), true);
  const { data, error } = await sb.auth.signUp({
    email, password,
    options: {
      data: { role: $('su-role').value },
      emailRedirectTo: location.origin,
    },
  });
  if (error) return setMsg('su-msg', `${t('signupFail')}: ${error.message}`, true);
  if (data.session) setMsg('su-msg', t('signedUp'));
  else showOtp(email);
});

$('login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const email = emailFrom('li-id', 'li-msg');
  if (!email) return;
  const { error } = await sb.auth.signInWithPassword({ email, password: $('li-pw').value });
  if (error) {
    if (/confirm/i.test(error.message)) {
      await sb.auth.resend({ type: 'signup', email });
      showOtp(email);
    } else setMsg('li-msg', t('loginFail'), true);
  }
});

$('logout').onclick = () => sb.auth.signOut();

// ---------- 비밀번호 표시 / 숨기기 ----------
document.querySelectorAll('.pw-toggle').forEach((b) => {
  b.onclick = () => {
    const input = $(b.dataset.target);
    input.type = input.type === 'password' ? 'text' : 'password';
    b.dataset.i18n = input.type === 'password' ? 'showPw' : 'hidePw';
    b.textContent = t(b.dataset.i18n);
  };
});

// ---------- 가입 인증번호 (Supabase에서 이메일 인증을 켰을 때만 나타남) ----------
function showOtp(email) {
  otpEmail = email;
  $('login-form').hidden = true;
  $('signup-form').hidden = true;
  document.querySelector('.tabs').hidden = true;
  $('otp-form').hidden = false;
  $('otp-info').textContent = t('otpSent', { email });
  $('otp-code').value = '';
  setMsg('otp-msg', '');
  $('otp-code').focus();
}
$('otp-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const token = $('otp-code').value.trim();
  if (!token) return setMsg('otp-msg', t('required'), true);
  let { error } = await sb.auth.verifyOtp({ email: otpEmail, token, type: 'email' });
  if (error) ({ error } = await sb.auth.verifyOtp({ email: otpEmail, token, type: 'signup' }));
  if (error) return setMsg('otp-msg', t('otpInvalid'), true);
  $('otp-form').hidden = true; // 인증되면 자동으로 로그인되어 화면이 바뀜
  document.querySelector('.tabs').hidden = false;
  $('login-form').hidden = false;
});
$('otp-resend').onclick = async () => {
  const { error } = await sb.auth.resend({ type: 'signup', email: otpEmail });
  setMsg('otp-msg', error ? `${t('resendFail')}: ${error.message}` : t('resent'), !!error);
};
$('otp-back').onclick = () => {
  $('otp-form').hidden = true;
  document.querySelector('.tabs').hidden = false;
  $('tab-login').click();
};

function renderWho() {
  const roleName = { student: t('roleStudent'), buddy: t('roleBuddy'), admin: t('roleAdmin') }[me.role];
  $('who').textContent = `${me.email} · ${roleName}`;
}
function reloadView() {
  if (!me) return;
  loadNotifications();
  if (me.role === 'student') loadStudent();
  else if (me.role === 'admin') loadAdmin();
  else loadBuddy();
}

async function refresh() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) {
    me = null;
    $('topbar').hidden = true;
    $('notif-panel').hidden = true;
    $('withdraw-box').hidden = true;
    show('view-auth');
    return;
  }
  const { data, error } = await sb.from('profiles').select('id,email,role').eq('id', session.user.id).single();
  if (error || !data) {
    setMsg('li-msg', t('profileFail'), true);
    await sb.auth.signOut();
    return;
  }
  me = data;
  await sb.rpc('cleanup_past'); // 약속 시간이 지난 매칭 건의 작성자 정보 정리
  $('topbar').hidden = false;
  $('withdraw-box').hidden = false;
  renderWho();
  show(me.role === 'student' ? 'view-student' : me.role === 'admin' ? 'view-admin' : 'view-buddy');
  reloadView();
}
applyLang();
sb.auth.onAuthStateChange(() => setTimeout(refresh, 0));

// ---------- 매칭 취소 (당사자 누구나, 약속 시간 전까지) ----------
function bindCancel(box) {
  box.querySelectorAll('.cancel').forEach((btn) => {
    btn.onclick = async () => {
      if (!(await askConfirm(t('confirmCancel'), { okKey: 'cancelOk', danger: true }))) return;
      btn.disabled = true;
      const { error } = await sb.rpc('cancel_match', { req_id: Number(btn.dataset.req) });
      if (error) { showAlert(`${t('cancelFail')}: ${error.message}`); btn.disabled = false; return; }
      reloadView();
    };
  });
}
const cancelBtn = (id) => `<button class="cancel light" data-req="${id}" style="margin-top:8px">${t('cancelMatch')}</button>`;

// ---------- 유학생: 요청 등록 (FR-01, FR-02) ----------
function toggleEtc(selectId, boxId) {
  $(selectId).onchange = () => { $(boxId).hidden = $(selectId).value !== '기타'; };
}
toggleEtc('place', 'place-etc-box');
toggleEtc('help', 'help-etc-box');

// 수정 모드: 같은 입력 화면을 다시 씀
let editingId = null;
function setEditMode(id) {
  editingId = id;
  $('req-title').dataset.i18n = id ? 'editTitle' : 'reqTitle';
  $('req-title').textContent = t($('req-title').dataset.i18n);
  $('edit-cancel').hidden = !id;
}
$('edit-cancel').onclick = () => {
  setEditMode(null);
  $('req-form').reset();
  $('place-etc-box').hidden = true;
  $('help-etc-box').hidden = true;
};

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

  const fields = {
    place, place_etc: place === '기타' ? placeEtc : null,
    help_type: help, help_etc: help === '기타' ? helpEtc : null,
    req_date: $('req-date').value, req_time: $('req-time').value,
  };
  const wasEditing = editingId;
  const { error } = wasEditing
    ? await sb.rpc('edit_request', {
        req_id: wasEditing, p_place: fields.place, p_place_etc: fields.place_etc,
        p_help: fields.help_type, p_help_etc: fields.help_etc, p_date: fields.req_date, p_time: fields.req_time })
    : await sb.from('requests').insert(fields);
  if (error) return setMsg('req-msg', `${t(wasEditing ? 'editFail' : 'regFail')}: ${error.message}`, true);

  setEditMode(null);
  $('done-title').dataset.i18n = wasEditing ? 'editDone' : 'done';
  $('done-title').textContent = t($('done-title').dataset.i18n);

  setMsg('req-msg', '');
  $('req-form').reset();
  $('place-etc-box').hidden = true;
  $('help-etc-box').hidden = true;
  $('req-form').hidden = true;
  $('req-done').hidden = false;
  loadStudent();
});

$('new-req').onclick = () => { $('req-done').hidden = true; $('req-form').hidden = false; setEditMode(null); };

async function emailsOf(ids) {
  if (!ids.length) return {};
  const { data } = await sb.from('profiles').select('id,email').in('id', ids);
  return Object.fromEntries((data || []).map((p) => [p.id, p.email]));
}

async function loadStudent() {
  const box = $('my-requests');
  const { data: reqs, error } = await sb.from('requests').select('*').eq('student_id', me.id).order('req_date').order('req_time');
  if (error) { box.innerHTML = `<div class="empty">${t('loadFail')}: ${esc(error.message)}</div>`; return; }

  // 매칭된 요청은 약속 시간이 지나면 '도움 받았어요'를 누를 수 있게 잠깐 남고(최대 3일), 누르면 사라짐
  const visible = reqs.filter((r) => !(r.status === 'matched' && r.completed_at));
  updateFilterCounts(visible);
  if (!visible.length) { box.innerHTML = `<div class="empty">${t('noMyReqs')}</div>`; return; }

  const ids = visible.map((r) => r.id);
  const { data: apps } = await sb.from('applications').select('*').in('request_id', ids).order('created_at');
  const emails = await emailsOf(visible.filter((r) => r.status === 'matched' && !isPast(r)).map((r) => r.buddy_id));
  const { data: cancels } = await sb.from('cancellations').select('request_id,canceled_by').eq('student_id', me.id);
  const buddyCanceled = new Set((cancels || []).filter((c) => c.canceled_by === 'buddy').map((c) => c.request_id));

  box.innerHTML = visible.map((r) => {
    const head = `<div class="title">${esc(label(r.place, r.place_etc))} · ${esc(label(r.help_type, r.help_etc))}`;
    if (r.status === 'matched' && isPast(r)) {
      return `<div class="item" data-st="past">${head}<span class="badge thank">${t('statusThank')}</span></div>
        <div class="meta">${esc(whenText(r))}</div>
        <div class="notice">${t('thankAsk')}</div>
        <button class="thank-btn" data-req="${r.id}">${t('thankBtn')}</button></div>`;
    }
    if (r.status === 'matched') {
      return `<div class="item" data-st="matched">${head}<span class="badge matched">${t('statusMatched')}</span></div>
        <div class="meta">${esc(whenText(r))}</div>
        <div class="notice">${t('buddyEmail')}: <b>${esc(emails[r.buddy_id] || '')}</b><br>${t('matchNotice')}<div class="mail-check">📬 ${t('mailCheck')}</div></div>
        ${cancelBtn(r.id)}</div>`;
    }
    if (isPast(r)) {
      return `<div class="item" data-st="past">${head}<span class="badge past">${t('statusPast')}</span></div>
        <div class="meta">${esc(whenText(r))} · ${t('notMatched')}</div></div>`;
    }
    const mine = (apps || []).filter((a) => a.request_id === r.id);
    const list = mine.length
      ? mine.map((a, i) => `<div class="applicant"><div class="info">${t('applicant')} ${i + 1}
<span>${shortTime(a.created_at)}</span>
            <div class="chips">${a.zh_level ? `<span class="chip lv">${t('zhPrefix')} · ${t('lv_' + a.zh_level)}</span>` : ''}${(a.tags || []).map((g) => `<span class="chip">✓ ${t('tag_' + g)}</span>`).join('')}</div></div>
          <button data-req="${r.id}" data-buddy="${a.buddy_id}" class="pick">${t('pick')}</button></div>`).join('')
      : `<div class="empty">${t('noApplicants')}</div>`;
    const notice = buddyCanceled.has(r.id) ? `<div class="notice">${t('buddyCanceled')}</div>` : '';
    return `<div class="item" data-st="open">${head}<span class="badge open">${t('statusOpen')}</span></div>
      <div class="meta">${esc(whenText(r))}</div>${notice}${list}
      ${mine.length ? '' : `<button class="edit light" data-req="${r.id}" style="margin-top:8px;margin-right:6px">${t('editReq')}</button>`}
      <button class="del light" data-req="${r.id}" style="margin-top:8px">${t('deleteReq')}</button></div>`;
  }).join('');

  bindCancel(box);
  applyFilter();
  box.querySelectorAll('.thank-btn').forEach((btn) => {
    btn.onclick = async () => {
      btn.disabled = true;
      const { error: err } = await sb.rpc('complete_request', { req_id: Number(btn.dataset.req) });
      if (err) { showAlert(`${t('thankFail')}: ${err.message}`); btn.disabled = false; return; }
      await showAlert(t('thankSent'));
      loadStudent();
    };
  });
  box.querySelectorAll('.edit').forEach((btn) => {
    btn.onclick = () => {
      const r = visible.find((x) => String(x.id) === btn.dataset.req);
      $('req-done').hidden = true;
      $('req-form').hidden = false;
      $('place').value = r.place;
      $('help').value = r.help_type;
      $('place-etc').value = r.place_etc || '';
      $('help-etc').value = r.help_etc || '';
      $('place-etc-box').hidden = r.place !== '기타';
      $('help-etc-box').hidden = r.help_type !== '기타';
      $('req-date').value = r.req_date;
      $('req-time').value = String(r.req_time).slice(0, 5);
      setEditMode(r.id);
      $('req-title').scrollIntoView({ behavior: 'smooth' });
    };
  });
  box.querySelectorAll('.del').forEach((btn) => {
    btn.onclick = async () => {
      if (!(await askConfirm(t('confirmDelete'), { okKey: 'deleteOk', danger: true }))) return;
      btn.disabled = true;
      const { error: err } = await sb.from('requests').delete().eq('id', btn.dataset.req).eq('status', 'open');
      if (err) { showAlert(`${t('deleteFail')}: ${err.message}`); btn.disabled = false; return; }
      loadStudent();
    };
  });

  box.querySelectorAll('.pick').forEach((btn) => {
    btn.onclick = async () => {
      if (!(await askConfirm(t('confirmPick'), { okKey: 'pickOk' }))) return;
      btn.disabled = true;
      const { error: err } = await sb.from('requests')
        .update({ status: 'matched', buddy_id: btn.dataset.buddy, matched_at: new Date().toISOString() })
        .eq('id', btn.dataset.req).eq('status', 'open');
      if (err) { showAlert(`${t('matchFail')}: ${err.message}`); btn.disabled = false; return; }
      loadStudent();
    };
  });
}

// ---------- 버디: 목록 보기 · 지원하기 ----------
// 지원 창: 중국어 실력(필수) + 해당 항목(선택). 취소하면 null
function askApplyInfo() {
  return new Promise((resolve) => {
    const dlg = $('apply-dlg'), f = $('apply-form');
    f.reset();
    $('zh-err').hidden = true;
    dlg.returnValue = '';
    dlg.onclose = () => {
      if (dlg.returnValue !== 'ok') return resolve(null);
      resolve({
        zh_level: f.querySelector('input[name="zh"]:checked').value,
        tags: [...f.querySelectorAll('input[name="tag"]:checked')].map((c) => c.value),
      });
    };
    dlg.showModal();
  });
}
// 중국어 실력을 안 고르면 창이 닫히지 않음
$('apply-ok').addEventListener('click', (e) => {
  if (!$('apply-form').querySelector('input[name="zh"]:checked')) { e.preventDefault(); $('zh-err').hidden = false; }
});
$('apply-form').addEventListener('change', (e) => {
  if (e.target.name === 'zh') $('zh-err').hidden = true;
  // '해본 적 있어요'와 '처음이지만'은 같이 고를 수 없음
  const pair = { experienced: 'first_time', first_time: 'experienced' }[e.target.value];
  if (e.target.checked && pair) $('apply-form').querySelector(`input[value="${pair}"]`).checked = false;
});

async function loadBuddy() {
  // 내 매칭 (약속 시간 전까지만 보임)
  const { data: matched } = await sb.from('requests').select('*').eq('buddy_id', me.id).eq('status', 'matched').order('req_date');
  const myMatches = (matched || []).filter((r) => !isPast(r));
  const emails = await emailsOf(myMatches.map((r) => r.student_id));
  const { data: cancels } = await sb.from('cancellations')
    .select('request_id,canceled_by,requests(place,place_etc,help_type,help_etc,req_date,req_time)')
    .eq('buddy_id', me.id).eq('canceled_by', 'student');
  const canceledHtml = (cancels || []).filter((c) => c.requests && !isPast(c.requests))
    .map((c) => `<div class="item"><div class="title">${esc(label(c.requests.place, c.requests.place_etc))} · ${esc(label(c.requests.help_type, c.requests.help_etc))}
        <span class="badge past">${t('studentCanceled')}</span></div><div class="meta">${esc(whenText(c.requests))}</div></div>`).join('');
  const matchedHtml = myMatches.map((r) => `<div class="item"><div class="title">${esc(label(r.place, r.place_etc))} · ${esc(label(r.help_type, r.help_etc))}
        <span class="badge matched">${t('statusMatched')}</span></div><div class="meta">${esc(whenText(r))}</div>
        <div class="notice">${t('studentEmail')}: <b>${esc(emails[r.student_id] || '')}</b><br>${t('matchNotice')}<div class="mail-check">📬 ${t('mailCheck')}</div></div>
        ${cancelBtn(r.id)}</div>`).join('');
  $('my-matches').innerHTML = (matchedHtml + canceledHtml) || `<div class="empty">${t('noMatches')}</div>`;
  bindCancel($('my-matches'));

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
          ${applied.has(r.id) ? t('applied') : t('apply')}</button></div>`).join('')
    : `<div class="empty">${t('noOpen')}</div>`;

  $('open-requests').querySelectorAll('.apply:not([disabled])').forEach((btn) => {
    btn.onclick = async () => {
      const info = await askApplyInfo(); // { zh_level, tags } 또는 취소 시 null
      if (!info) return;
      btn.disabled = true;
      const { error } = await sb.from('applications').insert({ request_id: Number(btn.dataset.req), ...info });
      if (error) await showAlert(error.code === '23505' ? t('alreadyApplied') : `${t('applyFail')}: ${error.message}`);
      loadBuddy();
    };
  });
}

// ---------- 관리자(국제교류팀): 운영 현황 · 미매칭 요청 (BR-04) ----------
function minutesText(m) {
  if (m == null) return '-';
  if (m < 60) return `${m}${t('min')}`;
  return `${Math.floor(m / 60)}${t('hour')} ${m % 60}${t('min')}`;
}
function bars(rows) {
  if (!rows.length) return `<div class="empty">${t('noReqsYet')}</div>`;
  const max = Math.max(...rows.map((r) => r.cnt));
  return rows.map((r) => `<div class="bar-row"><span class="name">${esc(cat(r.name))}</span>
    <span class="bar" style="width:${Math.max(6, (r.cnt / max) * 180)}px"></span><span class="cnt">${r.cnt}${t('cnt')}</span></div>`).join('');
}

async function loadAdmin() {
  const { data: s, error } = await sb.rpc('admin_stats');
  if (error) { $('admin-stats').innerHTML = `<div class="empty">${t('loadFail')}: ${esc(error.message)}</div>`; return; }
  $('admin-stats').innerHTML = `<div class="stats">
    <div class="stat"><div class="num">${s.total}</div><div class="lbl">${t('total')}</div></div>
    <div class="stat"><div class="num">${s.matched}</div><div class="lbl">${t('statusMatched')}</div></div>
    <div class="stat"><div class="num">${s.open}</div><div class="lbl">${t('statusOpen')}</div></div>
    <div class="stat"><div class="num">${s.expired}</div><div class="lbl">${t('expired')}</div></div>
    <div class="stat" style="grid-column: span 2"><div class="num">${minutesText(s.avg_minutes)}</div>
      <div class="lbl">${t('avgTime')}</div></div></div>`;
  $('admin-by-place').innerHTML = bars(s.by_place);
  $('admin-by-help').innerHTML = bars(s.by_help);

  const { data: list } = await sb.rpc('admin_unmatched');
  $('admin-unmatched').innerHTML = (list && list.length)
    ? list.map((r) => `<div class="item"><div class="title">${esc(label(r.place, r.place_etc))} · ${esc(label(r.help_type, r.help_etc))}
        <span class="badge ${r.expired ? 'past' : 'open'}">${r.expired ? t('statusPast') : t('statusOpen')}</span></div>
        <div class="meta">${esc(whenText(r))} · ${t('applicantsN', { n: r.applicants })}</div>
        <div class="meta">${t('studentLabel')}: ${esc(r.student_email)}</div>
        <a class="mail" href="mailto:${encodeURIComponent(r.student_email)}">${t('mailStudent')}</a></div>`).join('')
    : `<div class="empty">${t('noUnmatched')}</div>`;
}

// ---------- 앱 안 알림 (지원 · 매칭 확정 · 취소) ----------
const NOTIF_TEXT = { applied: 'nApplied', matched: 'nMatched', canceled_by_student: 'nCanceledByStudent', canceled_by_buddy: 'nCanceledByBuddy', thanked: 'nThanked' };
let notifs = [];

function renderNotifs() {
  const unread = notifs.filter((n) => !n.is_read).length;
  $('bell-count').textContent = unread > 9 ? '9+' : unread;
  $('bell-count').hidden = unread === 0;
  $('notif-list').innerHTML = notifs.length
    ? notifs.map((n) => `<div class="notif ${n.is_read ? '' : 'unread'}">
        <div>${esc(t(NOTIF_TEXT[n.kind], { req: `${label(n.place, n.place_etc)} · ${label(n.help_type, n.help_etc)} (${whenText(n)})` }))}</div>
        <div class="notif-time">${shortTime(n.created_at)}</div></div>`).join('')
    : `<div class="empty">${t('noNotifications')}</div>`;
}

async function loadNotifications() {
  if (!me) return;
  const { data } = await sb.from('notifications').select('*').eq('user_id', me.id)
    .order('created_at', { ascending: false }).limit(20);
  notifs = data || [];
  renderNotifs();
}

$('bell').onclick = async () => {
  const opening = $('notif-panel').hidden;
  $('notif-panel').hidden = !opening;
  $('bell').setAttribute('aria-expanded', String(opening));
  if (opening && notifs.some((n) => !n.is_read)) {
    renderNotifs(); // 안 읽은 알림을 굵게 보여준 뒤 읽음 처리
    await sb.from('notifications').update({ is_read: true }).eq('user_id', me.id).eq('is_read', false);
    notifs = notifs.map((n) => ({ ...n, is_read: true }));
    $('bell-count').hidden = true;
  }
};
// 30초마다 새 알림 확인
setInterval(() => { if (me && !document.hidden) loadNotifications(); }, 30000);

// ---------- 회원 탈퇴 (진행 중인 매칭이 있으면 불가) ----------
$('withdraw').onclick = async () => {
  if (!(await askConfirm(t('confirmWithdraw'), { okKey: 'withdrawOk', danger: true }))) return;
  const { error } = await sb.rpc('delete_my_account');
  if (error) {
    showAlert(/ACTIVE_MATCH/.test(error.message) ? t('withdrawBlocked') : /시험용/.test(error.message) ? t('testAccount') : `${t('withdrawFail')}: ${error.message}`);
    return;
  }
  await sb.auth.signOut().catch(() => {});
  me = null;
  $('topbar').hidden = true;
  $('notif-panel').hidden = true;
  $('withdraw-box').hidden = true;
  show('view-auth');
  setMsg('li-msg', t('withdrawn'));
};

// ---------- 내 요청 상태별 보기: 전체 / 모집 중 / 매칭 완료 / 지난 요청 ----------
let reqFilter = 'all';
function stOf(r) {
  if (isPast(r)) return 'past';
  return r.status === 'matched' ? 'matched' : 'open';
}
function updateFilterCounts(list) {
  const n = { all: list.length, open: 0, matched: 0, past: 0 };
  list.forEach((r) => { n[stOf(r)] += 1; });
  $('req-filter').querySelectorAll('button').forEach((b) => { b.querySelector('b').textContent = n[b.dataset.f]; });
}
function applyFilter() {
  const box = $('my-requests');
  let shown = 0;
  box.querySelectorAll(':scope > .item').forEach((el) => {
    el.hidden = reqFilter !== 'all' && el.dataset.st !== reqFilter;
    if (!el.hidden) shown += 1;
  });
  box.querySelector(':scope > .filter-empty')?.remove();
  if (!shown && box.querySelector(':scope > .item')) box.insertAdjacentHTML('beforeend', `<div class="empty filter-empty">${t('fNone')}</div>`);
}
$('req-filter').querySelectorAll('button').forEach((b) => {
  b.onclick = () => {
    reqFilter = b.dataset.f;
    $('req-filter').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
    applyFilter();
  };
});
