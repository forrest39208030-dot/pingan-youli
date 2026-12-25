import {
  $, api, art, bar, btn, close, draw, esc, field, giftArt, go, icon,
  modal, photo, row, statusText, toast
} from './ui.js';

import { healthPage, mountHealth } from './health/check.js';

let selectedDay = 7;
let shot = null;
let camera = null;
let posting = false;

const selectedGift = s => s.gifts.find(g => g.day === selectedDay) || s.gifts[0];
const dayAttr = day => `data-day="${day}"`;
const label = (title, hint) => `<div class="grow"><strong>${esc(title)}</strong><p class="small muted">${esc(hint)}</p></div>`;
const checkBox = (id, title, hint, checked = false) => `
  <label class="e-toggle line"><input type="checkbox" id="${id}" ${checked ? 'checked' : ''}>
    ${label(title, hint)}
  </label>`;

function bindingPage() {
  return `<div class="e-bind stack">
    ${art('plant','e-leaves')}
    <header class="center">
      <div class="line e-logo">${art('brand', 'e-brand')}
        <div><h1>平安有礼</h1><span class="e-edition">老人版</span></div>
      </div>
      <p class="e-tagline">一键报平安，简单安心</p>
    </header>
    <div class="stack e-roles">
      <h3>请选择您的身份</h3>
      <button class="line e-choice e-current" data-act="elderFocus" aria-pressed="true">
        ${art('grandma','e-role-art')}<strong class="grow">我是老人</strong>${icon('circle-check',31)}
      </button>
      <button class="line e-choice" data-act="open-family">
        ${art('daughter','e-role-art')}<strong class="grow">我是子女</strong>${icon('chevron-right',28)}
      </button>
    </div>
    <div>
      <label class="e-code-label" for="e-code">输入绑定码 <span class="small muted">由子女提供</span></label>
      <div class="line e-code">${icon('key',28)}
        <input id="e-code" class="grow" type="text" inputmode="numeric" autocomplete="one-time-code"
          maxlength="6" placeholder="请输入 6 位绑定码" aria-describedby="e-code-error">
      </div>
      <div role="alert" class="e-error small" id="e-code-error"></div>
    </div>
    ${btn('立即绑定','elderBind')}
    <button class="e-help line" data-act="bindHelp">${icon('help-circle',24)}什么是绑定码？</button>
  </div>`;
}

function greeting(time) {
  const hour = parseInt(time, 10);
  if (hour < 5 || hour >= 18) return ['晚上好！', 'moon'];
  if (hour < 11) return ['早上好！', 'sun'];
  return [hour < 14 ? '中午好！' : '下午好！', 'sun'];
}

function progress(s,g) {
  const days = g.unlocked ? g.day : Math.min(s.streak, g.day);
  return `<div class="line e-progress">
    <div class="progress grow"><i style="width:${days * 100 / g.day}%"></i></div>
    <strong>${days} / ${g.day} 天</strong></div>`;
}

function bestGift(s) {
  const trial = s.gifts.find(g => g.day === s.trialDay);
  if (trial && trial.status !== 'done') return trial;
  for (const status of ['arrived','ready','locked']) {
    const g = s.gifts.find(item => item.status === status);
    if (g) return g;
  }
  return s.gifts.find(g => g.status !== 'done') || s.gifts.at(-1);
}

