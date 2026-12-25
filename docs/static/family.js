import {
  $, api, art, ask, bar, btn, close, draw, esc, field, giftArt, go, icon,
  modal, photo, refresh, row, state, statusText, toast
} from './ui.js';

// 这里仅记录界面选择。签到、奖励和订单由浏览器中的本地数据决定。
let selectedDate = '', detailOrigin = 'F02', selectedDay = 7, contactId = null, contactOrigin = 'F10';
let month = '', datesFilter = 'all', period = 'month', ordersFilter = '', alertsFilter = 'all';
let currentScene;

const arrow = () => icon('chevron-right', 21);
const dataDay = day => `data-day="${Number(day)}"`;
const giftByDay = (s, day = selectedDay) => s.gifts.find(g => g.day === Number(day));
const dayName = day => `${Number(day.slice(5, 7))}月${Number(day.slice(8))}日`;
const tag = (text, orange = false) => `<span class="tag ${orange ? 'f-warm' : ''}">${esc(text)}</span>`;
const label = (title, hint = '') => `<div class="grow"><strong>${esc(title)}</strong>
  ${hint ? `<p class="small muted">${esc(hint)}</p>` : ''}</div>`;
const pair = (title, content) => `<div class="f-pair"><span class="muted">${esc(title)}</span>
  <span>${esc(content || '未填写')}</span></div>`;
const empty = (symbol, title, hint) => `<div class="card f-empty center">
  ${icon(symbol, 38)}<h3>${esc(title)}</h3><p class="small muted">${esc(hint)}</p></div>`;
function tabs(options, active, act) {
  return `<div class="tabs">${Object.entries(options).map(([key, title]) =>
    `<button data-act="${act}" data-key="${key}" aria-pressed="${key === active}"
    class="${key === active ? 'active' : ''}">${esc(title)}</button>`).join('')}</div>`;
}

function codeBlock(s) {
  return `<div class="f-code-box center" data-expires="${Number(s.code_expires_at) || 0}">
    <p class="small muted">请在老人端输入绑定码</p>
    <div class="f-code" aria-label="绑定码">${[...String(s.code)].map(n => `<b>${esc(n)}</b>`).join('')}</div>
    <p class="small green">自生成起 10 分钟内有效</p>
  </div>`;
}

// 新设备可能已用掉绑定码，弹窗还开着时也要及时隐藏失效的数字。
export function mount(page) {
  if (!['F01','F12'].includes(page)) return;
  function checkCode() {
    const box = $('.f-code-box');
    if (!box) return;
    const expires = Number(box.dataset.expires);
    const expired = expires && Date.now() >= expires * 1000;
    if (!expired && state().code === box.querySelector('.f-code').textContent) return;
    box.className = 'note center';
    box.textContent = expired ? '绑定码已过期，请重新生成。' : '该绑定码已使用或失效。';
  }
  checkCode();
  const timer = setInterval(checkCode,1000);
  return () => clearInterval(timer);
}

// 生成新码不会让原设备掉线。新设备输入绑定码并同意分享后才完成切换。
async function reconnect() {
  if (!await ask('重新连接老人端？','新绑定码 10 分钟内有效，生成后旧码失效。在本浏览器的老人端输入并确认后，签到、礼物和偏好记录都会保留。','生成新绑定码')) return;
  const next = await api('code');
  if (!next.bound || !next.code) return draw();
  modal('重新连接老人端',`<div class="stack">
    ${codeBlock(next)}
    <p class="small">请让${esc(next.name)}在同一浏览器的老人端输入上方数字，核对关系并确认授权。</p>
    ${btn('重新生成','f-reconnect','soft')}
    ${btn('完成','close')}
  </div>`);
}

