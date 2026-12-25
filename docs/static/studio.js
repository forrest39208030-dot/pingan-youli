import { $, brand, icon, esc, modal, close, request, follow } from './ui.js'

const tips = [
 ['体验演示家庭','首次打开已准备好王奶奶和女儿的示例账号。在本浏览器内切换老人端与子女端，无需注册。想从绑定开始，可在「场景设置」中重置。'],
 ['自拍报平安','在老人端首页点「报平安」，按快门用样例签到，也可选择「用相机」自拍。提交后可体验第 7 天礼物。'],
 ['人脸健康自测（可选）','在老人端首页打开「人脸健康自测」。可以用静态样例练习取景，或同意开启相机，保持约 20 秒不动来体验脉率估算。结果仅本人本次查看，不用于诊断，也不会代替签到。'],
 ['子女查看','点击子女首页的最新照片，再浏览签到记录、统计和奖励与成就。尚未分享位置时不会显示位置。'],
 ['领取和寄送','老人打开「礼物」申请鸡蛋礼盒。子女到「礼物」点「去寄送」，填入演示运单，确认后逐步更新到已送达。'],
 ['收货与记忆','老人点「确认收到」，选「很喜欢」。子女在礼物页查看推荐，老人可在「我的」确认 09:00 的提醒建议。'],
 ['未签到时联系','打开「场景设置」，切换到 18:01，在子女端查看提醒并记录联系结果。之后可从场景设置返回主线。']
]
const roles=['elder','family','demo']
let clockTicket=0
const frame=id=>$('#'+id+'-frame')
const narrow=matchMedia('(max-width:779px)')
function focusRole(next){
  if(!['elder','family','both'].includes(next))return
  if(narrow.matches&&next==='both')next='elder'
  document.body.dataset.focus=next
  document.querySelectorAll('[data-pick]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.pick===next))
  if(next==='family')frame('elder').contentWindow.PA_HIDE?.()
}
async function update(revision){
  for(const role of roles){
    frame(role).contentWindow.postMessage({type:'pingan-update',revision},location.origin)
  }
  const ticket=++clockTicket
  try{
    const s=await request('demo/state')
    if(ticket===clockTicket)$('#stage-clock').innerHTML=`${icon('clock',17)} <span>${s.scene==='late'?'超时场景':s.scene==='trial'?'里程碑体验':'演示时间'}</span> <b>${esc(s.time)}</b>`
  }catch(err){
    $('#stage-clock').textContent='等待连接'
    throw err
  }
}
window.PA_PAGE=(role,page)=>{
  if(role==='elder'&&page==='E03') frame('elder').title='老人端 · 自拍签到'
  else if(role==='elder'&&page==='E09') frame('elder').title='老人端 · 人脸健康自测'
  else frame(role).title=role==='elder'?'老人端':'子女端'
}
window.PA_FOCUS=focusRole
window.PA_CLOSE=mode=>{
  $('#controls').close()
  if(mode==='late'&&document.body.dataset.focus==='elder')focusRole('family')
  if(mode==='trial'&&document.body.dataset.focus==='family')focusRole('elder')
  if(mode==='reset'){
    focusRole(narrow.matches?'family':'both')
  }
}
function help(){
  modal('使用说明',`<div class="stack guide-content">${tips.map(([title,text],i)=>`<section><h3>${i+1}　${title}</h3><p>${text}</p></section>`).join('')}
    <section><h3>单独查看</h3><p>在同一个浏览器中打开 <a class="green strong" href="?role=elder" target="_blank" rel="noopener">老人端</a>、<a class="green strong" href="?role=family" target="_blank" rel="noopener">子女端</a> 或 <a class="green strong" href="?role=demo" target="_blank" rel="noopener">场景设置</a>。不同浏览器和不同设备不共享记录。</p></section>
    <p class="note">仅供课堂体验，不会发送短信、拨打电话或下单。照片和资料仅保存在当前浏览器，可在场景设置中清除。请不要填写真实个人信息。</p>
    <button class="btn primary" data-act="close">知道了</button></div>`)
}
export function start(){
  document.body.className='studio'
  $('#app').innerHTML=`<header class="stage-head">
    ${brand()}
    <div class="mode-switch" aria-label="切换视图">
      <button data-pick="both">双端同屏</button><button data-pick="elder">老人端</button><button data-pick="family">子女端</button>
    </div>
    <div class="stage-actions"><div id="stage-clock"></div>
      <button data-act="help" class="head-help" title="使用说明" aria-label="使用说明">${icon('help-circle',23)}</button>
      <button data-act="controls" class="control-link" title="场景设置" aria-label="场景设置">${icon('adjustments-horizontal',22)}<span>场景设置</span></button>
    </div>
    </header>
    <div class="stage-body">
      ${[['elder','老人端','王奶奶'],['family','子女端','女儿']].map(([id,label,name])=>`<section class="device ${id}-device">
        <div class="device-head"><div class="line">${icon(id==='elder'?'heart':'home-heart',19)}<b>${label}</b><span>${name}</span></div>
        <div class="line"><a href="?role=${id}" target="_blank" rel="noopener" title="单独打开${label}" aria-label="单独打开${label}">${icon('external-link',19)}</a><button data-expand="${id}" title="切换同屏或单独查看" aria-label="切换同屏或单独查看${label}">${icon('arrows-maximize',18)}</button></div></div>
        <iframe title="${label}" name="${id}" id="${id}-frame" src="?role=${id}"></iframe>
      </section>`).join('')}
    </div>
    <dialog id="controls" aria-label="场景设置"><iframe name="demo" title="场景设置" id="demo-frame" src="?role=demo"></iframe></dialog>`
  document.addEventListener('click',e=>{
    if(e.target===$('#controls')&&e.clientX<$('#controls').getBoundingClientRect().left)return window.PA_CLOSE()
    const b=e.target.closest('button')
    if(!b)return
    if(b.dataset.pick)return focusRole(b.dataset.pick)
    if(b.dataset.expand)return focusRole(document.body.dataset.focus==='both'?b.dataset.expand:'both')
    if(['controls','help'].includes(b.dataset.act))frame('elder').contentWindow.PA_HIDE?.('health')
    if(b.dataset.act==='help')return help()
    if(b.dataset.act==='close')return close()
    if(b.dataset.act==='controls'){
      frame('demo').contentWindow.PA_SYNC?.()
      frame('demo').contentWindow.scrollTo(0,0)
      $('#controls').showModal()
    }
  })
  narrow.addEventListener('change',()=>focusRole(narrow.matches?document.body.dataset.focus:'both'))
  focusRole(narrow.matches?'elder':'both')
  follow(update)
}
