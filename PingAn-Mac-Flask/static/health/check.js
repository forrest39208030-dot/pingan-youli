import { $, bar, btn, esc, icon } from '../ui.js';
import { seconds, cheeks, estimate } from './pulse.mjs';

const size=224;
const privacy=`<div class="line hc-private small">${icon('shield-lock',23)}<span>仅本次查看，不保存、不分享</span></div>`;
const caution='<p class="note small">仅供体验，不能判断身体是否健康。如有不适，请及时就医，不要等自测结果。</p>';
const action=(label,mode,style='primary')=>btn(label,'health-'+mode,style,`data-health="${mode}"`);
const choices=()=>`${action('同意并开启相机','start')}${action('用样例练习取景','example','outline')}`;
const introduction=()=>`<div class="card hc-intro center">
    <div class="hc-emblem">${icon('face-id',58)}</div>
    <h2>看看此刻的脉率</h2>
    <p class="small">看镜头约 ${seconds} 秒，相机会根据双颊颜色的细微变化，估算每分钟脉搏次数。</p>
  </div>
  <div class="hc-steps">
    <div class="line">${icon('sun',28)}正面有光，脸部无遮挡</div>
    <div class="line">${icon('user',28)}一人入镜，坐稳，先别说话</div>
  </div>
  ${privacy}${choices()}${caution}`;

export function healthPage() {
  return `${bar('人脸健康自测','E02')}<section id="hc" class="stack">${introduction()}</section>`;
}

function preview(example) {
  return `<div class="hc-view">
    ${example?'<canvas width="224" height="224" aria-label="静态演示样例"></canvas><span class="sample-tag">静态样例</span>':
      '<video muted autoplay playsinline aria-label="自拍预览"></video>'}
    <div class="hc-guide"></div><div class="hc-box" hidden></div>
  </div>
  <div class="center"><h3 role="status" id="hc-status">正在准备${example?'样例':'相机'}…</h3>
    <p class="small muted" id="hc-help">${example?'正在定位人脸':'请允许使用摄像头'}</p></div>
  ${example?'':`<div class="line"><progress max="${seconds}" value="0" aria-label="采集进度"></progress>
      <b id="hc-left">${seconds} 秒</b></div>`}
  ${example?action('同意并开启相机','start'):action('停止自测','cancel','outline')}
  ${privacy}`;
}

function verdict(bpm) {
  return `<div class="card hc-result center" role="status">
    <span class="tag">${icon('heart',22)} 本次脉率估算</span>
    <p><b id="hc-bpm">${bpm}</b> 次/分钟</p>
    <p class="small">已采集 ${seconds} 秒 · 相机已关闭</p></div>
    <p>光线、肤色和动作都可能影响估算结果。</p>
    <p class="small">若与平时差别较大，请用可靠的测量设备复核。</p>
    ${caution}${btn('完成并清除结果','go:E02')}${action('再测一次','start','outline')}${privacy}`;
}

function alignment(faces) {
  if (!faces.length) return '请正对镜头，露出全脸';
  if (faces.length>1) return '请只让一人入镜';
  const {x,y,w}=faces[0];
  if (w<size*.32) return '请靠近一点';
  if (w>size*.81) return '请稍微远一点';
  if (Math.max(Math.abs(x-size/2),Math.abs(y-size/2))>size*.16) return '请把脸移到中间';
  return '';
}

