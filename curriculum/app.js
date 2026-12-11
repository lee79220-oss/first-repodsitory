const $=s=>document.querySelector(s),pad=n=>String(n).padStart(2,'0'),date=d=>`${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`,parse=s=>new Date(s+'T12:00:00'),shift=(s,n)=>{let d=parse(s);d.setDate(d.getDate()+n);return date(d)},esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const KEY='geumsan-planner-v1',subjects=['국어','수학','사회','과학','체육','음악','미술','영어','창의적 체험활동','학교자율시간'];
function defaults(y){return {year:y,school:'금산초등학교',semester:`${y}-08-24`,events:[{id:'sample1',name:'여름방학 (예시)',type:'break',start:`${y}-07-24`,end:`${y}-08-23`,grade:'all'},{id:'sample2',name:'겨울방학 (예시)',type:'break',start:`${y+1}-01-09`,end:`${y+1}-02-28`,grade:'all'},{id:'sample3',name:'현장체험학습 (예시)',type:'trip',start:`${y}-05-12`,end:`${y}-05-12`,grade:'all'}],hours:{},plans:{},revision:0}}
let db;try{db=JSON.parse(localStorage.getItem(KEY))}catch{}if(!db||!db.years)db={years:{2026:defaults(2026)},current:2026};let state=db.years[db.current],month=state.year*12+2,annual=false,editing=null,history=[],selection=null,selectionGesture=null,dragId=null;
function toast(t){$('#toast').textContent=t;$('#toast').classList.remove('hidden');setTimeout(()=>$('#toast').classList.add('hidden'),2600)}
function checkpoint(){history.push(JSON.stringify(db));if(history.length>30)history.shift()}
function save(revise=true){if(revise)state.revision++;db.years[state.year]=state;try{localStorage.setItem(KEY,JSON.stringify(db));$('#saved').textContent='✓ 이 브라우저에 저장됨'}catch{toast('저장 공간이 부족합니다. 백업 파일을 저장하세요.')}render()}
function bounds(){return [state.year+'-03-01',date(new Date(state.year+1,2,0,12))]}
function days(){let [a,b]=bounds(),out=[];for(let s=a;s<=b;s=shift(s,1))out.push(s);return out}
const gradeNumbers = ['1','2','3','4','5','6'];
const eventGradeChoices = [...document.querySelectorAll('#eventGrade input')];
const allGradesChoice = eventGradeChoices[0];
const individualGradeChoices = eventGradeChoices.slice(1);

function setEventGrades(grade) {
  $('#eventGradeError').textContent = '';
  const selected = Array.isArray(grade) ? grade : [grade];
  for (const choice of eventGradeChoices) choice.checked = selected.includes(choice.value);
}
$('#eventGrade').onchange = event => {
  $('#eventGradeError').textContent = '';
  if (event.target === allGradesChoice) {
    if (allGradesChoice.checked) individualGradeChoices.forEach(choice => { choice.checked = false; });
  } else {
    allGradesChoice.checked = false;
  }
};
function selectedEventGrades() {
  if (allGradesChoice.checked) return 'all';
  const grades = individualGradeChoices.filter(choice => choice.checked).map(choice => choice.value);
  if (grades.length === gradeNumbers.length) return 'all';
  return grades.length === 1 ? grades[0] : grades;
}
function validEventGrade(grade) {
  return grade === 'all' || gradeNumbers.includes(grade) ||
    Array.isArray(grade) && grade.length > 0 && new Set(grade).size === grade.length &&
    grade.every(value => gradeNumbers.includes(value));
}
function gradeLabel(grade) {
  if (grade === 'all') return '전체';
  return esc((Array.isArray(grade) ? grade.join('·') : grade) + '학년');
}
function applicable(e,g) {
  return e.grade === 'all' || (Array.isArray(e.grade)
    ? g === 'all' ? gradeNumbers.every(grade => e.grade.includes(grade)) : e.grade.includes(g)
    : e.grade === g);
}
const CLOUD = 'https://nnnocqwdkgeqybfjrigo.supabase.co';
const PUBLIC_KEY = 'sb_publishable_f6B43Lp2zrOgzHwWJ4IjOg_ZaHmAfHf';
const shared = new Map();
let token = '', busy = false, readId = 0;
const schedulePath = year => '/rest/v1/planner_schedules?school_year=eq.' + year;
const eventsForYear = () => shared.get(state.year)?.events ?? [];
const editable = () => !!token && !busy && shared.has(state.year);

async function request(path, {method = 'GET', body, auth = '', returning = false} = {}) {
  const headers = {apikey: PUBLIC_KEY};
  if (auth) headers.Authorization = 'Bearer ' + auth;
  if (body) headers['Content-Type'] = 'application/json';
  if (returning) headers.Prefer = 'return=representation';
  const res = await fetch(CLOUD + path, {
    method, headers, cache: 'no-store', body: body && JSON.stringify(body)
  });
  if (!res.ok) throw new Error(String(res.status));
  return res.json();
}

