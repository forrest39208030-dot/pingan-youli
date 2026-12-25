export const $ = selector => document.querySelector(selector)
export const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({
  '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'
}[ch]))
export const icon = (name,size=24) => `<svg width="${size}" height="${size}" aria-hidden="true" class="icon"><use href="/static/icons.svg#${esc(name)}"></use></svg>`
const crops = {
  brand:['identity','120 60 121 119'], plant:['identity','514 0 136 157'],
  grandma:['portrait','186 149 254 254'], daughter:['relative','23 60 43 43',205,347],
  egg:['presents','46 273 170 164'], milk:['presents','47 502 169 165'],
  towel:['presents','47 735 169 142'], box:['eggs','36 128 579 322'],
  sample:['sample','50 166 548 485'], portrait:['portrait','32 151 586 377'],
}
function imagePart(name,url) {
  const [sheet,box,w=650,h=1155] = crops[name]
  const file = url || (name === 'sample' ? '/api/elder/sample' : '/static/images/'+sheet+'.jpg')
  return `<svg viewBox="${box}" width="100%" height="100%" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><image width="${w}" height="${h}" href="${esc(file)}"/></svg>`
}
export const art = (name,cls='') => `<span aria-hidden="true" class="art art-${name} ${esc(cls)}">${imagePart(name)}</span>`
export const giftArt = (day,cls='') => art(({7:'egg',14:'milk',30:'towel'})[day]||'box',cls)
export const brand = () => `<div class="brand">${art('brand')}平安有礼</div>`
export function photo(c,cls='') {
  const content = !c?.photo ? `<span class="empty-photo">${icon('photo-off',26)}未分享照片</span>` :
    c.source==='sample' ? imagePart('sample',c.photo)+'<span class="sample-tag">演示样例</span>' :
    `<img alt="本次自拍" src="${esc(c.photo)}">`
  return `<div class="photo ${esc(cls)}">${content}</div>`
}
export const bar = (title,prev='',right='') => `<header class="topbar ${prev?'subbar':''}">${prev?`<button class="circle-btn" data-act="go:${prev}" aria-label="返回">${icon('chevron-left',29)}</button>`:''}<h1>${esc(title)}</h1><div>${right}</div></header>`
export const row = (symbol,label,sub='',act='',right='',attrs='') => `<button class="row" data-act="${esc(act)}" ${attrs}>${symbol?icon(symbol,26):''}<span class="grow">${esc(label)}${sub?`<small>${esc(sub)}</small>`:''}</span>${right}${act?icon('chevron-right',21):''}</button>`
export const btn = (text,act,style='primary',attrs='') => `<button class="btn ${esc(style)}" data-act="${esc(act)}" ${attrs}>${esc(text)}</button>`
export const field = (label,name,value='',type='text',extra='') => `<label class="field">${esc(label)}<input type="${type}" value="${esc(value)}" id="${name}" name="${name}" ${extra}></label>`
export const statusText = status => ({locked:'未解锁',ready:'可领取',waiting:'待寄送',sent:'已寄出',transit:'运输中',delivery:'派送中',arrived:'送达待确认',done:'已收货'})[status] || '待确认'
const sheet = $('#sheet'), notice = $('#notice')
let resolveAsk, noticeTimer
export function close(result=false){
  if(sheet.open) sheet.close()
  if(sheet.contains(notice)){notice.hidden=true;document.body.append(notice)}
  sheet.replaceChildren()
  if(resolveAsk) { resolveAsk(result); resolveAsk=null }
}
sheet.addEventListener('cancel',e=>{e.preventDefault();close()})
sheet.addEventListener('click',e=>{
  if(e.target===sheet && e.clientY<sheet.getBoundingClientRect().top)close()
})
export function modal(title,body) {
  close()
  sheet.innerHTML=`<div class="between modal-head"><h2 id="dialogTitle">${esc(title)}</h2><button class="circle-btn" data-act="close" aria-label="关闭">${icon('x')}</button></div>${body}`
  sheet.showModal()
  sheet.scrollTop=0
}
export function ask(title,text,label='确认'){
  modal(title,`<div class="stack"><p>${esc(text)}</p>${btn(label,'confirm')}${btn('取消','close','outline')}</div>`)
  return new Promise(r=>{resolveAsk=r})
}
export function toast(text) {
  clearTimeout(noticeTimer)
  ;(sheet.open ? sheet : document.body).append(notice)
  notice.textContent=text
  notice.hidden=false
  noticeTimer=setTimeout(()=>{notice.hidden=true},3000)
}