function home(s) {
  const [hello,light] = greeting(s.time);
  const g = bestGift(s);
  const pending = !s.today;
  const reminder = pending && s.alerts.some(a => a.type === 'remind' && !a.resolved);
  const caption = g.status === 'locked'
    ? `再签 ${g.day - s.streak} 天可领${g.name}`
    : `${g.name} · ${statusText(g.status)}`;
  return `<section class="stack e-home">
    ${art('plant','e-leaves')}
    <header class="line e-greet">
      ${art('grandma','e-avatar')}
      <h1>${esc(s.name)}，<br><span>${hello}${icon(light,40)}</span></h1>
    </header>
    ${pending ? `
      <button class="e-report" data-act="go:E03">
        <span class="e-flare">${icon('camera',70)}</span>
        <strong>报平安</strong>
        <span>自拍签到，让家人放心</span>
      </button>` : `
      <button class="e-reported line" data-act="todayPhoto">
        ${photo(s.today,'e-today-photo')}
        <span class="grow"><strong>已报平安</strong><span class="small">${s.today.photo?'查看当次照片':'查看签到记录'}</span></span>
        ${icon('chevron-right',26)}
      </button>`}
    <div class="e-status line">
      ${icon(pending ? 'clock' : 'circle-check',42)}
      <div class="grow"><div class="small">今日状态</div>
        <h2>${pending ? '待签到' : `${esc(s.today.time)} 已签到`}</h2>
      </div>
      ${reminder ? '<span class="small">到签到时间了</span>' : ''}
    </div>
    <button class="card line hc-entry" data-act="go:E09">
      <span class="hc-mark">${icon('face-id',34)}</span>
      <span class="grow"><strong>人脸健康自测</strong><span class="small">看镜头约 20 秒，估算脉率</span></span>
      ${icon('chevron-right',24)}
    </button>
    <button class="card e-home-gift" data-act="go:E06">
      <span class="line">${icon('gift',35)}<strong class="grow">礼物进度</strong>${icon('chevron-right',26)}</span>
      <span class="between"><span>已连续 <b>${s.streak}</b> 天</span></span>
      <span class="small">${esc(caption)}</span>
      ${progress(s,g)}
    </button>
    ${!s.settings.share ? '<p class="note small">照片分享已关闭，子女只能看到签到记录。</p>' : ''}
  </section>`;
}

function cameraPage() {
  return `${bar('自拍签到','E02')}
    <div class="stack e-camera">
      <div class="line e-guidance">${icon('camera',37)}<p>拍照报平安</p></div>
      <div class="e-lens" id="e-lens">
        <video muted autoplay playsinline aria-label="相机预览"></video>
        <div class="e-lens-sample">${art('sample','e-full')}<span class="e-sample-tag">演示样例</span></div>
        <div class="e-aim" aria-hidden="true"><i></i><i></i><i></i><i></i></div>
        <div class="e-lens-overlay stack center" role="status">
          ${icon('camera',54)}
          <p id="e-lens-message">正在打开相机，请允许使用摄像头。</p>
          <button data-act="retryCamera" class="btn outline" hidden>重试相机</button>
        </div>
      </div>
      <div class="e-shutter-row">
        <button class="e-switch" data-act="switchCamera" hidden>${icon('camera-rotate',33)}换镜头</button>
        <button class="e-shutter" data-act="shutter" aria-label="拍照" disabled>${icon('camera',44)}</button>
        <button class="e-switch" data-act="sampleMode">${icon('photo',31)}使用样例</button>
      </div>
      <div class="small muted center" id="e-camera-note">未提交的照片不会保存</div>
    </div>`;
}

