// Experimental, not clinically validated. Windowed POS projection followed by
// spectral agreement across time and the two cheeks. No fallback pulse value.
export const seconds = 20;
const hz=15;
const mean = a => a.reduce((s,v)=>s+v,0)/a.length;
const rms = a => Math.sqrt(mean(a.map(v=>v*v)));
const center = a => { const m=mean(a); return a.map(v=>v-m); };

// Frame times are seconds, from the video timeline, not the paint loop.
function resample(frames,side) {
  let i=1;
  return Array.from({length:seconds*hz},(_,j)=>{
    const t=frames[0].t+j/hz;
    while (frames[i].t<t) i++;
    const a=frames[i-1], b=frames[i], f=(t-a.t)/(b.t-a.t);
    return a[side].map((v,k)=>v+(b[side][k]-v)*f);
  });
}

function project(rgb) {
  const length=Math.round(1.6*hz), result=rgb.map(()=>0), weights=rgb.map(()=>0);
  // Overlap-add tapered windows of locally normalised RGB.
  for (let i=0; i<=rgb.length-length; i++) {
    const block=rgb.slice(i,i+length);
    const avg=[0,1,2].map(k=>mean(block.map(row=>row[k])));
    const x=[], y=[];
    for (const [r,g,b] of block) {
      x.push(g/avg[1]-b/avg[2]);
      y.push(g/avg[1]+b/avg[2]-2*r/avg[0]);
    }
    const alpha=rms(x)/Math.max(rms(y),1e-8);
    for (let k=0; k<length; k++) {
      const weight=Math.sin(Math.PI*(k+.5)/length)**2;
      result[i+k]+=weight*(x[k]+alpha*y[k]);
      weights[i+k]+=weight;
    }
  }
  return center(result.map((v,i)=>v/weights[i]));
}

function peak(samples) {
  const wave=center(samples).map((v,i)=>v*Math.sin(Math.PI*i/(samples.length-1))**2);
  const power=[];
  let bpm=0, best=0;
  for (let rate=36; rate<=186; rate++) {
    const step=2*Math.PI*rate/(hz*60);
    let real=0, imag=0;
    for (let j=0; j<wave.length; j++) {
      real+=wave[j]*Math.cos(j*step);
      imag+=wave[j]*Math.sin(j*step);
    }
    const p=real*real+imag*imag;
    power[rate]=p;
    if (p>best) { best=p; bpm=rate; }
  }
  const radius=Math.ceil(90*hz/samples.length);
  let total=0, near=0, rival=0;
  power.forEach((v,k)=>{
    total+=v;
    if (Math.abs(k-bpm)<=radius) near+=v;
    else rival=Math.max(rival,v);
  });
  if (!(near>total*.35 && best>rival*1.8) || bpm<42 || bpm>180) return null;
  return bpm;
}

// Rejection thresholds are engineering heuristics, never health classifications.
export function estimate(frames) {
  if (frames.length < seconds*10 || frames.at(-1).t-frames[0].t < seconds) return null;
  for (let i=0; i<frames.length; i++) {
    const f=frames[i];
    if (!Number.isFinite(f.t) || (i && (f.t<=frames[i-1].t || f.t-frames[i-1].t>.32))) return null;
    for (const side of ['left','right']) {
      if (f[side]?.length!==3 || !f[side].every(v=>v>5 && v<253)) return null;
    }
  }
  const signals=['left','right'].map(side=>project(resample(frames,side)));
  if (signals.some(a=>rms(a)<.00025 || rms(a)>.055)) return null;
  const combined=signals[0].map((v,i)=>(v+signals[1][i])/2);
  const bpm=peak(combined);
  if (!bpm) return null;
  const agrees=(a,tolerance)=>{
    const rate=peak(a);
    return rate!==null && Math.abs(rate-bpm)<=tolerance;
  };
  if (!signals.every(a=>agrees(a,4))) return null;
  const mid=combined.length/2;
  if (!agrees(combined.slice(0,mid),7) || !agrees(combined.slice(mid),7)) return null;
  return bpm;
}

// Two small, symmetric patches below the eyes and away from the mouth.
export function cheeks(pixels,size,face) {
  const {x,y,w}=face;
  function patch(offset) {
    const rgb=[0,0,0];
    let n=0, clipped=0;
    for (let j=Math.round(y+.02*w); j<y+.16*w; j++) {
      for (let i=Math.round(x+offset*w); i<x+(offset+.17)*w; i++) {
        if (i<0 || i>=size || j<0 || j>=size) return null;
        const p=(j*size+i)*4;
        for (let k=0; k<3; k++) rgb[k]+=pixels[p+k];
        if (pixels[p]>=253 || pixels[p+1]>=253 || pixels[p+2]>=253) clipped++;
        n++;
      }
    }
    const avg=rgb.map(v=>v/n);
    if (n<40 || clipped>n*.2 || avg[1]<35 || avg[1]>230 || Math.min(...avg)<8) return null;
    return avg;
  }
  const left=patch(-.31), right=patch(.14);
  if (!left || !right) return null;
  return {left,right};
}