function updateCloudControls() {
  for (const selector of ['#school', '#semester', '#undo']) $(selector).disabled = !token;
  $('#add').disabled = !editable();
  $('#cloudImport').hidden = !token;
  $('#cloudImport').disabled = !editable();
  $('#cloudLogin').textContent = token ? '로그아웃' : '편집자 로그인';
  $('#cloudStatus').textContent = busy ? '공유 일정 저장 중' : !shared.has(state.year) ?
    '공유 일정 불러오는 중' : token ? '공유 일정 편집 가능' : '공유 일정 보기 전용';
}
async function readSchedule() {
  const year = state.year, id = ++readId;
  updateCloudControls();
  try {
    const [row] = await request(schedulePath(year) + '&select=events');
    if (id !== readId || year !== state.year) return;
    shared.set(year, {exists: !!row, events: row?.events ?? []});
    render();
  } catch {
    if (id === readId) $('#cloudStatus').textContent = '공유 일정 불러오기 실패. 새로고침해 주세요.';
  }
}
async function writeSchedule(events, message) {
  if (!editable()) return;
  const year = state.year, snapshot = shared.get(year);
  busy = true;
  ++readId;
  updateCloudControls();
  try {
    // Compare the stored snapshot to avoid losing concurrent edits.
    const [row] = snapshot.exists
      ? await request(schedulePath(year) + '&events=eq.' + encodeURIComponent(JSON.stringify(snapshot.events)), {
          method: 'PATCH', auth: token, body: {events}, returning: true
        })
      : await request('/rest/v1/planner_schedules', {
          method: 'POST', auth: token, body: {school_year: year, events}, returning: true
        });
    if (!row) throw new Error('409');
    shared.set(year, {exists: true, events: row.events});
    if (state.year === year) { state.revision++; save(false); }
    toast(message);
    return true;
  } catch (error) {
    if (error.message === '401') { token = ''; curriculumReady = false; curriculumStatus(''); }
    toast(error.message === '409' ? '다른 편집자의 변경을 불러왔습니다. 확인 후 다시 편집하세요.' :
      '공유 일정 저장에 실패했습니다. 연결과 편집 권한을 확인하세요.');
    return false;
  } finally {
    busy = false;
    // The write response already contains the authoritative schedule.
    // Refresh only after a failure or if the user navigated to a different year.
    if (state.year !== year || shared.get(year) === snapshot) await readSchedule();
    else render();
  }
}

const curriculumPath = '/rest/v1/planner_curriculum';
let curriculumRevision = null, curriculumReady = false, curriculumBusy = false;
function curriculumPayload() {
  return {
    references: db.references ?? {},
    activities: db.activities ?? {},
    allocations: db.allocations ?? {},
    years: Object.fromEntries(Object.entries(db.years)
      .filter(([,year]) => Object.keys(year.plans).length || Object.keys(year.hours).length)
      .map(([key,year]) => [key,{plans:year.plans,hours:year.hours}]))
  };
}
function canonicalCurriculum(value) {
  if (Array.isArray(value)) return value.map(canonicalCurriculum);
  if (value && typeof value === 'object') return Object.fromEntries(
    Object.keys(value).sort().map(key => [key,canonicalCurriculum(value[key])])
  );
  return value;
}
function hasCurriculum(payload) {
  return Object.values(payload).some(value => Object.keys(value).length);
}
function curriculumStatus(message) {
  $('#curriculumSync').hidden = !token;
  $('#curriculumSave').disabled = !curriculumReady || curriculumBusy;
  $('#curriculumLoad').disabled = curriculumBusy;
  $('#curriculumSyncStatus').textContent = message;
}
function applyCurriculum(payload) {
  checkpoint();
  for (const key of ['references','activities','allocations']) db[key] = payload[key] ?? {};
  for (const key of new Set([...Object.keys(db.years), ...Object.keys(payload.years ?? {})])) {
    const year = db.years[key] ??= defaults(Number(key));
    year.hours = payload.years?.[key]?.hours ?? {};
    year.plans = payload.years?.[key]?.plans ?? {};
  }
  save(false);
}
async function loadCurriculum({initial = false} = {}) {
  if (!token || curriculumBusy) return;
  const auth = token;
  curriculumBusy = true;
  curriculumStatus('서버 자료 확인 중');
  let status = '서버 자료를 불러오지 못했습니다.';
  try {
    const [row] = await request(curriculumPath+'?id=eq.1&select=revision,payload',{auth});
    if (auth !== token) return;
    const local = curriculumPayload();
    if (row && hasCurriculum(local) && JSON.stringify(canonicalCurriculum(row.payload)) !== JSON.stringify(canonicalCurriculum(local))) {
      if (initial || !confirm('이 브라우저의 편성 자료를 서버 자료로 바꿀까요? 필요한 자료는 먼저 백업 저장하세요.')) {
        status = '이 브라우저와 서버의 자료가 다릅니다. 서버 불러오기를 선택하세요.';
        return;
      }
    }
    if (row) applyCurriculum(row.payload);
    curriculumRevision = row?.revision ?? null;
    curriculumReady = true;
    status = row ? '서버 자료를 불러왔습니다.' : '서버 자료가 없습니다. 편성 자료를 저장할 수 있습니다.';
  } catch {
    curriculumReady = false;
  } finally {
    curriculumBusy = false;
    if (auth === token) curriculumStatus(status);
  }
}
$('#curriculumLoad').onclick = () => loadCurriculum();
$('#curriculumSave').onclick = async () => {
  if (!token || !curriculumReady || curriculumBusy) return;
  const auth = token, payload = curriculumPayload();
  if (!hasCurriculum(payload)) return curriculumStatus('저장할 편성 자료가 없습니다.');
  curriculumBusy = true;
  curriculumStatus('편성 자료 서버 저장 중');
  let status = '서버 저장에 실패했습니다. 입력 자료는 이 브라우저에 있습니다.';
  try {
    const revision = curriculumRevision === null ? 1 : curriculumRevision + 1;
    const [row] = curriculumRevision === null
      ? await request(curriculumPath,{method:'POST',body:{id:1,revision,payload},auth,returning:true})
      : await request(curriculumPath+'?id=eq.1&revision=eq.'+curriculumRevision,{
          method:'PATCH',body:{revision,payload},auth,returning:true
        });
    if (auth !== token) return;
    if (!row) throw new Error('409');
    curriculumRevision = row.revision;
    status = '시수 배정과 연간 교육과정을 서버에 저장했습니다.';
  } catch (error) {
    if (error.message === '409') {
      curriculumReady = false;
      status = '다른 기기에서 서버 자료를 변경했습니다. 이 브라우저 자료를 백업한 뒤 서버에서 불러오세요.';
    }
  } finally {
    curriculumBusy = false;
    if (auth === token) curriculumStatus(status);
  }
};