// 权限弹窗可能在离开页面后才返回。visit 作废后，迟到的视频流必须立即停止。
function mountCamera() {
  const lens = $('#e-lens');
  const video = lens.querySelector('video');
  const shutter = $('[data-act="shutter"]');
  const flip = $('[data-act="switchCamera"]');
  const sample = $('[data-act="sampleMode"]');
  const retry = $('[data-act="retryCamera"]');
  const note = $('#e-camera-note');
  let stream, timer, sampleMode = false, front = true, visit = 0;
  let devices = [], deviceId = '';
  function stop() {
    ++visit;
    clearTimeout(timer);
    video.onloadeddata = null;
    video.onloadedmetadata = null;
    stream?.getTracks().forEach(track => track.stop());
    stream = null;
    video.srcObject = null;
    shutter.disabled = true;
    flip.hidden = true;
  }
  function failed() {
    stop();
    lens.className = 'e-lens';
    $('#e-lens-message').textContent = '相机不可用。请检查相机权限，或选择演示样例。';
    retry.hidden = false;
    note.textContent = '样例仅用于课堂演示';
  }
  async function start() {
    stop();
    const current = visit;
    lens.className = 'e-lens';
    sampleMode = false;
    retry.hidden = true;
    sample.innerHTML = icon('photo',31) + '使用样例';
    note.textContent = '点中间的快门拍照。未提交的照片不会保存。';
    $('#e-lens-message').textContent = '正在打开相机，请允许使用摄像头。';
    if (!navigator.mediaDevices?.getUserMedia) return failed();
    try {
      const source = deviceId ? {deviceId:{exact:deviceId}} : {facingMode:{ideal:'user'}};
      const next = await navigator.mediaDevices.getUserMedia({
        video: {...source,width:{ideal:1280}},
        audio:false
      });
      if (visit !== current) return next.getTracks().forEach(t => t.stop());
      stream = next;
      const track = stream.getVideoTracks()[0];
      track.onended = () => { if (current === visit) failed(); };
      const info = track.getSettings?.() || {};
      deviceId = info.deviceId || deviceId;
      front = info.facingMode !== 'environment';
      video.onloadeddata = () => {
        if (visit !== current || !video.videoWidth) return;
        clearTimeout(timer);
        lens.classList.add('e-ready');
        shutter.disabled = false;
      };
      timer = setTimeout(failed, 9000);
      video.style.transform = front ? 'scaleX(-1)' : '';
      video.muted = true;
      video.onloadedmetadata = () => {
        if(current===visit)video.play().catch(()=>{if(current===visit)failed()});
      };
      video.srcObject = stream;
      if (navigator.mediaDevices.enumerateDevices) {
        const list = await navigator.mediaDevices.enumerateDevices().catch(() => []);
        if (current !== visit) return;
        devices = list.filter(d => d.kind === 'videoinput' && d.deviceId);
        flip.hidden = devices.length < 2;
      }
    } catch (error) {
      console.info('相机预览未能启动',error.name,error.message)
      if (current === visit) failed();
    }
  }
  camera = {
    retryCamera() { deviceId = ''; start(); },
    switchCamera() {
      if (devices.length < 2) return;
      const current = devices.findIndex(d => d.deviceId === deviceId);
      deviceId = devices[(current+1) % devices.length].deviceId;
      start();
    },
    sampleMode() {
      if (sampleMode) { start(); return; }
      stop();
      sampleMode = true;
      lens.className = 'e-lens e-ready e-example';
      shutter.disabled = false;
      sample.innerHTML = icon('camera',31) + '用相机';
      note.textContent = '点中间的快门使用样例，或选择「用相机」自拍。';
    },
    shutter() {
      if (shutter.disabled) return;
      if (sampleMode) {
        shot = {source:'sample',photo:''};
      } else {
        // 居中裁成正方形，前置镜头按预览方向镜像，确保提交的画面与所见一致。
        const size = Math.min(video.videoWidth, video.videoHeight);
        if (!size || video.readyState < 2) return failed();
        const canvas = document.createElement('canvas');
        const edge = canvas.width = canvas.height = Math.min(size, 1080);
        const ctx = canvas.getContext('2d');
        if (front) {ctx.translate(edge,0); ctx.scale(-1,1);}
        ctx.drawImage(video,(video.videoWidth-size)/2,(video.videoHeight-size)/2,size,size,0,0,edge,edge);
        shot = {source:'camera',photo:canvas.toDataURL('image/jpeg',.88)};
      }
      stop();
      go('E04');
    }
  };
  function visibility() {
    if (sampleMode) return;
    if (document.hidden) stop(); else start();
  }
  document.addEventListener('visibilitychange', visibility);
  window.addEventListener('pagehide',stop);
  camera.sampleMode();
  return () => {
    stop();
    camera = null;
    document.removeEventListener('visibilitychange',visibility);
    window.removeEventListener('pagehide',stop);
  };
}