function login(s) {
  const cta = s.code ? '重新生成' : '生成绑定码';
  return `<div class="stack f-login">
    ${art('plant','f-leaves')}
    <header class="center">
      <div class="line f-logo">${art('brand','f-brand')}
        <div><h1>平安有礼</h1><span class="f-edition">子女版</span></div>
      </div>
      <p class="f-tagline">一份签到，一份安心</p>
    </header>
    <section class="stack">
      <h2>${s.logged ? '绑定家人' : '子女登录'}</h2>
      <div class="card stack f-account">
        <div class="line">${art('daughter','f-avatar')}
          ${label('女儿', s.logged ? '已登录 · 演示账号' : '预置演示账号')}
          ${icon('circle-check-filled',28)}
        </div>
        ${s.code ? codeBlock(s) : ''}
        ${s.logged ? btn(cta,'f-code',s.code ? 'soft':'primary') : btn('登录女儿账号','f-login')}
      </div>
    </section>
    ${!s.code ? `<div class="f-bind-tips">
      <h3 class="line">${icon('link',22)} 如何绑定家人</h3>
      <p>${s.logged ? '生成 6 位绑定码，' : '登录后生成 6 位绑定码，'}请老人在 10 分钟内输入并确认。</p>
      <p class="small muted line">${icon('shield-check',20)} 仅在老人授权后展示签到照片</p>
    </div>` : ''}
    <div class="line f-minor">
      <button data-act="open-elder">切换到老人端 ${icon('arrow-right',18)}</button>
      ${s.logged ? '<button data-act="f-logout">退出登录</button>' : ''}
    </div>
  </div>`;
}

function home(s) {
  const last = s.today || s.checks[0];
  const late = !s.today && s.time >= s.settings.cutoff;
  const title = s.today ? '今天已报平安' : '今天还未签到';
  const hour = Number(s.time.slice(0,2));
  const greeting = hour >= 18 || hour < 5 ? '晚上好' : hour < 11 ? '早上好' : hour < 14 ? '中午好' : '下午好';
  const order = s.gifts.find(g => g.status === 'waiting') || s.gifts.find(g => inTransit(g.status));
  const shortcuts = [['gift','寄送礼物','F06'],['history','签到记录','F04'],['chart-donut','签到统计','F05']];
  return `<div class="stack">
    <header class="between f-home-title">
      <div class="grow">
        <p class="small muted">${greeting}！</p>
        <h2>${esc(s.name)}${title}</h2>
      </div>
      <button class="f-refresh" data-act="f-refresh" aria-label="刷新签到状态">${icon('refresh',23)}</button>
    </header>
    ${last ? `<button class="card f-latest" data-act="f-check" data-date="${last.date}" data-from="F02">
      ${photo(last,'f-cover')}
      <div class="line">
        ${icon(s.today ? 'circle-check-filled' : 'clock',25)}
        ${label(s.today ? `今天 ${last.time} 已签到` : `上次签到 · ${dayName(last.date)} ${last.time}`,
          last.location || '未分享位置')}
        ${arrow()}
      </div>
    </button>` : empty('clock','等待第一次签到','签到后，这里会显示最新记录。')}
    ${late ? row('bell-ringing','已过约定时间','请主动联系家人确认情况','go:F10') : ''}
    <div class="f-shortcuts">${shortcuts.map(([symbol, text, page]) => `
      <button data-act="go:${page}"><span>${icon(symbol,27)}</span>${text}</button>`).join('')}</div>
    ${order ? `<button class="card line f-action" data-act="f-order" ${dataDay(order.day)}>
      ${giftArt(order.day,'f-thumb')}${label(order.name, statusText(order.status))}
      ${order.status === 'waiting' ? tag('去寄送',true) : arrow()}</button>`
      : `<div class="group">${row('award','奖励与成就',`已连续签到 ${s.streak} 天`,'go:F09')}</div>`}
    ${s.confirmed_habit ? `<p class="line green small">${icon('clock',20)} 已确认的签到习惯为每天 ${esc(s.confirmed_habit)}</p>` : ''}
  </div>`;
}

