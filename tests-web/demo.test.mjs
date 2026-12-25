// 运行 node --test tests-web/demo.test.mjs。每个用例在独立内存中模拟一个浏览器。
import test from 'node:test';
import assert from 'node:assert/strict';
import { dispatch } from '../docs/static/state.mjs';

const sample = {source: 'sample', photo: '', location: ''};
// 8 × 8 纯蓝色 JPEG，仅用于验证照片字段，不使用真实摄像头或个人信息。
const jpeg = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAAIAAgDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAf/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAABQf/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwCOALiMf//Z';

function browser() {
  let store = {};
  let now = Date.parse('2026-12-26T09:12:00+08:00');
  function call(path, data = {}) {
    // 用存储副本执行操作，模拟读写浏览器存储时的对象拷贝，失败不提交。
    const current = structuredClone(store);
    const result = dispatch(current, path, data, new Date(now));
    store = structuredClone(current);
    return result;
  }
  function bind() {
    call('family/login');
    const { code } = call('family/code');
    return call('elder/bind', { code, consent: true });
  }
  return {
    call, bind,
    sign: () => call('elder/checkin', sample),
    advance: ms => { now += ms; }
  };
}

test('登录、验证绑定码、确认授权和解绑', () => {
  const {call, advance} = browser();
  assert.throws(() => call('family/code'));
  call('family/login');
  const expired = call('family/code').code;
  assert.match(expired, /^\d{6}$/);
  advance(601_000);
  assert.throws(() => call('elder/bind', {code: expired, consent: true}));
  const {code} = call('family/code');
  assert.throws(() => call('elder/bind', {code: 'abc', consent: true}));
  assert.throws(() => call('elder/bind', {code, consent: false}));
  assert.deepEqual(call('family/state').checks, []);
  assert.equal(call('elder/bind', {code, consent: true}).streak, 6);
  assert.equal(call('family/state').checks.length, 6);
  assert.throws(() => call('elder/bind', {code, consent: true}));
  call('family/unbind');
  assert.deepEqual(call('family/state').checks, []);
  assert.equal(call('elder/state').bound, false);
});

test('同日重复签到只保留首次照片，关闭分享后子女看不到照片和位置', () => {
  const {call, bind, sign} = browser();
  bind();
  const location = '30.1, 110.2';
  call('elder/checkin', {source: 'camera', photo: jpeg, location});
  const repeated = sign();
  assert.equal(repeated.total, 7);
  assert.equal(repeated.today.source, 'camera');
  assert.equal(call('family/state').today.photo, jpeg);
  assert.equal(call('family/state').today.location, location);
  call('elder/settings', {share: false});
  const hidden = call('family/state');
  assert.equal(hidden.today.time, '09:12');
  assert.ok(!hidden.today.photo && !hidden.today.location);
  assert.ok(hidden.checks.every(row => !row.photo && !row.location));
  assert.equal(call('elder/state').today.photo, jpeg);
  call('elder/settings', {share: true});
  assert.equal(call('family/state').today.photo, jpeg);
});

for (const day of [7, 14, 30]) {
  test('第 ' + day + ' 天现场解锁并申请，离开体验后恢复原来的主线', () => {
    const {call, bind, sign} = browser();
    bind();
    call('elder/settings', {name: '原演示用户'});
    const trial = call('demo/trial', {day});
    assert.equal(trial.trialDay, day);
    assert.equal(trial.streak, day - 1);
    assert.ok(!trial.today);
    const gifts = call('elder/state').gifts;
    assert.deepEqual(gifts.map(g => g.day), [7, 14, 30]);
    for (const g of gifts) assert.equal(g.status, g.day < day ? 'ready' : 'locked');
    assert.throws(() => call('elder/claim', {day}));
    assert.equal(sign().streak, day);
    assert.equal(sign().total, day);
    call('elder/claim', {day});
    const waiting = call('family/state').gifts.filter(g => g.status === 'waiting');
    assert.deepEqual(waiting.map(g => g.day), [day]);
    call('demo/main');
    const home = call('elder/state');
    assert.equal(home.name, '原演示用户');
    assert.equal(home.streak, 6);
    assert.ok(!home.today && home.gifts.every(g => g.status === 'locked'));
  });
}

