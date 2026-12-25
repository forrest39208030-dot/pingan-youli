// 单浏览器课堂演示。主线与临时体验完全分开，数据由调用方在本地保存。
import { orderAction, alertAction, checkReminders, giftList } from './gifts.mjs';

const milestones = [7, 14, 30];
const addressFields = ['recipient', 'phone', 'address', 'carrier'];
const sample = './sample.jpg';
const dayMs = 86400000;
const shanghaiDay = now => new Date(now.getTime() + 8 * 3600000).toISOString().slice(0, 10);
const shift = (date, days) => new Date(Date.parse(date) + days * dayMs).toISOString().slice(0, 10);
const uid = () => Array.from(crypto.getRandomValues(new Uint32Array(4)), n => n.toString(16).padStart(8, '0')).join('');

function ensure(condition, message) {
  if (!condition) throw new Error(message);
}

function text(value, limit = 100) {
  ensure(typeof value === 'string' && value.length <= limit && !value.includes('\0'), '请检查输入内容和长度');
  return value.trim();
}

function seed(date, scene = 'main', trialDay = null) {
  const bound = scene !== 'main';
  const count = (trialDay || 7) - 1;
  const times = ['09:06', '09:11', '09:20', '09:08', '09:12', '09:05'];
  const checks = Array.from({length: count}, (_, i) => ({
    date: shift(date, -1 - i), time: times[i] || '09:12', source: 'sample',
    photo: sample, location: ''
  }));
  const rewards = {};
  for (const day of milestones) {
    if (day <= count) rewards[day] = shift(date, day - count - 1);
  }
  return {
    scene, sceneId: uid(), trialDay, since: shift(date, -count),
    time: scene === 'late' ? '18:01' : '09:12', name: '王奶奶',
    bound, familyLogged: bound, code: '', codeUntil: 0,
    checks, rewards, orders: {}, prefs: {}, alerts: [],
    suggestion: '', confirmed: '', retryAfter: '',
    settings: {
      share: bound, infer: true, remind: trialDay ? '08:30' : '09:00', cutoff: '18:00',
      recipient: '王奶奶', phone: '00000005678', address: '上海市 浦东新区 幸福路 12 号（演示）',
      carrier: '', elder_phone: '00000005678', family_phone: '00000001234'
    }
  };
}

function stats(s, date) {
  const days = new Set(s.checks.filter(c => c.date <= date).map(c => c.date));
  let cursor = days.has(date) ? date : shift(date, -1);
  let streak = 0;
  while (days.has(cursor)) {
    streak++;
    cursor = shift(cursor, -1);
  }
  return { streak, total: days.size };
}

// 重新计算最近两周的习惯，避免跨日后使用已经过期的建议。
function suggestion(s, date) {
  if (s.suggestion) return { habit: s.suggestion, habit_source: 'family' };
  if (!s.settings.infer || s.retryAfter > date) return null;
  const start = shift(date, -13);
  const hours = new Map();
  let count = 0;
  for (const c of s.checks) {
    if (c.date < start || c.date > date) continue;
    count++;
    const hour = c.time.slice(0, 2) + ':00';
    hours.set(hour, (hours.get(hour) || 0) + 1);
  }
  if (count >= 7) {
    for (const [hour, hits] of hours) {
      if (hits * 10 >= count * 7 && hour !== s.settings.remind && hour !== s.confirmed) {
        return { habit: hour, habit_source: 'history' };
      }
    }
  }
  return null;
}

function respond(s, data, date) {
  const proposed = suggestion(s, date);
  if ('expected' in data || 'expected_source' in data) {
    ensure(proposed && (!('expected' in data) || proposed.habit === data.expected) &&
      (!('expected_source' in data) || proposed.habit_source === data.expected_source),
      '建议已更新，请重新确认');
  }
  ensure(proposed, '暂无需要确认的习惯建议');
  ensure(typeof data.accept === 'boolean', '请选择是否接受');
  s.suggestion = '';
  s.retryAfter = data.accept ? '' : shift(date, 7);
  if (data.accept) s.settings.remind = s.confirmed = proposed.habit;
}