function detail(s) {
  const c = selectedDate ? s.checks.find(check => check.date === selectedDate) : s.checks[0];
  if (!c) return bar('签到详情',detailOrigin) + empty('calendar','没有这条记录','请返回查看其他日期。');
  return `${bar('签到详情',detailOrigin)}<div class="stack">
    ${c.photo ? `<button class="f-zoom" data-act="f-zoom" data-date="${c.date}" aria-label="放大签到照片">
      ${photo(c,'f-square')}${icon('arrows-maximize',22)}</button>` : photo(c)}
    <div class="card stack">
      <div class="between"><h2>${esc(s.name)}</h2>${tag('已签到')}</div>
      ${pair('签到时间',`${c.date} ${c.time}`)}
      ${pair('本次位置',c.location || '未分享')}
      ${pair('签到方式',c.source === 'sample' ? '演示样例' : '自拍签到')}
    </div>
    <p class="muted small">记录仅表示当次提交，不代表持续安全或健康状况。</p>
    ${btn('联系'+s.name,'f-contact','soft','data-from="F03"')}
  </div>`;
}

// 服务端已按上海时区给出日期，前端用 UTC 做整日加减，避免电脑时区影响跨月计算。
const iso = d => d.toISOString().slice(0,10);
function datesBetween(start, end) {
  const result = [];
  const cursor = new Date(end);
  while (iso(cursor) >= start) {
    result.push(iso(cursor));
    cursor.setUTCDate(cursor.getUTCDate() - 1);
  }
  return result;
}
function history(s) {
  const current = s.date.slice(0,7);
  const first = s.since.slice(0,7) || current;
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || month > current || month < first) month = current;
  const months = [];
  const cursor = new Date(current+'-01');
  while (iso(cursor).slice(0,7) >= first) {
    const key = iso(cursor).slice(0,7);
    months.push(`<option value="${key}" ${key === month ? 'selected' : ''}>${key.slice(0,4)} 年 ${key.slice(5)} 月</option>`);
    cursor.setUTCMonth(cursor.getUTCMonth() - 1);
  }
  const checks = new Map(s.checks.map(c => [c.date,c]));
  const firstDate = month === first ? s.since || month+'-01' : month+'-01';
  const lastDate = month === current ? s.date : iso(new Date(Date.UTC(+month.slice(0,4),+month.slice(5),0)));
  const dates = datesBetween(firstDate, lastDate).filter(date =>
    datesFilter === 'all' || checks.has(date) === (datesFilter === 'signed'));
  return `${bar('签到记录','F02')}<div class="stack f-history-page">
    <label class="between f-month"><span>按月查看</span>
      <select data-change="f-month">${months.join('')}</select></label>
    ${tabs({all:'全部', signed:'已签到', missed:'待签 / 未签'},datesFilter,'f-filter-days')}
    <div class="group">${dates.map(date => {
      const c = checks.get(date);
      const pending = date === s.date && s.time < s.settings.cutoff;
      const title = dayName(date)+(date === s.date ? '（今天）' : '');
      return c ? `<button class="line f-history" data-act="f-check" data-date="${date}" data-from="F04">
        ${c.photo ? photo(c,'f-history-photo') : icon('photo-off',30)}${label(title,c.time)}${tag('已签到')}${arrow()}</button>`
        : `<button class="line f-history" data-act="${pending ? 'f-contact':'go:F10'}" data-from="F04">
          ${icon('clock',28)}${label(title,pending ? '尚未到截止时间' : '查看相关提醒')}${tag(pending ? '待签到':'未签到',!pending)}${arrow()}</button>`;
    }).join('') || empty('calendar','没有匹配的记录','请切换月份或筛选条件。')}</div>
  </div>`;
}

function stats(s) {
  const start = new Date(s.date);
  if (period === 'week') start.setUTCDate(start.getUTCDate() - (start.getUTCDay() + 6) % 7);
  if (period === 'month') start.setUTCDate(1);
  if (period === 'year') start.setUTCMonth(0,1);
  const from = s.since > iso(start) ? s.since : iso(start);
  // 今天未签且还没到截止时间时，先从签到率的分母中排除今天。
  const eligible = datesBetween(from,s.date).filter(date => date < s.date || s.today || s.time >= s.settings.cutoff);
  const signed = s.checks.filter(c => c.date >= from && c.date <= s.date).length;
  const rate = eligible.length ? Math.round(100 * signed / eligible.length) : 0;
  const metrics = [['连续签到',s.streak],['本期签到',signed],['累计签到',s.total]];
  return `${bar('签到统计')}<div class="stack">
    ${tabs({week:'本周',month:'本月',year:'本年'},period,'f-period')}
    <section class="card center stack">
      <p class="small muted">${from.replaceAll('-','.')} — ${s.date.replaceAll('-','.')}</p>
      <div class="f-ring" style="--rate:${rate}%">
        <span>签到率</span><strong>${eligible.length ? rate+'%' : '暂无数据'}</strong>
        <span class="small muted">${signed} / ${eligible.length} 天</span>
      </div>
      <div class="f-metrics">${metrics.map(([title,n]) =>
        `<div><p class="muted small">${title}</p><strong>${n}</strong> 天</div>`).join('')}</div>
    </section>
    ${!s.today && s.time < s.settings.cutoff ? '<p class="small muted">今天仍在签到时间内，暂未计入应签到天数。</p>' : ''}
    <div class="group">${row('award','奖励与成就','','go:F09')}${row('history','签到记录','','go:F04')}</div>
  </div>`;
}

