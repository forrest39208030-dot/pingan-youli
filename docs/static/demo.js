import { api, ask, btn, draw, esc, giftArt, icon, statusText, toast } from './ui.js'
export function render(_,s){
  const late=s.scene==='late',trial=s.scene==='trial', branch=late||trial
  return `<div class="stack">
    <div class="between"><h1>场景设置</h1><button class="circle-btn" data-act="exit" aria-label="返回应用">${icon('x',26)}</button></div>
    <section class="demo-summary stack">
      <div class="between"><strong>${late?'超时场景':trial?'里程碑体验':'日常主线'}</strong><span>${esc(s.date)}　${esc(s.time)}</span></div>
      <h2>${s.today?'今天已签到':'今天待签到'} · 连续 ${s.streak} 天</h2>
      <p>${s.bound?'家庭已绑定':'等待绑定'}　累计 ${s.total} 天</p>
    </section>
    <h2>切换场景</h2>
    <div class="card stack">
      <p>${branch?'当前场景独立运行。返回时会清除本次体验，主线中的记录和设置会保留。':'切换到 18:01 的独立家庭样例，查看未签到提醒。当前记录会保留。'}</p>
      ${btn(branch?'返回主线 · 09:12':'演示未签到 · 18:01',branch?'main':'late')}
    </div>
    ${branch?'':`<section class="card stack">
      <h3>直接体验奖励解锁</h3>
      <p class="small muted">使用已绑定的独立样例，拍照签到后解锁相应礼物。返回主线后不影响原有进度。</p>
      <div class="line">${s.gifts.map(g=>btn(g.day+' 天','trial','soft','data-day="'+g.day+'"')).join('')}</div>
    </section>`}
    <h2>礼物进度</h2>
    <div class="group">${s.gifts.map(g=>`<div class="demo-gift stack">
      <div class="line">${giftArt(g.day)}<strong class="grow">${esc(g.name)}</strong><span class="tag">${statusText(g.status)}</span></div>
      ${['sent','transit','delivery'].includes(g.status)?`<div class="line">${g.status!=='delivery'?btn(g.status==='sent'?'模拟运输':'模拟派送','progress','soft',`data-day="${g.day}" data-status="${g.status==='sent'?'transit':'delivery'}"`):''}${btn('模拟送达','progress','primary',`data-day="${g.day}" data-status="arrived"`)}</div>`:''}
    </div>`).join('')}</div>
    <p class="small muted">只有子女登记寄出后才能推进物流。到达后仍需老人亲自确认收货。</p>
    <h2>重新开始</h2>
    <div class="card stack">
      <p>选择恢复默认演示，可直接体验第 7 天签到。也可从账号绑定开始。两种方式都会清除本浏览器中的现有演示记录。</p>
      <button class="btn primary" data-act="reset" data-sample="yes">恢复默认演示</button>
      ${btn('清除数据并从绑定开始','reset','outline')}
    </div>
    <p class="center muted small">时间与物流为模拟数据，记录仅在本浏览器中保存。<br>请勿填写真实地址和电话。</p>
  </div>`
}
export async function action(key,el){
  if(key==='reset' && !await ask('确认初始化？','将清除所有场景中的签到照片、订单和个人设置。此操作无法撤销。','清除并初始化'))return
  if(!['late','trial','main','reset','progress'].includes(key))return
  await api(key,key==='trial'?{day:+el.dataset.day}:key==='progress'?{day:+el.dataset.day,status:el.dataset.status}:key==='reset'?{confirm:true,sample:el.dataset.sample==='yes'}:{})
  draw()
  if(parent!==window && ['late','trial','main','reset'].includes(key))return parent.PA_CLOSE(key)
  toast(({reset:'已重新开始',main:'已恢复主线',late:'已进入超时场景',trial:'请在老人端完成签到',progress:'物流已更新'})[key])
}