function confirmPage(s) {
  if (!shot) return `${bar('确认照片','E02')}<div class="stack">
    <p>请重新拍摄本次签到照片。</p>${btn('去拍照','go:E03')}</div>`;
  return `${bar('确认照片','E03')}
    <div class="stack">
      <div class="e-preview">
      ${shot.source === 'camera' ? `<img src="${shot.photo}" alt="本次签到照片">` :
        `${art('sample','e-full')}<span class="e-sample-tag">演示样例</span>`}
      </div>
      ${s.settings.share ? checkBox('e-position','分享当前位置','仅在当前浏览器内模拟分享，默认不获取位置。')
        : '<p class="note small">已关闭照片分享，本次照片和位置不会分享给子女。</p>'}
      <p class="small muted">提交的照片和位置仅存于本浏览器，供双端演示，${s.scene === 'main' ? '初始化演示时清除' : '结束本次临时场景时清除'}。</p>
      ${btn('确认并提交','sendCheck')}
      ${btn('重新拍摄','go:E03','outline')}
    </div>`;
}

function locationOnce() {
  return new Promise(resolve => {
    if (!navigator.geolocation) return resolve('');
    const timer = setTimeout(() => resolve(''), 7500);
    const finish = value => { clearTimeout(timer); resolve(value); };
    navigator.geolocation.getCurrentPosition(
      ({coords}) => finish(`${coords.latitude.toFixed(5)}, ${coords.longitude.toFixed(5)}`),
      () => finish(''), {timeout:6500,maximumAge:0}
    );
  });
}

function success(s) {
  if (!s.today) return home(s);
  const reward = s.gifts.find(g => g.unlocked === s.date && g.status === 'ready');
  const g = reward || bestGift(s);
  return `<div class="stack e-success center">
    ${art('plant','e-leaves e-left')}
    <div class="e-seal e-flare">${icon('check',63)}</div>
    <div><h1>报平安成功！</h1>
      <p>今天 ${esc(s.today.time)} 已签到${s.today.source === 'sample' ? ' · 样例' : ''}</p>
    </div>
    <div class="line e-streak">${icon('calendar-check',34)}
      <strong>已连续签到 <b>${s.streak}</b> 天</strong>
    </div>
    <div class="card">
      <div class="line">${giftArt(g.day,'e-gift-thumb')}
        <div class="grow">
          <strong>${g.status === 'locked' ? `再签到 ${g.day-s.streak} 天` : esc(statusText(g.status))}</strong>
          <h3 class="orange-text">${esc(g.name)}</h3>
        </div>
      </div>
      ${progress(s,g)}
    </div>
    ${reward ? btn('领取'+reward.name,'giftDetail','orange',dayAttr(reward.day)) : ''}
    ${btn('返回首页','go:E02',reward ? 'outline' : 'primary')}
  </div>`;
}

function giftsPage(s) {
  const rank = g => s.prefs[g.day] === '很喜欢' ? 1 : 0;
  const gifts = [...s.gifts].sort((a,b) => rank(b)-rank(a));
  return `<div class="stack e-gifts">
    ${art('plant','e-leaves e-left')}
    <header class="center"><h1>我的礼物</h1><p class="e-tagline">坚持报平安，领取暖心好礼！</p></header>
    ${gifts.map(g => `<button class="card line e-gift" data-act="giftDetail" ${dayAttr(g.day)}>
      ${giftArt(g.day,'e-gift-thumb')}
      <span class="grow">
        <span class="between"><strong>${esc(g.name)}</strong>${icon('chevron-right',22)}</span>
        ${g.status === 'locked' ? `<span class="small muted">连续签到 ${g.day} 天可领取</span>${progress(s,g)}`
          : `<span class="e-order-state">${g.status === 'arrived' ? '已送达，请确认收货' : esc(statusText(g.status))}</span>
            <span class="small muted">${g.status === 'done' ? esc(s.prefs[g.day] || '可评价礼物') :
              g.order?.carrier ? esc(g.order.carrier)+' · 演示' : `连续 ${g.day} 天已达成`}</span>`}
      </span>
    </button>`).join('')}
    <p class="small muted center">礼物由子女准备和寄送，每种限领一次。</p>
  </div>`;
}