$('#cloudLogin').onclick = () => {
  if (token) { token = ''; curriculumReady = false; curriculumStatus(''); render(); return; }
  $('#cloudForm').reset();
  $('#cloudDialog').showModal();
};
$('#cloudCancel').onclick = () => $('#cloudDialog').close();
$('#cloudForm').onsubmit = async event => {
  event.preventDefault();
  const submit = $('#cloudSubmit');
  submit.disabled = true;
  try {
    const session = await request('/auth/v1/token?grant_type=password', {
      method: 'POST', body: {email: $('#cloudEmail').value.trim(), password: $('#cloudPassword').value}
    });
    const editors = await request('/rest/v1/planner_editors?select=user_id', {auth: session.access_token});
    if (!editors.some(editor => editor.user_id === session.user.id)) {
      $('#cloudError').textContent = '이 계정에는 편집 권한이 없습니다.';
      return;
    }
    token = session.access_token;
    curriculumReady = false;
    $('#cloudDialog').close();
    await Promise.all([readSchedule(),loadCurriculum({initial:true})]);
  } catch {
    $('#cloudError').textContent = '로그인하지 못했습니다. 이메일과 비밀번호를 확인하세요.';
  } finally {
    $('#cloudPassword').value = '';
    submit.disabled = false;
  }
};
$('#cloudDialog').addEventListener('close', () => { $('#cloudError').textContent = ''; });
$('#cloudImport').onclick = () => {
  if (!editable()) return;
  const existing = eventsForYear(), ids = new Set(existing.map(event => event.id));
  const additions = state.events.filter(event => !ids.has(event.id) && !/^sample[123]$/.test(event.id));
  if (!additions.length) return toast('추가할 이 브라우저 일정이 없습니다.');
  if (confirm(state.year + '학년도 일정 ' + additions.length + '건을 공개 달력에 올릴까요?')) {
    writeSchedule([...existing, ...additions], '기존 일정을 공개 달력에 추가했습니다.');
  }
};
window.addEventListener('focus', () => {
  if (!busy && !$('#editor').open && !$('#cloudDialog').open) readSchedule();
});

