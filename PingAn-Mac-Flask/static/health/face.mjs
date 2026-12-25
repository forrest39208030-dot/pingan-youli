// Offline 24×24 Haar cascade. Only the model parameters come from OpenCV (see LICENSE.txt).
// Evaluate unscaled features over a pyramid of area-averaged grayscale images.
let model;
export async function loadDetector() {
  if (!model) {
    const response = await fetch(new URL('./frontal.json', import.meta.url));
    if (!response.ok) throw Error('model');
    model = detector(await response.json());
  }
  return model;
}

function sum(image, i, w, h) {
  return image[i] + image[i+w+h] - image[i+w] - image[i+h];
}

function scan(gray, size, width, stages, hits) {
  const scale = size / width, stride = width + 1;
  const integral = new Float64Array(stride * stride), squares = new Float64Array(stride * stride);
  // Each pixel in the pyramid corresponds to a rectangle on the source frame.
  for (let y=0; y<width; y++) {
    let row=0, rowSq=0;
    const y1=Math.round(y*scale), y2=Math.round((y+1)*scale);
    for (let x=0; x<width; x++) {
      const x1=Math.round(x*scale), x2=Math.round((x+1)*scale);
      let v=0;
      for (let j=y1; j<y2; j++) {
        for (let k=x1; k<x2; k++) v+=gray[j*size+k];
      }
      v/= (x2-x1)*(y2-y1);
      const i=(y+1)*stride+x+1;
      integral[i]=integral[i-stride]+(row+=v);
      squares[i]=squares[i-stride]+(rowSq+=v*v);
    }
  }
  for (let y=0; y<=width-24; y++) {
    windows: for (let x=0; x<=width-24; x++) {
      const base=y*stride+x, inner=base+stride+1;
      const s=sum(integral,inner,22,22*stride);
      const variance=484*sum(squares,inner,22,22*stride)-s*s;
      if (variance < (484*8)**2) continue;
      const norm=Math.sqrt(variance);
      for (let j=0; j<stages.length; j++) {
        const stage=stages[j], rules=stage[1];
        let score=0;
        for (let k=0; k<rules.length; k++) {
          const rule=rules[k], rects=rule[3];
          let value=0;
          for (let r=0; r<rects.length; r++) {
            const a=rects[r];
            value+=a[4]*sum(integral,base+a[1]*stride+a[0],a[2],a[3]*stride);
          }
          score+=value < rule[0]*norm ? rule[1] : rule[2];
        }
        if (score < stage[0]) continue windows;
      }
      hits.push({x:(x+12)*scale,y:(y+12)*scale,w:24*scale});
    }
  }
}

function group(hits) {
  const groups=[];
  for (const hit of hits) {
    const g=groups.find(f=>Math.hypot(hit.x-f.x,hit.y-f.y)<.32*Math.max(hit.w,f.w));
    if (!g) groups.push({...hit,n:1});
    else {
      g.n++;
      for (const key of ['x','y','w']) g[key]+=(hit[key]-g[key])/g.n;
    }
  }
  // Suppress smaller clusters on the same face (e.g. glasses or hair).
  const faces=[];
  for (const g of groups.filter(f=>f.n>=4).sort((a,b)=>b.n-a.n)) {
    if (!faces.some(f=>Math.hypot(g.x-f.x,g.y-f.y)<.48*Math.min(g.w,f.w))) faces.push(g);
  }
  return faces;
}

// Coordinates use the centre and side length of a square in input pixels.
export function detector(stages) {
  return (pixels,size) => {
    const gray=new Uint8Array(size*size);
    for (let i=0; i<gray.length; i++)
      gray[i]=(77*pixels[4*i]+150*pixels[4*i+1]+29*pixels[4*i+2])>>8;
    const hits=[];
    for (let w=128; w>=24; w=Math.floor(w/1.10)) scan(gray,size,w,stages,hits);
    return group(hits);
  };
}