function delivery(g) {
  const o = g.order;
  if (!o?.carrier) return '';
  return `<div class="card stack">
    <div><h3>${esc(o.carrier)}</h3>
      <p class="small muted">运单号 ${esc(o.tracking)}</p>
      <span class="tag">子女录入 · 演示物流</span>
    </div>
    <ol class="e-events">${[...o.events].reverse().map(e => `
      <li><strong>${esc(statusText(e.status))}</strong><div class="small muted">${esc(e.time)}</div></li>`).join('')}
    </ol>
  </div>`;
}

function detail(s) {
  const g = selectedGift(s);
  const banner = {locked:'还差 '+(g.day-s.streak)+' 天可领取',ready:'已达到领取条件！',
    waiting:'已申请，等待子女寄出',arrived:'已送达，请确认收货',done:'已确认收货'}[g.status] || statusText(g.status);
  return `${bar(g.name,'E06')}
    <div class="stack e-detail">
      ${g.day === 7 ? art('box','e-box') : giftArt(g.day,'e-box e-square-box')}
      <div class="e-streak line">${icon(g.status === 'locked' ? 'lock' : 'circle-check',33)}<strong>${esc(banner)}</strong></div>
      ${g.status === 'locked' || g.status === 'ready' ? `
        <div class="card"><div class="line">${icon('gift',30)}连续签到 ${g.day} 天</div>
          ${progress(s,g)}</div>` : ''}
      ${g.status === 'ready' ? btn('申请领取礼物','claimOrder','orange') : ''}
      ${g.status === 'waiting' ? '<p class="note">已通知子女准备礼物，无需付款。寄出后可在这里查看进度。</p>' : ''}
      ${g.status === 'arrived' ? btn('确认收到','receiveGift') : ''}
      ${g.status === 'done' ? btn(s.prefs[g.day] ? '我的评价 · '+s.prefs[g.day] : '评价礼物','rateGift','soft') : ''}
      ${delivery(g)}
      ${btn('联系子女','callFamily','outline')}
    </div>`;
}

function profile(s) {
  // 把屏幕上显示的建议随操作提交，避免子女刚改过时间时确认了另一条建议。
  const proposal = `data-expected="${esc(s.habit)}" data-source="${esc(s.habit_source)}"`;
  return `<div class="stack e-profile">
    ${art('plant','e-leaves')}
    <h1 class="center">我的</h1>
    <div class="line">
      ${art('grandma','e-avatar')}
      <div class="grow"><h2>${esc(s.name)} <span class="tag">老人版</span></h2><p class="muted small">平安签到，家人放心</p></div>
    </div>
    ${s.habit && (s.settings.infer || s.habit_source === 'family') ? `<section class="note stack">
      <h3 class="line">${icon('clock',29)}签到习惯建议</h3>
      <p>${s.habit_source === 'family' ? '女儿建议您在 '+esc(s.habit)+' 签到。' : '您最近常在 '+esc(s.habit)+' 左右签到。'}要把每日提醒改到这个时间吗？</p>
      ${btn('改为 '+s.habit+' 提醒','acceptHabit','primary',proposal)}
      ${btn('保留原时间','rejectHabit','outline',proposal)}
    </section>` : ''}
    <div class="group">
      ${row('user','我的称呼',s.name,'editName')}
      ${row('clock','提醒时间','每天 '+s.settings.remind,'editTime')}
      ${row('phone','子女联系方式','女儿 '+(s.settings.family_phone || ''),'callFamily')}
    </div>
    <div class="group">
      ${row('gift','我的记忆','礼物喜好、签到习惯','memoryList')}
      ${row('map-pin','常用收货信息',s.settings.address ? '查看、修改或删除' : '尚未保存','editAddress')}
      ${row('shield-check','隐私与授权',s.settings.share ? '照片分享已开启' : '照片分享已关闭','privacy')}
      ${row('help-circle','使用帮助','','help')}
    </div>
  </div>`;
}