function allEvents(){let official=academicPublicHolidays(state.year);return [...official,...eventsForYear().filter(e=>!official.some(h=>e.type==='holiday'&&e.start===h.start&&e.end===h.end&&e.name===h.name))]}
function eventsOn(s,g){return allEvents().filter(e=>e.start<=s&&e.end>=s&&applicable(e,g))}
function teaching(s,g){let ev=eventsOn(s,g);if(ev.some(e=>['off','break','holiday'].includes(e.type)))return false;let w=parse(s).getDay();return (w>0&&w<6)||ev.some(e=>e.type==='school')}
function summary(g){let all=days(),open=all.filter(s=>teaching(s,g)),week=Array(7).fill(0);open.forEach(s=>week[parse(s).getDay()]++);return {all,open,week,first:open.filter(s=>s<state.semester).length,second:open.filter(s=>s>=state.semester).length}}
function render(){updateCloudControls();let g=$('#grade').value||'all',s=summary(g);$('#stats').innerHTML=[['연간 수업일수',s.open.length+'일'],['1학기 / 2학기',s.first+' / '+s.second+'일'],['휴업일수',s.all.length-s.open.length+'일'],['등록된 일정',eventsForYear().length+'건']].map(([a,b])=>`<div class="stat"><small>${a}</small><b>${b}</b></div>`).join('');$('#school').value=state.school;$('#semester').value=state.semester;renderCalendar();$('#weekStats').innerHTML=['일','월','화','수','목','금','토'].map((v,i)=>`<div style="display:flex;justify-content:space-between;padding:5px"><span>${v}요일</span><b>${s.week[i]}일</b></div>`).join('');renderHours();renderPlan()}
function calendarHTML(y,m,mini=false){let first=new Date(y,m,1,12),start=new Date(y,m,1-first.getDay(),12),count=Math.ceil((first.getDay()+new Date(y,m+1,0).getDate())/7)*7,g=$('#grade').value;let html='<div class="grid">'+['일','월','화','수','목','금','토'].map(x=>`<div class="weekday">${x}</div>`).join('');for(let i=0;i<count;i++){let d=new Date(start);d.setDate(start.getDate()+i);let s=date(d),inside=d.getMonth()===m,ev=allEvents().filter(e=>e.start<=s&&e.end>=s&&(g==='all'||applicable(e,g)));html+=`<div class="day ${inside?'':'out'} ${[0,6].includes(d.getDay())?'weekend':''} ${teaching(s,g)?'':'closed'} ${ev.some(e=>e.type==='holiday')?'public-holiday':''}" data-date="${s}" title="${esc(ev.map(e=>e.name).join(' · '))}"><span class="number">${d.getDate()}</span>${ev.map(e=>`<span class="chip ${e.type}" data-id="${esc(e.id)}" draggable="${editable()&&e.type!=='holiday'&&!e.official}" title="${esc(e.name)}">${e.type==='holiday'?'🔒 ':''}${esc(e.name)}${e.grade==='all'?'':' · '+gradeLabel(e.grade)}</span>`).join('')}</div>`}return html+'</div>'}
function renderCalendar(){selection=null;selectionGesture=null;let y=Math.floor(month/12),m=month%12;$('#monthTitle').textContent=annual?state.year+'학년도':`${y}년 ${m+1}월`;$('#view').textContent=annual?'월별 보기':'학년도 전체 보기';$('#calendarGrid').innerHTML=annual?'<div class="annual">'+Array.from({length:12},(_,i)=>{let n=state.year*12+2+i;return `<div class="mini" data-month="${n}"><h3>${Math.floor(n/12)}년 ${n%12+1}월</h3>${calendarHTML(Math.floor(n/12),n%12,true)}</div>`}).join('')+'</div>':calendarHTML(y,m);let ev=allEvents().filter(e=>annual||(e.start<=date(new Date(y,m+1,0,12))&&e.end>=date(new Date(y,m,1,12)))).filter(e=>$('#grade').value==='all'||applicable(e,$('#grade').value)).sort((a,b)=>a.start.localeCompare(b.start));$('#eventList').innerHTML=ev.length?ev.map(e=>`<div class="listitem" data-id="${esc(e.id)}">${e.official||!editable()?'':'<button type="button" class="event-delete" data-delete>삭제</button>'}<b>${e.official?'🔒 ':''}${esc(e.name)}</b><small>${e.start.slice(5)}${e.start===e.end?'':' ~ '+e.end.slice(5)} · ${gradeLabel(e.grade)}</small></div>`).join(''):'<p class="muted">등록된 일정이 없습니다.</p>'}
function edit(id,start,end){if(!editable())return;if(allEvents().some(e=>e.id===id&&e.official)){toast('자동 반영된 공휴일입니다. 날짜 변경·삭제는 잠겨 있습니다.');return}editing=id;let e=eventsForYear().find(e=>e.id===id);$('#editorTitle').textContent=e?'일정 수정':'일정 등록';$('#name').value=e?.name||'';$('#type').value=e?.type||'event';$('#start').value=e?.start||start;$('#end').value=e?.end||end||start;setEventGrades(e?.grade||$('#grade').value);$('#delete').classList.toggle('hidden',!e);$('#editor').showModal()}
$('#calendarGrid').addEventListener('click',e=>{if(annual){let mini=e.target.closest('.mini');if(mini){month=+mini.dataset.month;annual=false;renderCalendar()}return}let chip=e.target.closest('[data-id]');if(chip)edit(chip.dataset.id);});
const calendarGrid = $('#calendarGrid');
function showSelection(range) {
  const dates = range ? [range.start, range.end].sort() : [];
  calendarGrid.querySelectorAll('[data-date]').forEach(cell => {
    const day = cell.dataset.date;
    cell.classList.toggle('selected', !!range && day >= dates[0] && day <= dates[1]);
  });
}
calendarGrid.addEventListener('pointerdown', event => {
  if (!editable() || annual || selectionGesture || event.target.closest('[data-id]') || event.button !== 0) return;
  const cell = event.target.closest('[data-date]');
  if (!cell) return;
  const day = cell.dataset.date;
  selectionGesture = {
    pointerId: event.pointerId,
    start: day,
    end: day,
    wasSelected: cell.classList.contains('selected'),
    moved: false
  };
  if (!selectionGesture.wasSelected) showSelection(selectionGesture);
});
document.addEventListener('pointermove', event => {
  if (selectionGesture?.pointerId !== event.pointerId) return;
  const cell = document.elementFromPoint(event.clientX, event.clientY)?.closest('[data-date]');
  if (!cell || !calendarGrid.contains(cell) || cell.dataset.date === selectionGesture.end) return;
  selectionGesture.end = cell.dataset.date;
  selectionGesture.moved = true;
  showSelection(selectionGesture);
});
document.addEventListener('pointerup', event => {
  if (selectionGesture?.pointerId !== event.pointerId) return;
  const { start, end, wasSelected, moved } = selectionGesture;
  selectionGesture = null;
  selection = !moved && wasSelected ? null : { start, end };
  showSelection(selection);
});
document.addEventListener('pointercancel', event => {
  if (selectionGesture?.pointerId !== event.pointerId) return;
  selectionGesture = null;
  showSelection(selection);
});
$('#calendarGrid').addEventListener('dragstart',e=>{let chip=e.target.closest('[data-id]');if(chip){dragId=chip.dataset.id;e.dataTransfer.setData('text/plain',dragId)}});
$('#calendarGrid').addEventListener('dragover',e=>{if(!annual)e.preventDefault()});
$('#calendarGrid').addEventListener('drop',e=>{e.preventDefault();let cell=e.target.closest('[data-date]'),ev=eventsForYear().find(x=>x.id===e.dataTransfer.getData('text/plain'));if(!editable()||!cell||!ev||ev.type==='holiday')return;let delta=Math.round((parse(cell.dataset.date)-parse(ev.start))/86400000),newEnd=shift(ev.end,delta),[a,b]=bounds();if(cell.dataset.date<a||newEnd>b)return toast('학년도 범위 안으로 이동하세요.');writeSchedule(eventsForYear().map(item=>item.id===ev.id?{...item,start:cell.dataset.date,end:newEnd}:item),'일정을 이동했습니다.')});
$('#eventList').onclick = event => {
  const row = event.target.closest('[data-id]');
  if (!row) return;
  if (event.target.closest('[data-delete]')) {
    const item = eventsForYear().find(item => item.id === row.dataset.id);
    if (item && confirm(`‘${item.name}’ 일정을 삭제할까요?`)) deleteEvent(item.id);
    return;
  }
  edit(row.dataset.id);
};
$('#eventForm').onsubmit=e=>{e.preventDefault();if(!editable())return;let start=$('#start').value,end=$('#end').value,[a,b]=bounds();if(start>end||start<a||end>b)return toast('학년도 안의 올바른 기간을 선택하세요.');const grade=selectedEventGrades();if(!grade.length){$('#eventGradeError').textContent='대상 학년을 하나 이상 선택하세요.';return;}let item={id:editing||crypto.randomUUID(),name:$('#name').value.trim(),type:$('#type').value,start,end,grade};if(!item.name)return;const events=eventsForYear();if(editing&&!events.some(x=>x.id===editing))return;$('#editor').close();writeSchedule(editing?events.map(x=>x.id===editing?item:x):[...events,item],'공유 일정을 저장했습니다.')};
async function deleteEvent(id) {
  const events = eventsForYear();
  if (!editable() || !events.some(item => item.id === id)) return;
  const dialog = $('#editor');
  const fromDialog = dialog.open;
  if (fromDialog) dialog.close();
  const saved = await writeSchedule(events.filter(item => item.id !== id), '공유 일정을 삭제했습니다.');
  if (!saved && fromDialog && editable() && eventsForYear().some(item => item.id === id)) {
    edit(id);
    $('#editorTitle').textContent = '일정 수정 · 삭제 실패';
  }
}
$('#delete').onclick = () => deleteEvent(editing);
$('#add').onclick = () => {
  if (selection) {
    const dates = [selection.start, selection.end].sort();
    edit(null, ...dates);
    return;
  }
  edit(null, `${Math.floor(month / 12)}-${pad(month % 12 + 1)}-01`);
};
$('#prev').onclick=()=>{month=Math.max(state.year*12+2,month-1);renderCalendar()};$('#next').onclick=()=>{month=Math.min(state.year*12+13,month+1);renderCalendar()};$('#view').onclick=()=>{annual=!annual;renderCalendar()};$('#grade').onchange=render;
for(let y=2025;y<=2035;y++)$('#year').add(new Option(y+'학년도',y));$('#year').value=state.year;['grade','planGrade'].forEach(id=>{for(let g=1;g<=6;g++)$('#'+id).add(new Option(g+'학년',String(g)))});
$('#year').onchange=()=>{checkpoint();db.current=+$('#year').value;state=db.years[db.current]||defaults(db.current);month=state.year*12+2;save(false);readSchedule()};$('#school').onchange=()=>{if(!token){$('#school').value=state.school;return;}checkpoint();state.school=$('#school').value;save(false)};$('#semester').onchange=()=>{if(!token){$('#semester').value=state.semester;return;}let v=$('#semester').value,[a,b]=bounds();if(v<a||v>b){$('#semester').value=state.semester;return toast('학년도 안의 날짜를 선택하세요.')}checkpoint();state.semester=v;save()};
$('#undo').onclick=()=>{if(!token)return;if(!history.length)return toast('취소할 변경이 없습니다.');db=JSON.parse(history.pop());state=db.years[db.current];$('#year').value=state.year;month=Math.min(Math.max(month,state.year*12+2),state.year*12+13);save(false);readSchedule();toast('이전 상태로 복구했습니다.')};
function download(name,text,type){let a=document.createElement('a');a.href=URL.createObjectURL(new Blob([text],{type}));a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)}
$('#backup').onclick = async () => {
  if (!token) return toast('전체 자료를 백업하려면 편집자로 로그인하세요.');
  if (busy || curriculumBusy) return toast('서버 저장이 끝난 뒤 백업하세요.');
  const auth = token;
  const button = $('#backup');
  button.disabled = true;
  try {
    const editors = await request('/rest/v1/planner_editors?select=user_id',{auth});
    if (!editors.length) throw Error('editor');
    const [schedules, curriculum] = await Promise.all([
      request('/rest/v1/planner_schedules?select=school_year,events&order=school_year.asc'),
      request(curriculumPath+'?id=eq.1&select=revision,payload',{auth})
    ]);
    if (auth !== token) return;
    const archive = {
      format:'curriculum-planner-full', version:1, exportedAt:new Date().toISOString(),
      browser:db, server:{schedules,curriculum:curriculum[0] ?? null}
    };
    download('교육과정-전체백업-'+date(new Date())+'.json',JSON.stringify(archive,null,2),'application/json');
    toast('전체 학사일정과 편성 자료를 백업했습니다.');
  } catch {
    toast('전체 백업에 실패했습니다. 로그인 및 서버 연결을 확인해 주세요.');
  } finally {
    button.disabled = false;
  }
};$('#restore').onclick=()=>$('#file').click();
function validateDb(x){if(!x||!x.years||!x.years[x.current])throw Error();for(let [y,s]of Object.entries(x.years)){if(!Number.isInteger(+y)||+y<2025||+y>2035||s.year!==+y||!Array.isArray(s.events)||typeof s.school!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(s.semester)||!s.hours||!s.plans)throw Error();let a=y+'-03-01',b=date(new Date(+y+1,2,0,12));if(s.semester<a||s.semester>b)throw Error();for(let e of s.events){if(typeof e.id!=='string'||typeof e.name!=='string'||!['event','trip','off','break','holiday','school'].includes(e.type)||!validEventGrade(e.grade)||![e.start,e.end].every(v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&date(parse(v))===v)||e.start<a||e.end>b||e.start>e.end)throw Error()}for(let rows of Object.values(s.hours)){if(!Array.isArray(rows)||rows.some(r=>typeof r.name!=='string'||!Number.isFinite(r.target)||r.target<0||!Array.isArray(r.week)||r.week.length!==7||r.week.some(v=>!Number.isInteger(v)||v<0||v>10)))throw Error()}for(let p of Object.values(s.plans)){if(!Array.isArray(p.rows)||p.rows.some(r=>typeof r.date!=='string'||typeof r.subject!=='string'||typeof r.unit!=='string'||typeof r.lesson!=='number'))throw Error()}}return x}
function unpackBackup(archive) {
  if (archive?.format !== 'curriculum-planner-full') return validateDb(archive);
  if (archive.version !== 1 || !Array.isArray(archive.server?.schedules)) throw Error('backup format');
  const restored = validateDb(archive.browser);
  for (const row of archive.server.schedules) {
    if (!Number.isInteger(row.school_year) || row.school_year < 2025 || row.school_year > 2035 || !Array.isArray(row.events)) throw Error('backup schedule');
    const year = restored.years[row.school_year] ??= defaults(row.school_year);
    // Keep the actual server schedule and locally saved events available for explicit import.
    const saved = new Map(year.events.map(event => [event.id,event]));
    for (const event of row.events) saved.set(event.id,event);
    year.events = [...saved.values()];
  }
  const cloud = archive.server.curriculum?.payload;
  if (cloud) {
    const local = {
      references:restored.references ?? {},activities:restored.activities ?? {},allocations:restored.allocations ?? {},
      years:Object.fromEntries(Object.entries(restored.years)
        .filter(([,year])=>Object.keys(year.plans).length||Object.keys(year.hours).length)
        .map(([key,year])=>[key,{plans:year.plans,hours:year.hours}]))
    };
    const same = JSON.stringify(canonicalCurriculum(local)) === JSON.stringify(canonicalCurriculum(cloud));
    if (same || !hasCurriculum(local) || confirm('백업에 서버 편성 자료와 브라우저 자료가 들어 있습니다. 서버 저장본을 불러올까요? 취소하면 브라우저 저장본을 불러옵니다.')) {
      for (const key of ['references','activities','allocations']) restored[key]=cloud[key]??{};
      for (const key of new Set([...Object.keys(restored.years),...Object.keys(cloud.years??{})])) {
        if (!/^20(2[5-9]|3[0-5])$/.test(key)) throw Error('backup year');
        const year=restored.years[key]??=defaults(Number(key));
        year.hours=cloud.years?.[key]?.hours??{};
        year.plans=cloud.years?.[key]?.plans??{};
      }
    }
  }
  return validateDb(restored);
}
$('#file').onchange=async()=>{try{let x=unpackBackup(JSON.parse(await $('#file').files[0].text()));checkpoint();db=x;state=db.years[db.current];$('#year').value=state.year;month=state.year*12+2;save(false);readSchedule();toast('백업을 브라우저에 불러왔습니다. 서버에 반영하려면 일정 추가 또는 편성 자료 서버 저장을 사용하세요.')}catch{toast('올바른 교육과정 백업 파일이 아닙니다.')}$('#file').value=''};
const subjectGroups = [
  ['국어', ['국어'], 408, 408],
  ['사회/도덕', ['사회','도덕'], 272, 272],
  ['수학', ['수학'], 272, 272],
  ['과학/실과', ['과학','실과'], 204, 340],
  ['체육', ['체육'], 204, 204],
  ['예술(음악/미술)', ['음악','미술'], 272, 272],
  ['영어', ['영어'], 136, 204]
];
const primaryGroups = [
  ['국어', ['국어'], 482], ['수학', ['수학'], 256],
  ['바른 생활', ['바른 생활'], 144], ['슬기로운 생활', ['슬기로운 생활'], 224],
  ['즐거운 생활', ['즐거운 생활'], 400]
];
const groupsForGrade = grade => grade <= 2 ? primaryGroups : subjectGroups;
const bands = [1, 3, 5];
const experienceLabel = '창의적 체험활동';
function baselineDefinitions(band) {
  return new Map([
    ...groupsForGrade(band).map(group => [group[0], group[band === 5 ? 3 : 2]]),
    [experienceLabel, band === 1 ? 238 : 204]
  ]);
}
const experience = ['자율·자치활동','동아리활동','진로활동'];
const exampleActivities = {
  3: ['씨름아 놀자','체육'], 4: ['고흥 탐구 생활','사회/도덕'],
  5: ['바닷가 지킴이','과학/실과'], 6: ['소록도 희망 프로젝트','사회/도덕']
};
const sumHours = values => values.reduce((sum, value) => sum + value, 0);
const hoursNumber = value => Number.isInteger(value) && value >= 0 && value <= 3000 ? value : 0;
const gradeKey = (year, grade) => year + '-' + grade;
const allocation = (year, grade, term) => db.allocations?.[gradeKey(year, grade)]?.[term] ?? {};
const subjectNames = (group, grade) => group[0] === '과학/실과' && grade < 5 ? ['과학'] : group[1];
function activity(year, grade) {
  if (year < 2026 || grade < 3) return {name:'', group:''};
  const example = year === 2026 ? exampleActivities[grade] : null;
  return db.activities?.[gradeKey(year, grade)] ?? {name: example?.[0] ?? '', group: example?.[1] ?? ''};
}
function referenceHours(band, label, fallback) {
  return hoursNumber(db.references?.[state.year]?.[band]?.[label] ?? fallback);
}
function hourInput(value, label, attrs) {
  return '<input type="number" min="0" max="3000" step="1" aria-label="' + esc(label) + '" value="' +
    (value ?? '') + '" ' + attrs + '>';
}
const activityYearSelect = $('#activityYear');
for (let year = 2026; year <= 2036; year++) {
  activityYearSelect.add(new Option(year+'학년도', String(year)));
}
activityYearSelect.value = String(Math.max(2026, state.year));
activityYearSelect.onchange = renderHours;

