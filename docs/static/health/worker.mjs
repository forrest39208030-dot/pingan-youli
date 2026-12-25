import { loadDetector } from './face.mjs';

loadDetector().then(detect=>{
  self.onmessage=({data})=>{
    const {pixels,size,t}=data;
    self.postMessage({faces:detect(pixels,size),t});
  };
  self.postMessage({ready:true});
}).catch(()=>self.postMessage({failed:true}));