export function render(page,s) {
  if ((page === 'E03' || page === 'E04') && s.today) {
    return `${bar('今天已签到','E02')}<div class="stack">
      ${photo(s.today,'e-photo-zoom')}
      <p class="center">今天 ${esc(s.today.time)} 已报平安，无需重复签到。</p>
      ${btn('返回首页','go:E02')}</div>`;
  }
  return ({E01:bindingPage,E02:home,E03:cameraPage,E04:confirmPage,
    E05:success,E06:giftsPage,E07:detail,E08:profile,E09:healthPage}[page] || home)(s);
}

export function mount(page,s) {
  // 未提交的照片只在确认页暂存，重拍、返回或签到完成时都要丢弃。
  if (page !== 'E04' || s.today) shot = null;
  if (page === 'E03' && !s.today) return mountCamera();
  if (page === 'E09') return mountHealth();
  if (page === 'E01') {
    const input = $('#e-code');
    input.addEventListener('keydown',e => {
      if (e.key === 'Enter') $('[data-act="elderBind"]').click();
    });
    input.addEventListener('input',() => {$('#e-code-error').textContent = '';});
  }
}

const sheet = (title, body) => modal(title, `<div class="stack e-sheet">${body}</div>`);
const value = id => $('#'+id).value.trim();
const addressFields = p => field('收件人','e-recipient',p.recipient)
  + field('联系电话','e-phone',p.phone,'tel')
  + field('收货地址','e-address',p.address);
const addressValues = () => ({recipient:value('e-recipient'),phone:value('e-phone'),address:value('e-address')});

function rateSheet(s,day) {
  const gift = s.gifts.find(g => g.day === day);
  sheet('喜欢这份礼物吗？',`
    <div class="line">${giftArt(day,'e-gift-thumb')}${label(gift.name,'评价会分享给子女，方便下次选礼物。')}</div>
    ${btn('很喜欢','saveRate','primary',dayAttr(day))}
    ${btn('一般般','saveRate','outline',dayAttr(day))}
    ${s.prefs[day] ? btn('删除这条评价','deleteRate','danger',dayAttr(day)) : btn('暂不评价','close','plain')}`);
}

async function save(type,payload,message) {
  await api(type,payload);
  close();
  draw();
  toast(message);
}

async function submitPhoto(el) {
  if (!shot) return;
  const image = shot;
  const position = $('#e-position');
  const sharePosition = position?.checked;
  if (position) position.disabled = true;
  el.disabled = true;
  try {
    el.textContent = sharePosition ? '正在获取位置…' : '正在提交…';
    // 仅勾选时请求一次位置。定位失败仍可签到，等待时离开页面则放弃提交。
    const location = sharePosition ? await locationOnce().catch(() => '') : '';
    if (!el.isConnected || shot !== image) return;
    el.textContent = '正在提交…';
    // 由服务端按自然日去重、计算奖励，成功返回后才能进入签到成功页。
    await api('checkin',{...image,location});
    if (shot === image) {
      shot = null;
      go('E05');
      if (sharePosition && !location) toast('未获取到位置，已正常签到');
    }
  } finally {
    if (position) position.disabled = false;
    el.disabled = false;
    el.textContent = '确认并提交';
  }
}

function callSheet(s) {
  const phone = s.settings.family_phone || '';
  sheet('联系子女', `
    <div class="line">${art('daughter')}${label('女儿',phone || '未提供联系电话')}</div>
    <p class="note">这里展示的是演示号码，不会拨出电话。</p>
      ${btn('返回','close','outline')}`);
}