const transitStates = ['sent','transit','delivery','arrived'];
const inTransit = status => transitStates.includes(status);
const orderGroup = status => inTransit(status) ? 'ongoing' : status;
const orderLabel = status => ({
  waiting:'待寄送', sent:'已寄出', transit:'运输中', delivery:'派送中',
  arrived:'已送达，待确认', done:'已确认收货'
})[status] || statusText(status);

function preferences(s) {
  const reviews = s.gifts.filter(g => s.prefs[g.day]);
  if (!reviews.length) return '';
  return `<aside class="note f-pref">
    <h3 class="line">${icon('heart',21)} 下次送礼参考</h3>
    ${reviews.map(g => `<p>${esc(s.name)}上次${s.prefs[g.day] === '很喜欢' ?
      `很喜欢${esc(g.name)}，可以再准备一份同类礼物。` : `觉得${esc(g.name)}一般般，可以试试别的礼物。`}</p>`).join('')}
  </aside>`;
}

function orders(s) {
  const groups = {waiting:'待寄送', ongoing:'进行中', done:'已完成'};
  const ready = s.gifts.filter(g => g.status === 'ready');
  const items = s.gifts.filter(g => g.order && groups[orderGroup(g.status)]);
  const active = ordersFilter || Object.keys(groups).find(group => items.some(g => orderGroup(g.status) === group)) || 'waiting';
  const shown = items.filter(g => orderGroup(g.status) === active);
  const messages = {
    waiting:['暂无待寄礼物',ready.length ? `${ready.map(g => g.name).join('、')}已解锁，等待${s.name}申请领取。` : '家人申请领取后，礼物会显示在这里。'],
    ongoing:['暂无在途礼物','登记寄出后，可以在这里更新进度。'],
    done:['暂未收到礼物','家人确认收到后，礼物会移到这里。']
  };
  return `${bar('礼物管理')}<div class="stack">
    ${tabs(groups,active,'f-filter-orders')}
    ${preferences(s)}
    ${shown.map(g => `<section class="card stack">
      <div class="line">${giftArt(g.day,'f-gift')}
        ${label(g.name,`收件人 · ${g.order.recipient || s.name}`)}
      </div>
      <div class="between f-order-line">
        ${tag(orderLabel(g.status),g.status === 'waiting')}
        ${g.status === 'waiting' ? `<button class="small muted" data-act="f-cancel" ${dataDay(g.day)}>取消申请</button>`
          : `<span class="muted small">${esc(g.order.carrier)}</span>`}
      </div>
      ${btn(({done:'查看详情',waiting:'去寄送'})[g.status] || '查看寄件进度','f-order',
        g.status === 'waiting' ? 'orange':'soft',dataDay(g.day))}
    </section>`).join('') || empty('gift',...messages[active])}
    <div class="group">${row('award','奖励与成就','查看已解锁的礼物','go:F09')}</div>
  </div>`;
}

function addressFields(address, fallback = {}) {
  return field('收件人','recipient',address.recipient || fallback.recipient || '', 'text','maxlength="30" required')
    + field('联系电话','phone',address.phone || fallback.phone || '', 'tel','maxlength="24" required')
    + field('收货地址','address',address.address || fallback.address || '', 'text','maxlength="160" required');
}

