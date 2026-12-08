// Local, byte-mode QR (version 5-L, mask 0). No third-party requests.
export function roomQR(value) {
  const bytes=new TextEncoder().encode(value), size=37, dataLength=108, eccLength=26;
  if(bytes.length>106)return null;
  const bits=[],push=(v,n)=>{for(let i=n-1;i>=0;i--)bits.push((v>>>i)&1);};
  push(4,4);push(bytes.length,8);for(const b of bytes)push(b,8);
  push(0,Math.min(4,dataLength*8-bits.length));
  while(bits.length%8)bits.push(0);
  const data=[];for(let i=0;i<bits.length;i+=8)data.push(bits.slice(i,i+8).reduce((a,b)=>(a<<1)|b,0));
  for(let i=0;data.length<dataLength;i++)data.push(i%2?17:236);
  const mul=(a,b)=>{let x=0;while(b){if(b&1)x^=a;b>>>=1;a=(a<<1)^((a&128)?285:0);}return x;};
  let gen=[1],root=1;
  for(let i=0;i<eccLength;i++){const next=Array(gen.length+1).fill(0);gen.forEach((v,j)=>{next[j]^=v;next[j+1]^=mul(v,root);});gen=next;root=mul(root,2);}
  const rem=[...data,...Array(eccLength).fill(0)];
  for(let i=0;i<dataLength;i++){const f=rem[i];for(let j=0;j<gen.length;j++)rem[i+j]^=mul(gen[j],f);}
  const code=[...data,...rem.slice(dataLength)];
  const matrix=Array.from({length:size},()=>Array(size).fill(null));
  const set=(x,y,v)=>{if(x>=0&&x<size&&y>=0&&y<size)matrix[y][x]=Number(v);};
  for(let i=0;i<size;i++){set(6,i,i%2===0);set(i,6,i%2===0);}
  for(const [cx,cy] of [[3,3],[size-4,3],[3,size-4]])for(let y=-4;y<=4;y++)for(let x=-4;x<=4;x++){const d=Math.max(Math.abs(x),Math.abs(y));set(cx+x,cy+y,d!==2&&d!==4);}
  for(let y=-2;y<=2;y++)for(let x=-2;x<=2;x++)set(30+x,30+y,Math.max(Math.abs(x),Math.abs(y))!==1);
  const fmt=0x77c4,bit=i=>(fmt>>>i)&1;
  for(let i=0;i<=5;i++)set(8,i,bit(i));
  set(8,7,bit(6));set(8,8,bit(7));set(7,8,bit(8));
  for(let i=9;i<15;i++)set(14-i,8,bit(i));
  for(let i=0;i<8;i++)set(size-1-i,8,bit(i));
  for(let i=8;i<15;i++)set(8,size-15+i,bit(i));
  set(8,size-8,1);
  let index=0,up=true;
  for(let right=size-1;right>=1;right-=2){if(right===6)right=5;for(let row=0;row<size;row++){const y=up?size-1-row:row;for(let dx=0;dx<2;dx++){const x=right-dx;if(matrix[y][x]!==null)continue;const b=index<code.length*8?(code[index>>>3]>>>(7-(index&7)))&1:0;set(x,y,b^((x+y)%2===0));index++;}}up=!up;}
  return matrix;
}
export function roomQRSVG(value,document) {
  const matrix=roomQR(value);if(!matrix)return null;
  const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg'),bg=document.createElementNS(ns,'rect'),path=document.createElementNS(ns,'path');
  svg.setAttribute('viewBox','0 0 45 45');svg.setAttribute('role','img');svg.setAttribute('aria-label','Scan this QR code to open this sculpture on your phone');svg.setAttribute('shape-rendering','crispEdges');
  bg.setAttribute('width','45');bg.setAttribute('height','45');bg.setAttribute('fill','#fff');
  path.setAttribute('fill','#171915');path.setAttribute('d',matrix.flatMap((row,y)=>row.flatMap((v,x)=>v?['M'+(x+4)+' '+(y+4)+'h1v1h-1z']:[])).join(''));
  svg.append(bg,path);return svg;
}