export function mountHealth() {
  const root=$('#hc');
  let current=null;
  function end() {
    const run=current;
    current=null;
    if (!run) return;
    clearTimeout(run.timer);
    clearTimeout(run.deadline);
    run.worker?.terminate();
    if (run.video) {
      if (run.id!==undefined) {
        if (run.video.cancelVideoFrameCallback) run.video.cancelVideoFrameCallback(run.id);
        else cancelAnimationFrame(run.id);
      }
      run.video.pause();
      run.video.srcObject=null;
    }
    run.stream?.getTracks().forEach(track=>track.stop());
    run.frames.length=0;
  }
  function display(html) {
    end();
    root.innerHTML=html;
    $('#app').scrollTop=0;
  }
  function fail(message) {
    display(`<div class="card stack center" role="alert">
      <div class="green">${icon('info-circle',46)}</div>
      <h2>未生成读数</h2><p>${esc(message)}</p></div>
      ${choices()}${btn('返回首页','go:E02','plain')}${caution}`);
  }
  const paused=()=>{
    if (current || root.querySelector('#hc-bpm')) display(`<p class="note" role="status">自测已停止，本次数据已清除。</p>${introduction()}`);
  };
  function visibility() { if (document.hidden) paused(); }

  async function start(example) {
    display(preview(example));
    const run=current={frames:[],video:root.querySelector('video')};
    const {video,frames}=run;
    const live=()=>current===run;
    const canvas=root.querySelector('canvas') || document.createElement('canvas');
    canvas.width=canvas.height=size;
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    const box=$('.hc-box'), guide=$('.hc-guide'), title=$('#hc-status'), help=$('#hc-help');
    const progress=root.querySelector('progress'), left=$('#hc-left');
    const message=(a,b)=>{
      if (title.textContent!==a) title.textContent=a;
      if (help.textContent!==b) help.textContent=b;
    };
    function outline(face) {
      box.hidden=!face;
      guide.hidden=!!face;
      if (!face) return;
      box.style.left=((example ? face.x : size-face.x)-face.w/2)*100/size+'%';
      box.style.top=(face.y-face.w/2)*100/size+'%';
      box.style.width=face.w*100/size+'%';
    }
    let anchor=null, misses=0, lastCheck=-1, lastTime=-1, busy=false, ready=false;
    let samplePixels;
    function sendSample() {
      if (ready && samplePixels) detect(samplePixels,0);
    }
    function reset(reason) {
      anchor=null;
      frames.length=0;
      progress.value=0;
      left.textContent=seconds+' 秒';
      outline(null);
      message(reason,'调整好后会自动重新计时');
    }
    function facesFound({faces,t}) {
      const issue=alignment(faces);
      if (example) {
        outline(issue?null:faces[0]);
        message(issue || '已找到人脸','静态样例只练习取景，不能估算脉率。');
        end();
        return;
      }
      busy=false;
      if (lastTime-t>.8) return reset('相机画面太慢');
      if (issue) {
        // Tolerate one missed detection, but never a second face.
        if (!faces.length && anchor && ++misses===1) return;
        return reset(issue);
      }
      misses=0;
      const f=faces[0];
      if (anchor && (Math.hypot(f.x-anchor.x,f.y-anchor.y)>.105*anchor.w ||
          Math.abs(f.w-anchor.w)>.17*anchor.w)) return reset('请坐稳，保持不动');
      // Fix both patches in image space so that detector jitter does not
      // introduce spurious periodic colour changes.
      if (!anchor) {
        anchor=f;
        outline(f);
        message('已找到人脸，请保持不动','自然呼吸，先不要说话');
      }
    }
    function detect(pixels,t) {
      busy=true;
      lastCheck=t;
      run.worker.postMessage({pixels,size,t},[pixels.buffer]);
    }
    function schedule() {
      run.id=video.requestVideoFrameCallback
        ? video.requestVideoFrameCallback((_,meta)=>frame(meta.mediaTime))
        : requestAnimationFrame(()=>frame(video.currentTime));
    }
    function frame(t) {
      if (!live()) return;
      schedule();
      if (!ready || video.readyState<2 || t-lastTime<.032) return;
      const edge=Math.min(video.videoWidth,video.videoHeight);
      if (!edge) return;
      try {
        if (lastTime>=0 && t-lastTime>.32) reset('画面中断，请保持页面打开');
        lastTime=t;
        ctx.drawImage(video,(video.videoWidth-edge)/2,(video.videoHeight-edge)/2,edge,edge,0,0,size,size);
        const pixels=ctx.getImageData(0,0,size,size).data;
        if (anchor && t-lastCheck>.9) reset('画面处理过慢');
        if (anchor) {
          const rgb=cheeks(pixels,size,anchor);
          if (!rgb) reset('请调整光线，避免过暗或过亮');
          else {
            const prev=frames.at(-1);
            if (prev && ['left','right'].some(k=>Math.abs(rgb[k][1]/prev[k][1]-1)>.12)) {
              reset('请保持光线和姿势稳定');
            } else {
              frames.push({t,...rgb});
              const elapsed=t-frames[0].t;
              progress.value=elapsed;
              left.textContent=Math.max(0,Math.ceil(seconds-elapsed))+' 秒';
              if (elapsed>=seconds) {
                const bpm=estimate(frames);
                if (bpm) display(verdict(bpm));
                else fail('未能提取稳定的脉搏信号。请保持正面光线均匀，坐稳后再试。');
                return;
              }
            }
          }
        }
        if (!busy && t-lastCheck>=.36) detect(pixels,t);
      } catch { fail('无法处理画面，请重新打开页面再试。'); }
    }
    const modelError=()=>{ if (live()) fail('人脸检测加载失败，请确认已完整解压应用并刷新页面。'); };
    run.timer=setTimeout(()=>{ if (live()) fail('准备超时，请检查相机权限和应用文件后重试。'); },18000);
    try {
      run.worker=new Worker(new URL('./worker.mjs',import.meta.url),{type:'module'});
      run.worker.onerror=modelError;
      run.worker.onmessage=({data})=>{
        if (!live()) return;
        if (data.failed) return modelError();
        if (data.ready) { ready=true; sendSample(); return; }
        facesFound(data);
      };
    } catch { return modelError(); }
    try {
      if (example) {
        const image=new Image();
        image.src='/api/elder/sample';
        await image.decode();
        if (!live()) return;
        ctx.drawImage(image,85,170,480,480,0,0,size,size);
        samplePixels=ctx.getImageData(0,0,size,size).data;
        sendSample();
        return;
      }
      if (!navigator.mediaDevices?.getUserMedia) return fail('此浏览器无法打开相机。请从本机 localhost 地址访问。');
      const stream=await navigator.mediaDevices.getUserMedia({
        video:{facingMode:{ideal:'user'},width:{ideal:720},frameRate:{ideal:30}},audio:false
      });
      if (!live()) return stream.getTracks().forEach(track=>track.stop());
      run.stream=stream;
      stream.getVideoTracks()[0].onended=()=>{ if (live()) fail('相机已断开，请检查设备后再试。'); };
      video.srcObject=stream;
      await video.play();
      if (!live()) return;
      clearTimeout(run.timer);
      run.deadline=setTimeout(()=>{ if (live()) fail('没能连续采集到稳定画面。请检查镜头、光线和坐姿后再试。'); },65000);
      message('请将脸放在框内','找到人脸后自动开始计时');
      schedule();
    } catch (e) {
      if (live()) fail(example?'样例加载失败，请返回首页后重试。':e.name==='NotAllowedError'
        ?'相机权限未开启。请在浏览器和系统隐私设置中允许使用相机。'
        :'相机不可用。请检查设备，或关闭其他占用相机的应用。');
    }
  }
  function click(event) {
    const mode=event.target.closest('[data-health]')?.dataset.health;
    if (!mode) return;
    event.stopPropagation();
    if (mode==='cancel') display(introduction());
    else start(mode==='example');
  }
  root.addEventListener('click',click);
  document.addEventListener('visibilitychange',visibility);
  return ()=>{
    end();
    root.replaceChildren();
    root.removeEventListener('click',click);
    document.removeEventListener('visibilitychange',visibility);
  };
}