function configure(s, role, data, date) {
  const keys = Object.keys(data);
  const allowed = addressFields.concat(role === 'elder'
    ? ['share', 'infer', 'remind', 'name', 'confirmed_habit']
    : ['cutoff', 'suggest']);
  ensure(keys.length && keys.every(k => allowed.includes(k)), '无权修改此设置');
  const settings = { ...s.settings };
  let name = s.name;
  let proposed = s.suggestion;
  for (const k of keys) {
    if (addressFields.includes(k)) {
      const v = text(data[k], k === 'address' ? 240 : 50);
      if (k === 'phone' && v) {
        const digits = v.replace(/\D/g, '').length;
        ensure(/^[\d ()+-]+$/.test(v) && digits >= 7 && digits <= 15, '请填写正确的联系电话');
      }
      settings[k] = v;
    } else if (k === 'name') {
      name = text(data[k], 20);
      ensure(name, '称呼不能为空');
    } else if (k === 'share' || k === 'infer') {
      ensure(typeof data[k] === 'boolean', '请确认开关状态');
      settings[k] = data[k];
    } else if (k === 'confirmed_habit') {
      ensure(data[k] === '', '请先确认习惯建议');
    } else {
      const value = text(data[k]);
      ensure(/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value), '请检查时间');
      if (k === 'suggest') proposed = value;
      else settings[k] = value;
    }
  }
  Object.assign(s, { settings, name, suggestion: proposed });
  if ('confirmed_habit' in data) {
    s.confirmed = s.suggestion = '';
    s.retryAfter = shift(date, 7);
  }
}

function checkin(s, data, date) {
  if (s.checks.some(c => c.date === date)) return;
  const { source } = data;
  ensure(source === 'sample' || source === 'camera', '请选择拍照或样例模式');
  let photo = sample;
  if (source === 'camera') {
    photo = data.photo;
    ensure(typeof photo === 'string' && photo.startsWith('data:image/jpeg;base64,'), '需要 JPEG 照片');
    ensure(photo.length <= 6990531, '请重新拍摄小于 5 MB 的照片');
    let raw;
    try { raw = atob(photo.slice(23)); } catch { throw new Error('照片数据不完整，请重新拍摄'); }
    ensure(raw.length > 100 && raw.length <= 5242880 && raw.startsWith('\xff\xd8\xff') &&
      raw.endsWith('\xff\xd9'), '请重新拍摄小于 5 MB 的照片');
  }
  const location = text(data.location ?? '', 120);
  s.checks.unshift({ date, time: s.time, source, photo, location });
  for (const a of s.alerts) {
    if (a.date === date && ['miss', 'remind'].includes(a.type)) a.resolved = true;
  }
  const { streak } = stats(s, date);
  for (const day of milestones) {
    if (day <= streak && !s.rewards[day]) s.rewards[day] = date;
  }
}

function switchDemo(store, action, data, date) {
  if (action === 'reset') {
    ensure(data.confirm === true, '请先确认初始化');
    store.main = seed(date);
    delete store.temporary;
  } else if (action === 'main') {
    if (store.temporary) {
      delete store.temporary;
      store.main.sceneId = uid();
    }
  } else if (action === 'late' || action === 'trial') {
    ensure(!store.temporary, '请先回到主线，再切换场景');
    const day = action === 'trial' ? data.day : null;
    ensure(action !== 'trial' || milestones.includes(day), '请选择 7、14 或 30 天');
    store.temporary = seed(date, action, day);
  } else if (action === 'progress') {
    orderAction(store.temporary || store.main, action, data, date);
  } else {
    throw new Error('演示操作不存在');
  }
}

const codeAt = (s, now) => s.codeUntil > now.getTime() / 1000 ? s.code : '';