const orderAbsent = (message = '当前没有可查看的订单') =>
  bar('礼物详情','F06') + empty('box',message,'请返回礼物管理，查看最新状态。');

function shipment(s) {
  const g = giftByDay(s);
  if (!g?.order || g.status !== 'waiting') return orderAbsent('当前订单无需寄送');
  const time = s.date + 'T' + s.time;
  return `${bar('寄件登记','F06')}<div class="stack">
    <div class="line">${giftArt(g.day,'f-thumb')}${label(g.name,'子女自行寄送 · 仅登记')}</div>
    <div class="card stack">
      <h3 class="line">${icon('map-pin',22)} 核对收货信息</h3><p class="small muted">课堂演示，请勿填写真实地址与电话。</p>
      ${addressFields(g.order,s.settings)}
    </div>
    <div class="card stack">
      <div class="between"><h3>运单信息</h3><button class="green small strong" data-act="f-fill">填入演示运单</button></div>
      ${field('快递公司','carrier',s.settings.carrier,'text','maxlength="40" required')}
      ${field('运单号','tracking','','text','maxlength="40" required')}
      ${field('寄出时间','sent_at',time,'datetime-local',`max="${time}" step="60" placeholder="年-月-日 时:分" required`)}
      <label class="line small f-permission"><input id="save" type="checkbox">
        已取得授权，将收货信息和快递公司设为常用</label>
    </div>
    <p class="note small">请使用演示运单，不要填写真实信息。提交不会下单或扣费。</p>
    ${btn('确认寄出','f-ship','primary',dataDay(g.day))}
  </div>`;
}

function tracking(s) {
  const g = giftByDay(s);
  if (!g?.order || !(inTransit(g.status) || g.status === 'done')) return orderAbsent();
  const o = g.order;
  const next = transitStates[transitStates.indexOf(g.status)+1];
  return `${bar('寄件进度','F06')}<div class="stack">
    <div class="line">${giftArt(g.day,'f-gift')}${label(g.name,orderLabel(g.status))}</div>
    <section class="card stack">
      <div class="between"><h3>物流进度</h3>${tag('子女录入 · 演示')}</div>
      <div class="f-waybill">${esc(o.carrier)} · ${esc(o.tracking)}</div>
      <ol class="f-timeline">${[...o.events].reverse().map(e => `<li>
        <strong>${esc(orderLabel(e.status))}</strong>
        <p class="muted small">${esc(e.time.replace('T',' '))}</p></li>`).join('')}</ol>
      ${g.status === 'done' ? '<p class="green">已完成寄送</p>' :
        g.status === 'arrived' ? `<p class="green">等待${esc(s.name)}确认收货</p>`
        : btn(next === 'arrived' ? '更新为已送达' : '更新为'+orderLabel(next),'f-progress','primary',`${dataDay(g.day)} data-status="${next}"`)}
    </section>
    <div class="card stack">
      ${pair('收件人',o.recipient)}
      ${pair('联系电话',o.phone)}
      ${pair('收货地址',o.address)}
    </div>
  </div>`;
}

function awards(s) {
  return `${bar('奖励与成就','F05','<button class="small green strong" data-act="f-rules">规则说明</button>')}
    <div class="stack">
      <section class="f-banner between">
        <div class="grow"><p>${esc(s.name)}累计签到</p>
          <h2><strong>${s.total}</strong> 天</h2></div>
        ${icon('award',78)}
      </section>
      <h3>连续签到里程碑</h3>
      ${s.gifts.map(g => {
        const days = g.unlocked ? g.day : Math.min(g.day,s.streak);
        return `<button class="card stack f-action w100" data-act="f-badge" ${dataDay(g.day)}>
          <div class="line">${giftArt(g.day,'f-thumb')}
            ${label(g.name,'连续签到 '+g.day+' 天')}
            ${g.unlocked ? icon('circle-check-filled',26) : icon('lock',23)}</div>
          <div class="progress"><i style="width:${days/g.day*100}%"></i></div>
          <div class="between small">
            <span>${g.unlocked ? esc(g.unlocked)+' 解锁' : `已连续签到 ${days} 天`}</span>
            ${tag(orderLabel(g.status))}
          </div></button>`;
      }).join('')}
    </div>`;
}