function renderHours() {
  const focusGrade = Number($('#cohortGrade').value);
  const band = focusGrade - (focusGrade + 1) % 2;
  const bandGroups = groupsForGrade(band);
  const firstYear = state.year - (focusGrade - band);
  const members = [band, band + 1].map((grade, index) => {
    const year = firstYear + index;
    return {grade, year, activity: activity(year, grade)};
  });
  const definitions = bands.map(baselineDefinitions);
  const baseline = [...baselineDefinitions(band)].map(([label, fallback]) => referenceHours(band, label, fallback));
  const labels = [...new Set(definitions.flatMap(definition => [...definition.keys()]))]
    .filter(label => label !== experienceLabel).concat(experienceLabel);
  const heading = bands.map(group => '<th>'+group+'~'+(group+1)+'학년군</th>').join('');
  const totalRow = (label, includeExperience) => '<tr class="hours-total"><th>'+label+'</th>'+
    bands.map((group,i) => '<td>'+sumHours([...definitions[i]]
      .filter(([name])=>includeExperience || name!==experienceLabel)
      .map(([name,fallback])=>referenceHours(group,name,fallback))).toLocaleString('ko-KR')+'</td>').join('')+'</tr>';
  $('#baselineTable').innerHTML = '<thead><tr><th>구분</th>'+heading+'</tr></thead><tbody>'+
    labels.map(label => '<tr><th scope="row">'+esc(label)+'</th>'+bands.map((group,i) => {
      const fallback = definitions[i].get(label);
      if (fallback === undefined) return '<td aria-label="해당 없음">–</td>';
      return '<td class="hours-entry">'+hourInput(referenceHours(group,label,fallback), group+'~'+(group+1)+'학년군 '+label,
        'data-reference="'+esc(label)+'" data-band="'+group+'"')+'</td>';
    }).join('')+'</tr>').join('')+
    totalRow('교과 소계',false)+totalRow('학년군별 총 수업 시간 수',true)+'</tbody>';
  const activityYear = Number(activityYearSelect.value);
  $('#activitiesTable').innerHTML = '<thead><tr><th>학년</th><th>학교자율시간 활동명</th><th>교과군</th><th>1학기 시수</th><th>2학기 시수</th></tr></thead><tbody>'+
    [3,4,5,6].map(grade => {
      const entry = activity(activityYear, grade);
      return '<tr><th scope="row">'+grade+'학년</th><td class="hours-entry"><input aria-label="'+grade+'학년 활동명" maxlength="60" data-activity="name" data-grade="'+grade+'" value="'+esc(entry.name)+'"></td>'+
        '<td class="hours-entry"><select aria-label="'+grade+'학년 교과군" data-activity="group" data-grade="'+grade+'"><option value="">교과군 선택</option>'+
        subjectGroups.map(([label])=>'<option'+(entry.group===label?' selected':'')+'>'+esc(label)+'</option>').join('')+'</select></td>' + [1,2].map(term =>
          '<td class="hours-entry">'+hourInput(allocation(activityYear,grade,term)['자율시간'], grade+'학년 '+term+'학기 학교자율시간',
            'data-hours="자율시간" data-year="'+activityYear+'" data-grade="'+grade+'" data-term="'+term+'"'+(entry.group ? '' : ' disabled'))+'</td>'
        ).join('')+'</tr>';
    }).join('')+'</tbody>';
  $('#allocationTitle').textContent = band+'~'+(band+1)+'학년군 시간 배당';
  const groups = bandGroups.map(group => ({
    label: group[0],
    columns: [
      ...subjectNames(group,band).map(name=>({key:name,label:name})),
      ...members.filter(member=>member.activity.group===group[0]).map(member=>({
        key:'자율시간', grade:member.grade, label:member.activity.name || member.grade+'학년 학교자율시간'
      }))
    ]
  }));
  const totals = Array(groups.length).fill(0);
  let experienceTotal = 0;
  const termRows = members.flatMap(({grade, year}) => [1,2].map(term => {
    const values = allocation(year,grade,term);
    const cells = groups.flatMap((group,i) => group.columns.map(col => {
      if (col.grade && col.grade !== grade) return '<td aria-label="해당 없음">–</td>';
      totals[i] += hoursNumber(values[col.key]);
      return '<td class="hours-entry">'+hourInput(values[col.key],grade+'학년 '+term+'학기 '+col.label,
        'data-hours="'+esc(col.key)+'" data-year="'+year+'" data-grade="'+grade+'" data-term="'+term+'"')+'</td>';
    })).join('');
    const subjectTotal = sumHours(groups.flatMap(group=>group.columns.filter(col=>!col.grade||col.grade===grade).map(col=>hoursNumber(values[col.key]))));
    const expTotal = sumHours(experience.map(key=>hoursNumber(values[key])));
    experienceTotal += expTotal;
    const expCells = experience.map(key=>'<td class="hours-entry">'+hourInput(values[key],grade+'학년 '+term+'학기 '+key,
      'data-hours="'+key+'" data-year="'+year+'" data-grade="'+grade+'" data-term="'+term+'"')+'</td>').join('');
    return '<tr><th scope="row">'+grade+'학년 ('+year+')</th><th>'+term+'학기</th>'+cells+
      '<td class="hours-total">'+subjectTotal+'</td>'+expCells+'<td class="hours-total">'+expTotal+'</td><td class="hours-total">'+(subjectTotal+expTotal)+'</td></tr>';
  })).join('');
  function totalsRow(label, subjectValues, exp, difference = false) {
    const display = value => difference && value > 0 ? '+'+value.toLocaleString('ko-KR') : value.toLocaleString('ko-KR');
    const subjectsTotal = sumHours(subjectValues);
    return '<tr class="hours-total"><th colspan="2" scope="row">'+label+'</th>'+
      groups.map((group,i)=>'<td colspan="'+group.columns.length+'">'+display(subjectValues[i])+'</td>').join('')+
      '<td>'+display(subjectsTotal)+'</td><td colspan="4">'+display(exp)+'</td><td>'+display(subjectsTotal+exp)+'</td></tr>';
  }
  $('#hoursTable').innerHTML = '<thead><tr><th colspan="2" rowspan="2">구분</th>'+
    groups.map(group=>'<th colspan="'+group.columns.length+'">'+esc(group.label)+'</th>').join('')+
    '<th rowspan="2">교과 계</th><th colspan="4">창의적 체험활동</th><th rowspan="2">총계</th></tr><tr>'+
    groups.flatMap(group=>group.columns).map(col=>'<th>'+esc(col.label)+'</th>').join('')+
    experience.map(label=>'<th>'+label+'</th>').join('')+'<th>창체 계</th></tr></thead><tbody>'+termRows+
    totalsRow('편성시수',totals,experienceTotal)+totalsRow('기준시수',baseline.slice(0,-1),baseline.at(-1))+
    totalsRow('증감시수',totals.map((n,i)=>n-baseline[i]),experienceTotal-baseline.at(-1),true)+'</tbody>';
}
$('#cohortGrade').onchange = renderHours;
$('#baselineTable').onchange = ({target}) => {
  const {reference,band} = target.dataset;
  if (reference === undefined || !target.validity.valid) return renderHours();
  const label = reference;
  checkpoint();
  const yearly = (db.references ??= {})[state.year] ??= {};
  (yearly[band] ??= {})[label] = Number(target.value);
  save(false);
};
$('#activitiesTable').onchange = ({target}) => {
  const {activity: field, grade} = target.dataset;
  if (target.dataset.hours) return saveAllocatedHours(target);
  if (!field) return;
  const year = Number(activityYearSelect.value);
  checkpoint();
  (db.activities ??= {})[gradeKey(year,grade)] = {...activity(year,grade), [field]:target.value.trim()};
  saveHoursForYear(year);
};
$('#hoursTable').onchange = ({target}) => saveAllocatedHours(target);
function saveAllocatedHours(target) {
  const {hours,year,grade,term} = target.dataset;
  if (!hours || !target.validity.valid) return renderHours();
  checkpoint();
  const gradeHours = (db.allocations ??= {})[gradeKey(year,grade)] ??= {};
  (gradeHours[term] ??= {})[hours] = Number(target.value);
  saveHoursForYear(Number(year));
}
function saveHoursForYear(year) {
  if (year !== state.year && db.years[year]) db.years[year].revision++;
  save(year === state.year);
}

