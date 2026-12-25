// Browser demo: every order and alert belongs to the current scene only.
const names = {7: '鸡蛋礼盒', 14: '牛奶礼盒', 30: '生活暖心礼'};
const stages = ['sent', 'transit', 'delivery', 'arrived'];
const labels = {
  sent: '已寄出', transit: '运输中', delivery: '派送中',
  arrived: '已送达，请老人确认收货', done: '已确认收货'
};

function require(condition, message) {
  if (!condition) throw new Error(message);
}

function field(value = '', max = 100) {
  require(typeof value === 'string' && value.length <= max && !value.includes('\0'),
    '请检查输入内容和长度');
  return value.trim();
}

function recipientFields(data) {
  const phone = field(data.phone, 50);
  require(!phone || (/^[0-9 ()+-]+$/.test(phone) && /^\d{7,15}$/.test(phone.replace(/\D/g, ''))),
    '请填写正确的联系电话');
  return {recipient: field(data.recipient, 50), phone, address: field(data.address, 240)};
}

function notify(scene, date, type, text, day = null) {
  const notice = {
    id: (scene.alerts[0]?.id || 0) + 1,
    type, text, date, time: date + ' ' + scene.time, day,
    read: false, resolved: false, contact: ''
  };
  scene.alerts.unshift(notice);
  return notice;
}

function resolve(scene, day, type) {
  for (const a of scene.alerts) {
    if (a.type === type && a.day === day) a.resolved = true;
  }
}

export function checkReminders(scene, role, date) {
  if (!scene.bound || role === 'demo' || scene.checks.some(c => c.date === date)) return;
  const elder = role === 'elder';
  const type = elder ? 'remind' : 'miss';
  const due = elder ? scene.settings.remind : scene.settings.cutoff;
  if (scene.time < due || scene.alerts.some(a => a.date === date && a.type === type)) return;
  notify(scene, date, type, elder ? '今天还没有签到，记得向家人报平安' :
    '今天还没有收到签到记录，可以联系确认一下');
}

export function alertAction(scene, data, date) {
  const contact = field(data.contact);
  require(['', '已联系', '未接通'].includes(contact), '请选择联系结果');
  let notice;
  if (data.id == null && contact) {
    notice = notify(scene, date, 'contact', '联系记录 · ' + contact);
  } else {
    require(Number.isInteger(data.id), '请选择提醒');
    notice = scene.alerts.find(a => a.id === data.id && a.type !== 'remind');
    require(notice, '没有找到这条提醒');
  }
  if (contact) {
    require(['miss', 'contact'].includes(notice.type), '请选择未签到提醒');
    notice.contact = contact;
    if (notice.type === 'contact') notice.text = '联系记录 · ' + contact;
  }
  notice.read = true;
}

export function giftList(scene, demo = false) {
  return [7, 14, 30].map(day => {
    const unlocked = scene.rewards[day] || '';
    const current = scene.orders[day];
    const active = current && current.status !== 'cancelled';
    const status = active ? current.status : unlocked ? 'ready' : 'locked';
    const gift = {day, name: names[day], status};
    if (demo) return gift;
    let order = null;
    if (active) {
      const {recipient, phone, address, carrier, tracking, sent_at, events} = current;
      order = {recipient, phone, address, carrier, tracking, sent_at,
        events: events.map(e => ({...e}))};
    }
    return {...gift, unlocked, order};
  });
}

export function orderAction(scene, action, data, date) {
  const {day} = data;
  require(Number.isInteger(day) && names[day], '请选择有效礼物');
  require(scene.rewards[day], '还未达到领取条件');
  const order = scene.orders[day];
  const status = order?.status;
  if (action === 'claim') {
    require(!order || status === 'cancelled', '此礼物已经申请过了');
    // Reapplying reuses the same milestone and the newly confirmed address.
    scene.orders[day] = {...recipientFields(data), status: 'waiting',
      carrier: '', tracking: '', sent_at: '', events: []};
    notify(scene, date, 'gift', names[day] + '待寄送，请核对收件信息', day);
    return;
  }
  if (action === 'rate') {
    require(status === 'done', '确认收货后才可以评价');
    require(['很喜欢', '一般般', ''].includes(data.value), '请选择评价');
    if (data.value) scene.prefs[day] = data.value;
    else delete scene.prefs[day];
    return;
  }
  let next, stamp = date + ' ' + scene.time;
  if (action === 'cancel' || action === 'ship') {
    require(status === 'waiting', '只有待寄送的礼物才能进行此操作');
    if (action === 'cancel') {
      order.status = 'cancelled';
      resolve(scene, day, 'gift');
      return;
    }
    const details = {...recipientFields(data), carrier: field(data.carrier, 50)};
    require(Object.values(details).every(Boolean), '请填写收件人、电话、地址和快递公司');
    const tracking = field(data.tracking);
    require(/^[a-zA-Z0-9-]{3,40}$/.test(tracking), '单号应为 3 至 40 位字母、数字或短横线');
    // Calendar validation only. Compare wall clock strings, independent of device timezone.
    const sent_at = field(data.sent_at);
    const instant = new Date(sent_at + ':00Z');
    require(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(sent_at) && instant.getUTCFullYear() > 0 &&
      instant.toISOString().slice(0,16) === sent_at, '请填写有效寄件时间');
    require(sent_at <= date + 'T' + scene.time, '寄件时间不能晚于演示时钟');
    Object.assign(order, details, {tracking, sent_at});
    if (data.save === true) Object.assign(scene.settings, details);
    resolve(scene, day, 'gift');
    next = 'sent';
    stamp = sent_at.replace('T', ' ');
  } else if (action === 'progress') {
    next = field(data.status);
    require(stages.includes(status) && stages.indexOf(next) > stages.indexOf(status),
      '物流状态只能向前更新');
  } else if (action === 'receive') {
    if (status === 'done') return;
    require(status === 'arrived', '请等待礼物送达');
    next = 'done';
  } else {
    throw new Error('操作不存在');
  }
  order.status = next;
  order.events.push({status: next, time: stamp});
  resolve(scene, day, 'logistics');
  notify(scene, date, 'logistics', names[day] + ' · ' + labels[next], day);
}