function act(s, role, action, data, date, now) {
  if (role === 'family' && action === 'login') {
    s.familyLogged = true;
    return;
  }
  if (role === 'elder' && action === 'bind') {
    const code = text(data.code ?? '');
    ensure(/^\d{6}$/.test(code) && code === codeAt(s, now), '绑定码无效或已过期，请核对子女端的六位数字');
    ensure(data.consent === true, '请先确认关系和照片分享授权');
    Object.assign(s, { bound: true, code: '', codeUntil: 0 });
    s.settings.share = true;
    return;
  }
  ensure(role === 'family' ? s.familyLogged : s.bound, '请先登录或绑定');
  if (action === 'logout' && role === 'family') {
    Object.assign(s, { familyLogged: false, code: '', codeUntil: 0 });
    return;
  }
  if (action === 'code' && role === 'family') {
    let code;
    do {
      code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1000000).padStart(6, '0');
    } while (code === s.code);
    s.code = code;
    s.codeUntil = Math.floor(now.getTime() / 1000) + 600;
    return;
  }
  ensure(s.bound, '请先完成家庭绑定');
  if (action === 'settings') return configure(s, role, data, date);
  if (role === 'family') {
    if (action === 'unbind') {
      Object.assign(s, { bound: false, code: '', codeUntil: 0 });
      s.settings.share = false;
      return;
    }
    if (action === 'alert') return alertAction(s, data, date);
    if (['cancel', 'ship', 'progress'].includes(action)) return orderAction(s, action, data, date);
  } else {
    if (action === 'checkin') return checkin(s, data, date);
    if (action === 'habit') return respond(s, data, date);
    if (['claim', 'receive', 'rate'].includes(action)) return orderAction(s, action, data, date);
  }
  throw new Error('当前身份不能执行此操作');
}

function state(s, role, date, revision, now) {
  const { scene, sceneId, trialDay, time } = s;
  const base = { date, time, scene, sceneId, trialDay, revision };
  if (role === 'demo') {
    return { ...base, bound: s.bound, ...stats(s, date), today: s.checks.some(c => c.date === date),
      gifts: giftList(s, true) };
  }
  const logged = role === 'elder' ? s.bound : s.familyLogged;
  const result = { ...base, logged, bound: logged && s.bound, name: '', since: '', streak: 0,
    total: 0, today: null, checks: [], gifts: [], alerts: [], settings: {}, prefs: {},
    habit: '', habit_source: '', confirmed_habit: '' };
  if (role === 'family') {
    result.code = logged ? codeAt(s, now) : '';
    result.code_expires_at = result.code ? s.codeUntil : 0;
  }
  if (!result.bound) return result;
  checkReminders(s, role, date);
  const visible = role === 'elder' || s.settings.share;
  const checks = s.checks.filter(c => c.date <= date).map(c => visible ? {...c} :
    { ...c, photo: null, location: '' }).sort((a,b) => b.date.localeCompare(a.date));
  const alerts = s.alerts.filter(a => (a.type === 'remind') === (role === 'elder'))
    .map(({date: _, ...alert}) => alert);
  return { ...result, ...stats(s, date), name: s.name, since: s.since,
    checks, today: checks[0]?.date === date ? checks[0] : null,
    gifts: giftList(s, false), alerts, settings: {...s.settings}, prefs: {...s.prefs},
    confirmed_habit: s.confirmed, ...(role === 'elder' && suggestion(s, date)) };
}

// 调用方在同一浏览器事务内读取、修改并保存 store。只有组合页面的演示身份，无跨设备登录。
export function dispatch(store, path, data = {}, now = new Date(), previous = {}) {
  const date = shanghaiDay(now);
  if (!store.main) {
    store.main = seed(date);
    store.revision = uid();
  }
  if (path === 'revision') return {revision: date + '.' + store.revision};
  const [role, action] = path.split('/');
  ensure(['elder', 'family', 'demo'].includes(role), '无效的身份');
  if (action !== 'state') {
    const s = store.temporary || store.main;
    ensure((!previous?.scene || previous.scene === s.scene) &&
      (!previous?.sceneId || previous.sceneId === s.sceneId), '演示场景已切换，请刷新后再试');
    ensure(data && typeof data === 'object' && !Array.isArray(data), '请检查输入内容和长度');
    if (role === 'demo') switchDemo(store, action, data, date);
    else act(s, role, action, data, date, now);
    store.revision = uid();
  }
  return state(store.temporary || store.main, role, date, date + '.' + store.revision, now);
}