function draftRows(grade) {
  const dates = summary(String(grade)).open;
  const results = [], counts = new Map();
  function add(date, subject) {
    const lesson = (counts.get(subject) ?? 0) + 1;
    counts.set(subject,lesson);
    results.push({date,subject,lesson,unit:''});
  }
  const hasAllocation = db.allocations?.[gradeKey(state.year,grade)];
  if (!hasAllocation) {
    for (const day of dates) for (const row of state.hours[grade] ?? [])
      for (let i=0;i<row.week[parse(day).getDay()];i++) add(day,row.name);
    return results;
  }
  const entry = activity(state.year,grade);
  const subjects = [...groupsForGrade(grade).flatMap(group=>subjectNames(group,grade)), ...experience];
  if (entry.group) subjects.push('자율시간');
  for (const term of [1,2]) {
    const termDates = dates.filter(day=>term===1 ? day<state.semester : day>=state.semester);
    const values = allocation(state.year,grade,term);
    if (!termDates.length && subjects.some(subject=>hoursNumber(values[subject]))) return null;
    termDates.forEach((day,index) => {
      for (const subject of subjects) {
        const total = hoursNumber(values[subject]);
        const lessons = Math.floor((index+1)*total/termDates.length)-Math.floor(index*total/termDates.length);
        for (let i=0;i<lessons;i++) add(day,subject==='자율시간' ? entry.name || '학교자율시간' : subject);
      }
    });
  }
  return results;
}
$('#generate').onclick = () => {
  const grade = $('#planGrade').value;
  const out = draftRows(Number(grade));
  if (!out) return toast('수업일이 없는 학기가 있습니다. 학사일정을 확인하세요.');
  if (!out.length) return toast('시수 배정에서 학년·학기별 시수를 먼저 입력하세요.');
  if (state.plans[grade]?.rows.some(row=>row.unit) && !confirm('기존 단원·활동 입력을 포함한 초안을 교체합니다. 백업 후 진행하세요.')) return;
  checkpoint();
  state.plans[grade] = {revision:state.revision,holidayVersion:HOLIDAY_VERSION,rows:out};
  save(false);
  toast(out.length+'차시의 초안을 생성했습니다.');
};
function renderPlan(){let p=state.plans[$('#planGrade').value];$('#planStatus').textContent=p?(p.revision===state.revision&&p.holidayVersion===HOLIDAY_VERSION?'현재 일정 기준':'⚠ 일정·시수 배정 변경됨: 초안 재검토 필요'):'';$('#planTable').innerHTML='<tr><th>날짜</th><th>교과</th><th>차시</th><th>단원 / 활동</th></tr>'+(p?p.rows.map((r,i)=>`<tr><td><input type="date" data-index="${i}" data-field="date" value="${esc(r.date)}" style="width:145px"></td><td>${esc(r.subject)}</td><td>${r.lesson}</td><td><input data-index="${i}" data-field="unit" value="${esc(r.unit)}" placeholder="단원·활동 입력" style="width:100%;min-width:220px"></td></tr>`).join(''):'<tr><td colspan="4">요일별 시수를 입력한 뒤 초안을 생성하세요.</td></tr>')}
$('#planGrade').onchange=renderPlan;$('#planTable').onchange=e=>{let el=e.target,g=$('#planGrade').value;if(el.dataset.index===undefined)return;if(el.dataset.field==='date'){let [a,b]=bounds();if(el.value<a||el.value>b||!teaching(el.value,g)){toast('해당 학년의 수업일로 배정하세요.');return renderPlan()}}checkpoint();state.plans[g].rows[+el.dataset.index][el.dataset.field]=el.value;save(false)};
$('#csv').onclick=()=>{let g=$('#planGrade').value,p=state.plans[g];if(!p)return toast('초안을 먼저 생성하세요.');let q=s=>'"'+String(s).replace(/"/g,'""')+'"';download(`${state.year}-${g}학년-연간편성.csv`,'\uFEFF'+[['날짜','교과','차시','단원/활동'],...p.rows.map(r=>[r.date,r.subject,r.lesson,r.unit])].map(r=>r.map(q).join(',')).join('\r\n'),'text/csv;charset=utf-8')};
document.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>{document.querySelectorAll('[data-tab]').forEach(x=>x.classList.toggle('active',x===b));['calendar','hours','plan'].forEach(id=>$('#'+id).classList.toggle('hidden',id!==b.dataset.tab))});render();

readSchedule();