export const role=location.pathname.split('/')[1] || 'studio'
let current,handler,serial=0,saving=false
export const state=()=>current
export function connect(callback){handler=callback}
export const go=page=>handler('go',page)
export const back=()=>handler('back')
export const draw=()=>handler('draw')
export const refresh=()=>read(true)

export async function request(path,options={}) {
  const controller = new AbortController()
  const timer = setTimeout(()=>controller.abort(),15000)
  try {
    const res=await fetch('/api/'+path,{cache:'no-store',credentials:'same-origin',signal:controller.signal,...options})
    const data=await res.json()
    if(!res.ok)throw new Error(data.error||'操作未成功，请刷新重试')
    return data
  }catch(error){
    if(error instanceof TypeError || error.name==='AbortError' || error instanceof SyntaxError)
      throw new Error('无法连接本机服务，请确认终端仍在运行，再刷新核对进度。')
    throw error
  }finally{clearTimeout(timer)}
}

// 写入时递增请求序号，防止较早发出的查询晚到后覆盖刚保存的结果。
export async function read(force=false){
  if(saving)return current
  const ticket=++serial
  const data=await request(role+'/state')
  if(ticket!==serial)return current
  const prev=current
  current=data
  if(force || !prev || JSON.stringify({...prev,revision:null})!==JSON.stringify({...data,revision:null}))handler('state',prev)
  return data
}

export async function api(action,payload={}){
  if(saving)throw new Error('正在保存，请稍候')
  const prev=current
  saving=true
  ++serial
  try {
    const data=await request(role+'/'+action,{
      method:'POST',
      headers:{'Content-Type':'application/json','X-Pingan-Scene':prev.scene,'X-Pingan-Scene-Id':prev.sceneId},
      body:JSON.stringify(payload)
    })
    current=data
    if(prev.bound!==data.bound || prev.logged!==data.logged || prev.sceneId!==data.sceneId)handler('state',prev)
    signalChange(data.revision)
    return data
  } finally { saving=false }
}

// 浏览器窗口只广播版本号。老人端和家属端分别向后端取回自己有权查看的数据。
const bus=typeof BroadcastChannel==='function'?new BroadcastChannel('pingan-flask-v31'):null
function signalChange(revision){
  bus?.postMessage(revision)
  if(!bus && window!==parent) parent.postMessage({type:'pingan-update',revision},location.origin)
}
export function follow(reload) {
  let last,checking=false,offline=false,ticks=0
  const trigger=async revision=>{
    try {
      if(revision&&revision===last&&!offline)return
      await reload(revision)
      last=revision
      if(offline)toast('已重新连接本机服务')
      offline=false
    }catch(err){
      if(!offline)toast(err.message)
      offline=true
    }
  }
  bus?.addEventListener('message',e=>trigger(e.data))
  window.addEventListener('message',e=>{
    if(e.origin===location.origin && e.data?.type==='pingan-update')trigger(e.data.revision)
  })
  if(window!==parent && bus)return
  async function poll(){
    if(checking||document.hidden)return
    checking=true
    try{
      const {revision}=await request('revision')
      await trigger(++ticks % 10 ? revision : undefined)
    }catch(err){
      if(!offline)toast(err.message)
      offline=true
    }finally{checking=false}
  }
  // 同屏时由外层页面统一轮询。独立窗口和无痕窗口也能通过版本号发现变化。
  setInterval(poll,1500)
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)trigger()})
  window.addEventListener('pageshow',e=>{if(e.persisted)trigger()})
  poll()
}
