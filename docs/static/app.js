import { $, btn, close, connect, esc, follow, go, icon, read, role, state, toast } from './ui.js'

const embedded=window!==parent
document.body.className=role
const mod=await ({studio:()=>import('./studio.js'),elder:()=>import('./elder.js'),family:()=>import('./family.js'),demo:()=>import('./demo.js')})[role]()
const app=$('#app'), sheet=$('#sheet'), nav=$('#nav'), clock=$('#clock')
const navs={
  elder:[['E02','home','首页'],['E06','gift','礼物'],['E08','user','我的']],
  family:[['F02','home','首页'],['F06','gift','礼物'],['F05','chart-bar','统计'],['F10','bell','提醒'],['F12','user','我的']]
}
const parentPage={E07:'E06',E05:'E02',F03:'F02',F04:'F02',F07:'F06',F08:'F06',F09:'F05',F11:'F10'}
let page='', cleanup, pending=false
const initial=()=> role==='elder'?'E01':'F01'
const home=()=> role==='elder'?'E02':'F02'
function permitted(dest) {
  const s=state()
  if(role==='demo')return 'demo'
  if(!s?.logged||!s.bound)return initial()
  return (role==='elder'?/^E0[2-9]$/:/^F(0[2-9]|1[0-2])$/).test(dest)?dest:home()
}
function navigate(dest,push=false){
  const target=permitted(dest)
  if(push && page===target)return
  const changed=target!==page
  if(changed || sheet.open)close()
  page=target
  drawPage()
  if(changed){app.scrollTop=0;$('#notice').hidden=true}
}
function drawPage() {
  cleanup?.()
  cleanup=null
  const s=state()
  if(!s)return
  document.body.dataset.page=page
  app.innerHTML=mod.render(page,s)
  if(role==='demo'){document.title='场景设置 · 平安有礼';return}
  if(!embedded)clock.innerHTML=`<span>${icon('clock',16)} ${s.scene==='main'?'演示时间':s.scene==='trial'?'里程碑体验':'超时场景'}　${esc(s.time)}</span><a href="./">双端同屏 ${icon('layout-columns',17)}</a>`

  nav.hidden=['E01','E03','E04','E09','F01'].includes(page)
  const showDot=s.alerts?.some(n=>!n.read&&!n.resolved)
  nav.innerHTML=nav.hidden?'':navs[role].map(([to,symbol,text])=>
    `<button data-act="go:${to}" ${(parentPage[page]||page)===to?'aria-current="page"':''}>${icon(symbol,role==='elder'?30:26)}${text}${showDot&&to==='F10'?'<i aria-label="未读"></i>':''}</button>`).join('')
  cleanup=mod.mount?.(page,s)
  if(typeof cleanup!=='function') cleanup=null
  if(embedded)parent.PA_PAGE?.(role,page)
  document.title=(role==='elder'?'老人端':'子女端')+' · 平安有礼'
}
connect((event,arg)=>{
  if(event==='go')return navigate(arg,true)
  if(event==='back')return navigate(parentPage[page]||home(),true)
  if(event==='draw')return drawPage()
  const s=state()
  const switched=arg && (s.sceneId!==arg.sceneId || s.scene!==arg.scene)
  const lost=arg && ((arg.settings?.share && !s.settings?.share)||arg.bound!==s.bound||arg.logged!==s.logged)
  // 普通更新等用户填完表单再显示。撤销分享、解绑或切换场景时立即收起旧内容。
  const forceNavigation=lost || switched || (page==='F07' && !s.gifts.some(g=>g.status==='waiting')) ||
    (['E03','E04'].includes(page) && s.today)
  if(forceNavigation){pending=false;close()}
  if(switched && role!=='demo'){
    return navigate(s.scene==='late'&&role==='family'?'F10':home())
  }
  if(forceNavigation && page==='F07'&&!switched)return navigate('F06')
  if(!forceNavigation && arg && (sheet.open || ['E03','E04','E09','F07'].includes(page) || document.activeElement?.matches('input,textarea,select'))){
    pending=true
    return
  }
  navigate(page||initial())
})
async function dispatch(e){
  const el=e.type==='click'?e.target.closest('[data-act]'):e.target.closest('[data-change]')
  if(!el||el.disabled)return
  const key=e.type==='click'?el.dataset.act:el.dataset.change
  if(e.type==='click')e.preventDefault()
  try{
    if(key==='close'||key==='confirm')return close(key==='confirm')
    if(key==='exit')return embedded?parent.PA_CLOSE():location.assign('./')
    if(key==='retry')return sync()
    if(key==='back')return navigate(parentPage[page]||home())
    if(key.startsWith('go:'))return go(key.slice(3))
    if(key.startsWith('open-')){
      const next=key.slice(5)
      if(embedded)parent.PA_FOCUS(next)
      else location.assign('?role='+next)
      return
    }
    await mod.action(key,el,state())
  }catch(err){
    toast(err.message)
    await sync().catch(networkError=>toast(networkError.message))
  }
}
async function sync(revision) {
  if(revision && revision===state()?.revision)return
  try {await read()}
  catch(err){
    if(!state())app.innerHTML=`<div class="stack loading"><p>${esc(err.message)}</p>${btn('重新连接','retry')}</div>`
    else throw err
  }
}
if(role==='studio'){
  mod.start()
}else{
  document.addEventListener('click',dispatch)
  document.addEventListener('change',dispatch)
  window.PA_SYNC=()=>sync().catch(err=>toast(err.message))
  window.PA_HIDE=scope=>{if(page==='E09'||(page==='E03'&&scope!=='health'))go('E02')}
  sheet.addEventListener('close',()=>{
    if(pending&&!sheet.open){
      pending=false
      if(!['E03','E04','E09','F07'].includes(page))drawPage()
    }
  })
  window.addEventListener('pagehide',()=>cleanup?.())
  window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()})
  await sync()
  follow(sync)
}
