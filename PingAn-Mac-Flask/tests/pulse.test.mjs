import { test } from 'node:test';
import assert from 'node:assert/strict';
import { estimate, cheeks } from '../static/health/pulse.mjs';

// Synthetic inputs only, never imported by the live application.
function video(rate,second=rate,fps=24) {
  let seed=1;
  const noise=()=>((seed=(seed*16807)%2147483647)/2147483647-.5)*.35;
  return Array.from({length:fps*21},(_,i)=>{
    const t=i/fps+Math.sin(i)*.003;
    function signal(freq) {
      const v=Math.sin(2*Math.PI*freq*t/60);
      const light=1+.012*Math.sin(t*1.3);
      return [170+.2*v,125+v,98+.3*v].map(x=>x*light+noise());
    }
    return {t,left:signal(rate),right:signal(second)};
  });
}
test('known synthetic pulse rates with jitter, light drift and noise',()=>{
  for(const rate of [48,60,73,94,123,158]) {
    const actual=estimate(video(rate));
    assert.ok(Math.abs(actual-rate)<=1, `${rate} -> ${actual}`);
  }
});
test('reject still images, inconsistent regions, noise and out of band signals',()=>{
  assert.equal(estimate(video(72).map(({t})=>({t,left:[130,80,70],right:[115,70,60]}))),null);
  for(const samples of [video(0),video(72,96),video(32),video(192)]) assert.equal(estimate(samples),null);
});
test('reject inconsistent time windows',()=>{
  const a=video(66), b=video(111);
  assert.equal(estimate(a.slice(0,240).concat(b.slice(240))),null);
});
test('reject gaps, bad time, insufficient frames or bad channels',()=>{
  const a=video(72);
  for(const frames of [[],a.slice(0,440),video(72,72,8),a.slice(0,90).concat(a.slice(105))])
    assert.equal(estimate(frames),null);
  a[10].left[1]=NaN;
  assert.equal(estimate(a),null);
  a[10].left[1]=120;
  a[10].t=a[9].t;
  assert.equal(estimate(a),null);
});
test('patch sampling rejects poor light and clipping',()=>{
  const pixels=new Uint8ClampedArray(224*224*4), face={x:112,y:112,w:100};
  assert.equal(cheeks(pixels,224,face),null);
  assert.equal(cheeks(pixels.fill(255),224,face),null);
  assert.deepEqual(cheeks(pixels.fill(100),224,face).left,[100,100,100]);
});