const alertTypes = {
  miss:['签到提醒','bell-ringing'], gift:['待寄提醒','gift'],
  logistics:['物流更新','truck-delivery'], contact:['联系记录','phone']
};

function alerts(s) {
  const list = s.alerts.filter(a => alertsFilter === 'all' ||
    (alertsFilter === 'check') === ['miss','contact'].includes(a.type));
  return `${bar('异常提醒')}<div class="stack">
    ${tabs({all:'全部',check:'签到',gift:'礼物与物流'},alertsFilter,'f-filter-alerts')}
    ${list.map(a => {
      const [title, symbol] = alertTypes[a.type] || ['提醒','bell'];
      const waiting = a.type === 'miss' && !a.resolved && !a.contact;
      return `<article class="card f-notice">
        <button class="line w100 f-action" data-act="f-alert" data-id="${a.id}">
          <div class="grow">
            <div class="line ${waiting ? 'orange-text' : 'green'}">${icon(symbol,22)}
              <strong>${title}</strong>
              ${a.resolved || a.contact || waiting ? tag(a.resolved ? '已解决' : a.contact || '待处理',waiting) : ''}
            </div>
            <p>${esc(a.text)}</p>
          </div>${arrow()}
        </button>
        <div class="between small muted"><span>${esc(a.time)}</span>
          ${a.read ? '<span>已读</span>' : `<button class="green" data-act="f-read" data-id="${a.id}">标记已读</button>`}
        </div>
      </article>`;
    }).join('') || empty('bell','暂无提醒','有新的事项时，会显示在这里。')}
    <p class="small muted">每天 ${esc(s.settings.cutoff)} 后打开或刷新应用时检查签到。未签到不代表发生危险。</p>
    ${btn('联系'+s.name,'f-contact','soft')}
  </div>`;
}

function contact(s) {
  const phone = s.settings.elder_phone;
  const notice = s.alerts.find(a => a.id === contactId);
  const target = (kind, title, symbol, style) => {
    const inside = icon(symbol,24)+title;
    return `<button class="btn line ${style}" data-act="f-sim" data-kind="${kind}">${inside}</button>`;
  };
  return `${bar('紧急联系',contactOrigin)}
    <div class="stack center f-contact">
      ${art('grandma','f-portrait')}
      <div><h2>${esc(s.name)}</h2><p class="green">${esc(phone || '暂未分享联系方式')}</p></div>
      ${phone ? target('tel','拨打电话','phone','primary') + target('sms','发送短信','message','outline') : ''}
      <p class="muted small">演示号码，不会拨号或发送短信。</p>
      <div class="card stack">
        <h3>记录联系结果</h3>
        <div class="line">
          ${['已联系','未接通'].map(t => btn(t,'f-result',notice?.contact === t ? 'primary' : 'soft',`data-result="${t}"`)).join('')}
        </div>
        <p class="small muted">联系记录不计作签到。本应用不提供救援服务。</p>
      </div>
    </div>`;
}

function settings(s) {
  const m = s.settings;
  return `${bar('我的')}
    <div class="stack">
      <div class="line f-profile">${art('daughter','f-avatar')}${label('子女 · 女儿','演示账号')}</div>
      <div class="group">
        ${row('users','绑定老人',s.name,'f-bound')}
        ${row('map-pin','收货地址',m.address || '尚未设置','f-address')}
        ${row('bell','未签到提醒','每天 '+m.cutoff,'f-cutoff')}
      </div>
      <div class="group">
        ${row('heart','偏好与习惯',s.confirmed_habit ? '签到习惯 '+s.confirmed_habit : '查看偏好或提议提醒时间','f-prefs')}
        ${row('shield-check','隐私与授权',m.share ? '已授权查看签到照片':'未授权查看签到照片','f-bound')}
      </div>
      ${btn('解除绑定','f-unbind','danger')}
      ${btn('退出登录','f-logout','outline')}
    </div>`;
}

const pages = {F01:login,F02:home,F03:detail,F04:history,F05:stats,F06:orders,
  F07:shipment,F08:tracking,F09:awards,F10:alerts,F11:contact,F12:settings};