test('礼物申请、取消、运单时间、物流、收货和评价', () => {
  const {call, bind, sign} = browser();
  bind();
  const {date} = sign();
  const item = {day: 7};
  call('elder/claim', item);
  assert.throws(() => call('elder/claim', item));
  assert.equal(call('family/cancel', item).gifts[0].status, 'ready');
  call('elder/claim', item);
  assert.throws(() => call('elder/receive', item));
  assert.throws(() => call('elder/rate', {...item, value: '很喜欢'}));
  const order = {
    ...item, recipient: '王奶奶', address: '演示街道', phone: '00000000000',
    carrier: '演示快递', tracking: 'DEMO123', save: true
  };
  assert.throws(() => call('family/ship', {...order, sent_at: date + 'T09:13'}));
  call('family/ship', {...order, sent_at: date + 'T09:12'});
  assert.throws(() => call('family/cancel', item));
  call('family/progress', {...item, status: 'transit'});
  assert.throws(() => call('family/progress', {...item, status: 'sent'}));
  call('demo/progress', {...item, status: 'arrived'});
  assert.equal(call('elder/state').gifts[0].status, 'arrived');
  call('elder/receive', item);
  call('elder/rate', {...item, value: '很喜欢'});
  call('family/logout');
  const reopened = call('family/login');
  assert.equal(reopened.settings.address, order.address);
  assert.equal(reopened.gifts[0].status, 'done');
  assert.equal(reopened.prefs[7], '很喜欢');
  call('elder/rate', {...item, value: ''});
  assert.ok(!call('family/state').prefs[7]);
});

test('漏签中断连续天数，提醒建议需要本人确认，过期建议不生效', () => {
  const {call, bind, sign, advance} = browser();
  bind();
  call('elder/settings', {remind: '08:30'});
  advance(86_400_000);
  const next = sign();
  assert.equal(next.total, 7);
  assert.equal(next.streak, 1);
  assert.equal(next.gifts[0].status, 'locked');
  assert.equal(next.habit, '09:00');
  assert.equal(next.settings.remind, '08:30');
  call('family/settings', {suggest: '10:15'});
  assert.throws(() => call('elder/habit', {
    accept: true, expected: '09:00', expected_source: 'history'
  }));
  assert.equal(call('elder/state').settings.remind, '08:30');
  call('elder/habit', {accept: true, expected: '10:15', expected_source: 'family'});
  assert.equal(call('elder/state').settings.remind, '10:15');
  assert.equal(call('family/state').confirmed_habit, '10:15');
});

test('傍晚提醒不重复，联系不代替签到，临时记录不影响主线', () => {
  const {call, bind, sign} = browser();
  bind();
  sign();
  call('elder/claim', {day: 7});
  const main = call('family/state');
  call('demo/late');
  const late = call('family/state');
  assert.equal(late.time, '18:01');
  const misses = () => call('family/state').alerts.filter(n => n.type === 'miss');
  assert.equal(misses().length, 1);
  const id = misses()[0].id;
  call('family/alert', {id, contact: '已联系', read: true});
  assert.equal(misses()[0].contact, '已联系');
  assert.ok(!call('family/state').today);
  sign();
  assert.ok(misses()[0].resolved);
  call('demo/main');
  const restored = call('family/state');
  for (const key of ['today', 'checks', 'alerts', 'gifts', 'settings']) {
    assert.deepEqual(restored[key], main[key]);
  }
});

test('清空记录必须确认，重置同时清除临时场景和主线', () => {
  const {call, bind, sign} = browser();
  bind();
  sign();
  assert.throws(() => call('demo/reset'));
  assert.ok(call('demo/state').today);
  call('demo/trial', {day: 30});
  sign();
  call('demo/reset', {confirm: true});
  const clean = call('demo/state');
  assert.equal(clean.scene, 'main');
  assert.ok(!clean.bound && !clean.today);
  assert.equal(call('family/state').logged, false);
  assert.equal(call('elder/state').logged, false);
});