function showMemories(s) {
  const rated = s.gifts.filter(g => g.status === 'done');
  sheet('我的记忆',`
    <div class="group">
      ${row('user','称呼',s.name,'editName')}
      ${row('clock','每日提醒',s.settings.remind,'editTime')}
      ${row('map-pin','常用收货信息',s.settings.address || '尚未保存','editAddress')}
    </div>
    <h3>签到习惯</h3>
    <p>${s.confirmed_habit ? '已确认 '+esc(s.confirmed_habit)+' 的习惯。' : '还没有已确认的习惯。'}</p>
    ${s.confirmed_habit ? btn('删除习惯记忆','forgetHabit','outline') : ''}
    ${btn(s.settings.infer ? '关闭习惯建议' : '开启习惯建议','toggleInfer','soft')}
    <h3>礼物喜好</h3>
    ${rated.length ? `<div class="group">${rated.map(g => row('gift',g.name,s.prefs[g.day] || '未评价','rateGift','',dayAttr(g.day))).join('')}</div>` :
      '<p class="small muted">确认收货后，可以在这里补充或修改评价。</p>'}`);
}

async function respond(key, el, s) {
  if (camera && Object.hasOwn(camera,key)) return camera[key]();
  const p = s.settings;
  const day = Number(el.dataset.day || selectedDay);
  switch (key) {
    case 'elderFocus': return $('#e-code').focus();
    case 'bindHelp':
      return sheet('什么是绑定码？',`<p>请子女登录子女端，生成绑定码，再把屏幕上的 6 位数字告诉您。绑定码 10 分钟内有效。</p>
        <p>重新连接时，请子女进入“我的”里的“绑定老人”，选择“重新连接老人端”。两个角色需在同一浏览器内体验。</p>
        <p>本网站只模拟家庭绑定，不会连接其他设备。请使用示例资料。</p>
        ${btn('知道了','close')}`);
    case 'elderBind': {
      if (!/^\d{6}$/.test(value('e-code'))) {
        $('#e-code-error').textContent = '请输入子女提供的 6 位数字';
        return $('#e-code').focus();
      }
      return sheet('确认家庭关系',`
        <div class="line">${art('daughter')}${label('我的女儿','绑定码 '+value('e-code'))}</div>
        <p>请先确认是您的女儿。绑定后，她能查看今天和过去的签到记录、照片和您随签到分享的位置。</p>
        <p class="small muted">位置每次单独选择。您可以在“我的”中关闭照片分享。绑定仅在本浏览器内生效，不会发送给真实联系人。</p>
        ${btn('同意分享并绑定','consent')}${btn('取消','close','outline')}`);
    }
    case 'consent':
      try {
        await api('bind',{code:value('e-code'),consent:true});
        close();
      } catch (e) {
        close();
        if (!$('#e-code-error')) throw e;
        $('#e-code-error').textContent = e.message;
        $('#e-code').focus();
      }
      return;
    case 'todayPhoto':
      return sheet('今天的签到',`${photo(s.today,'e-photo-zoom')}
        <p>${esc(s.today.date)}　${esc(s.today.time)}</p>
        <p class="small">${s.today.source === 'camera' ? '相机实拍' : '演示样例'} · ${s.settings.share ? '已分享给子女' : '照片未分享'}</p>
        ${btn('返回','close')}`);
    case 'sendCheck': return submitPhoto(el);
    case 'giftDetail': selectedDay = day; return go('E07');
    case 'claimOrder':
      return sheet('核对收货信息',`
        <p>${esc(selectedGift(s).name)}由子女准备和寄送，申请时无需付款。请使用演示资料，不要输入真实地址或电话。</p>
        ${addressFields(p)}
        ${btn('确认申请','claim')}${btn('请子女补充地址','claimEmpty','outline')}`);
    case 'claim':
    case 'claimEmpty': {
      const fields = key === 'claim' ? addressValues() : {recipient:'',phone:'',address:''};
      if (key === 'claim' && Object.values(fields).some(v => !v)) {
        return toast('请填写完整信息，或请子女补充');
      }
      return save('claim',{day,...fields},'已申请，等待子女寄出');
    }
    case 'receiveGift': {
      const updated = await api('receive',{day});
      draw();
      return rateSheet(updated,day);
    }
    case 'rateGift': return rateSheet(s,day);
    case 'saveRate': return save('rate',{day,value:el.textContent.trim()},'评价已保存');
    case 'deleteRate': return save('rate',{day,value:''},'评价已删除');
    case 'callFamily': return callSheet(s);
    case 'editName':
      return sheet('我的称呼',`${field('您希望我们怎么称呼您？','e-name',s.name,'text','maxlength="12"')}
        ${btn('保存称呼','saveName')}`);
    case 'saveName':
      if (!value('e-name')) return toast('称呼不能为空');
      return save('settings',{name:value('e-name')},'称呼已保存');
    case 'editTime':
      return sheet('每日提醒',`
        ${field('选择签到提醒时间','e-remind',p.remind,'time')}
        <p class="small muted">打开或刷新页面时检查当天的提醒。</p>
        ${btn('保存时间','saveTime')}`);
    case 'saveTime':
      if (!value('e-remind')) return toast('请选择提醒时间');
      return save('settings',{remind:value('e-remind')},'提醒时间已保存');
    case 'acceptHabit':
    case 'rejectHabit': {
      const accept = key === 'acceptHabit';
      const {expected, source} = el.dataset;
      return save('habit',{accept,expected,expected_source:source},accept ? '提醒已改为 '+expected : '已保留原时间');
    }
    case 'memoryList': return showMemories(s);
    case 'forgetHabit': return save('settings',{confirmed_habit:''},'已删除习惯记忆');
    case 'toggleInfer': return save('settings',{infer:!p.infer},p.infer ? '已关闭习惯建议' : '已开启习惯建议');
    case 'editAddress':
      return sheet('常用收货信息',`
        ${addressFields(p)}${field('常用快递公司','e-carrier',p.carrier)}
        <p class="small muted">保存后，您和子女下次寄送礼物时可以使用。</p>
        ${btn('同意并保存','saveAddress')}
        ${p.address || p.phone || p.recipient || p.carrier ? btn('删除常用信息','removeAddress','outline') : ''}`);
    case 'saveAddress': {
      const fields = addressValues();
      if (Object.values(fields).some(v => !v)) return toast('请填写收件人、电话和地址');
      return save('settings',{...fields,carrier:value('e-carrier')},'常用收货信息已保存');
    }
    case 'removeAddress':
      return sheet('删除常用信息？',`
        <p>以后不会再自动填入这些收货信息。已申请的订单不受影响。</p>
        ${btn('确认删除','forgetAddress','danger')}${btn('取消','close','outline')}`);
    case 'forgetAddress':
      return save('settings',{recipient:'',phone:'',address:'',carrier:''},'已删除常用收货信息');
    case 'privacy':
      return sheet('隐私与授权',`
        ${checkBox('e-share','与女儿分享签到照片','关闭后，女儿无法再查看今天和过去的签到照片及随附位置。',p.share)}
        ${checkBox('e-infer','根据签到时间建议提醒','只有您确认后才会调整提醒。',p.infer)}
        <p class="small muted">关闭分享会保留本机记录，重新开启后子女可再次查看。位置每次单独选择，浏览器权限可在网站设置中调整。</p>
        ${btn('保存设置','savePrivacy')}`);
    case 'savePrivacy':
      return save('settings',{share:$('#e-share').checked,infer:$('#e-infer').checked},'隐私设置已保存');
    case 'help':
      return sheet('使用帮助',`
        <h3>怎样报平安？</h3><p>点首页的“报平安”，拍照后确认提交。看到成功提示就可以了，每天记一次。</p>
        <h3>怎样领取礼物？</h3><p>连续签到 7、14、30 天各有一份礼物。请在“礼物”里申请，收到实物后点“确认收到”。</p>
        <h3>需要帮助？</h3><p>签到只记录这一次报平安。如有紧急情况，请直接联系家人或当地救援服务。</p>
        ${btn('联系子女','callFamily')}`);
  }
}

export async function action(key,el,s) {
  if (posting) return;
  posting = true;
  try {await respond(key,el,s);}
  finally {posting = false;}
}