export function render(page,s) {
  if (currentScene !== s.sceneId || page === 'F01') {
    currentScene = s.sceneId;
    selectedDate = month = ordersFilter = '';
    selectedDay = 7;
    contactId = null;
    contactOrigin = 'F10';
    detailOrigin = 'F02';
    datesFilter = alertsFilter = 'all';
    period = 'month';
  }
  if (page !== 'F06') ordersFilter = '';
  return (pages[page] || home)(s);
}

function values(ids) {
  const data = {};
  for (const key of ids) {
    const input = $('#'+key);
    if (input.reportValidity && !input.reportValidity()) return null;
    if (input.required && !input.value.trim()) {
      input.focus();
      toast('请填写'+input.closest('label').textContent.trim());
      return null;
    }
    data[key] = input.value.trim();
  }
  return data;
}

function openOrder(g) {
  if (!g?.order) return go('F06');
  selectedDay = g.day;
  go(g.status === 'waiting' ? 'F07' : 'F08');
}

async function updateSettings(keys, message) {
  const payload = values(keys);
  if (!payload) return;
  await api('settings',payload);
  close();
  draw();
  toast(message);
}

async function showAlert(s, id) {
  const a = s.alerts.find(item => item.id === id);
  if (!a) { await refresh(); return; }
  const next = a.read ? s : await api('alert',{id,read:true});
  if (a.type === 'miss' || a.type === 'contact') {
    contactId = a.id;
    contactOrigin = 'F10';
    go('F11');
  } else {
    openOrder(giftByDay(next,a.day));
  }
}

export async function action(key,el,s) {
  const d = el.dataset;
  const g = giftByDay(s,d.day);
  switch (key) {
    case 'f-login':
      await api('login');
      return draw();
    case 'f-code':
      await api('code');
      return draw();
    case 'f-reconnect':
      return reconnect();
    case 'f-refresh':
      await refresh();
      return toast('已刷新签到状态');
    case 'f-check':
      selectedDate = d.date;
      detailOrigin = d.from;
      return go('F03');
    case 'f-zoom': {
      const c = s.checks.find(item => item.date === d.date);
      if (!c?.photo) return toast('照片未分享');
      return modal('签到照片',photo(c,'f-full'));
    }
    case 'f-month':
      month = el.value;
      return draw();
    case 'f-filter-days':
      datesFilter = d.key;
      return draw();
    case 'f-period':
      period = d.key;
      return draw();
    case 'f-filter-orders':
      ordersFilter = d.key;
      return draw();
    case 'f-cancel':
      if (await ask('取消本次申请？','保留领取资格，老人可以重新申请同一份礼物。','确认取消')) {
        await api('cancel',{day:g.day});
        draw();
        toast('申请已取消，领取资格保留');
      }
      return;
    case 'f-order':
      return openOrder(g);
    case 'f-fill':
      $('#carrier').value = '演示快递';
      $('#tracking').value = 'DEMO-'+s.date.replaceAll('-','')+'-'+selectedDay;
      $('#sent_at').value = s.date+'T'+s.time;
      return toast('已填入演示运单，请核对信息');
    case 'f-ship': {
      const fields = values(['recipient','phone','address','carrier','tracking','sent_at']);
      if (!fields) return;
      // 有些浏览器返回带空格或零秒的时间，统一为服务端要求的 YYYY-MM-DDTHH:mm。
      fields.sent_at = fields.sent_at.replace(' ','T').replace(/(T\d\d:\d\d):00(?:\.0+)?$/,'$1');
      if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(fields.sent_at)) {
        $('#sent_at').focus();
        return toast('请按 年-月-日 时:分 填写寄出时间');
      }
      if (fields.sent_at > s.date+'T'+s.time) return toast('寄出时间不得晚于当前演示时间');
      await api('ship',{day:g.day,...fields,save:$('#save').checked});
      go('F08');
      return toast('已登记寄出');
    }
    case 'f-progress':
      await api('progress',{day:g.day,status:d.status});
      draw();
      return toast('已同步至老人端');
    case 'f-rules':
      return modal('奖励说明',`<div class="stack">
        <p>连续签到 7 天、14 天和 30 天，分别解锁鸡蛋礼盒、牛奶礼盒和生活暖心礼。</p>
        <p>每天只记一次。缺签后连续天数重新计算，累计天数和已解锁的资格保留。</p>
        <p>每份奖励只解锁一次。老人申请领取后，由子女准备和寄送礼物。</p>
        ${btn('知道了','close')}</div>`);
    case 'f-badge':
      return modal(g.name,`<div class="stack">
        ${pair('解锁条件',`连续签到 ${g.day} 天`)}
        ${pair('解锁日期',g.unlocked || '尚未解锁')}
        ${pair('当前状态',orderLabel(g.status))}
        ${g.unlocked ? btn(g.order ? '查看订单' : '查看礼物管理','f-order','primary',dataDay(g.day)) : btn('知道了','close')}
      </div>`);
    case 'f-filter-alerts':
      alertsFilter = d.key;
      return draw();
    case 'f-alert':
      return showAlert(s,Number(d.id));
    case 'f-read':
      await api('alert',{id:Number(d.id),read:true});
      return draw();
    case 'f-contact':
      contactId = null;
      contactOrigin = d.from || 'F10';
      return go('F11');
    case 'f-sim':
      return toast(d.kind === 'tel' ? '演示拨号，未发起通话' : '演示短信，未发送消息');
    case 'f-result': {
      const result = d.result;
      const data = await api('alert',{id:contactId,contact:result,read:true});
      if (contactId === null) contactId = data.alerts.find(a => a.type === 'contact')?.id || null;
      draw();
      return toast('已记录为“'+result+'”');
    }
    case 'f-bound':
      return modal('家庭与权限',`<div class="stack">
        ${pair('已绑定',s.name)}
        ${pair('照片分享',s.settings.share ? '已获授权' : '未获授权')}
        <p class="small">照片分享由老人本人管理，位置每次单独授权。老人关闭分享或解除绑定后，子女无法再查看签到照片和位置。</p>
        ${btn('重新连接老人端','f-reconnect')}
        ${btn('联系'+s.name,'f-contact','soft','data-from="F12"')}
        ${btn('解除绑定','f-unbind','danger')}
      </div>`);
    case 'f-address':
      return modal('常用收货信息',`<div class="stack">
        ${addressFields(s.settings)}
        ${field('常用快递公司（选填）','carrier',s.settings.carrier,'text','maxlength="40"')}
        <p class="small muted">请在获得老人授权后保存。修改不会覆盖已登记的订单。</p>
        ${btn('已获授权，保存','f-save-address')}
      </div>`);
    case 'f-save-address':
      return updateSettings(['recipient','phone','address','carrier'],'收货信息已保存');
    case 'f-cutoff':
      return modal('未签到提醒',`<div class="stack">
        ${field('每天的截止时间','cutoff',s.settings.cutoff,'time','required')}
        <p class="small muted">到点仍未签到时，打开或刷新本应用即可看到提醒。每天只提醒一次。</p>
        ${btn('保存','f-save-cutoff')}
      </div>`);
    case 'f-save-cutoff':
      return updateSettings(['cutoff'],'提醒时间已更新');
    case 'f-prefs':
      return modal('偏好与习惯',`<div class="stack">
        ${preferences(s) || '<p class="muted">尚未收到礼物评价</p>'}
        ${pair('老人提醒',s.settings.remind)}
        ${pair('签到习惯',s.confirmed_habit || '暂未确认')}
        ${field('建议老人改为','suggest',s.confirmed_habit || s.settings.remind,'time','required')}
        <p class="small muted">需由老人确认后生效。老人可在自己的设置中修改或删除偏好。</p>
        ${btn('发送时间建议','f-suggest')}
      </div>`);
    case 'f-suggest':
      return updateSettings(['suggest'],'已建议，等待老人确认');
    case 'f-unbind':
      if (await ask('解除家庭绑定？','解绑后将无法查看该老人的签到照片、联系方式和个人偏好。','确认解绑')) {
        await api('unbind');
        go('F01');
      }
      return;
    case 'f-logout':
      await api('logout');
      return go('F01');
  }
}
