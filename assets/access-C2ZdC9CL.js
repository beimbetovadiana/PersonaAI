const __vite__mapDeps=(i,m=__vite__mapDeps,d=(m.f||(m.f=["assets/unavailable-CmVyxHD7.js","assets/unavailable-Du5uYXIv.js","assets/pglite-CBukbzH7.js","assets/pglite-BWZbNz3k.js","assets/rolldown-runtime-CRPlNszT.js","assets/chunk-TJQEADO5-CNQeA_-z.js","assets/preload-helper-CujJvnxh.js"])))=>i.map(i=>d[i]);
import{t as e}from"./preload-helper-CujJvnxh.js";function t(e){return e instanceof Uint8Array||ArrayBuffer.isView(e)&&e.constructor.name===`Uint8Array`&&`BYTES_PER_ELEMENT`in e&&e.BYTES_PER_ELEMENT===1}var n=e=>e?`"${e}" `:``,r=(e,t)=>Object.prototype.hasOwnProperty.call(e,t);function i(e,t=``){if(typeof e!=`number`)throw TypeError(n(t)+`expected number, got `+typeof e);if(!Number.isSafeInteger(e)||e<0)throw RangeError(n(t)+`expected integer >= 0, got `+e);return e}function a(e,t=`outputLen`){if(i(e,t),e>=2**29)throw RangeError(n(t)+`expected fewer than 2^29 bytes`);return e}function o(e,t=``){if(typeof e!=`boolean`)throw TypeError(n(t)+`expected boolean, got type=`+typeof e);return e}function s(e,r,a=``){if(t(e)&&(r===void 0||e.length===r))return e;r!==void 0&&i(r,`length`);let o=t(e),s=r===void 0?``:` of length ${r}`,c=o?`length=${e.length}`:`type=${typeof e}`,l=n(a)+`expected Uint8Array`+s+`, got `+c;throw o?RangeError(l):TypeError(l)}function c(e){if(typeof e!=`function`||typeof e.create!=`function`)throw TypeError(`expected hash wrapped by utils.createHasher`);if(Object.prototype.hasOwnProperty.call(e,`tupleMode`)&&e.tupleMode)throw TypeError(`expected a byte-stream hash`);if(i(e.outputLen),i(e.blockLen),e.outputLen<1||e.blockLen<1)throw Error(`hash blockLen / outputLen must be >= 1`)}var l=(e,t)=>{if(typeof e!=`object`||!e||Array.isArray(e)||Object.prototype.toString.call(e)!==`[object Object]`)throw TypeError(n(t===`object`?``:t)+`expected object, got type=`+typeof e)},u=(e,t)=>{if(l(e,t),ArrayBuffer.isView(e))throw TypeError(`"${t}" expected object, got ArrayBuffer view`);if(r(e,`__proto__`))throw TypeError(`"${t}.__proto__" is not allowed`)};function d(e,t=!0){if(t!==!0&&t!==!1)throw TypeError(`"checkFinished" expected boolean, got type=`+typeof t);if(e.destroyed)throw Error(`hash was destroyed`);if(t&&e.finished)throw Error(`digest() was already called`)}function f(e,t){s(e,void 0,`output`);let n=t.outputLen;if(!(e.length>=n))throw RangeError(`"output" expected length >= `+n)}function p(...e){for(let t=0;t<e.length;t++)e[t].fill(0)}function m(e){return new DataView(e.buffer,e.byteOffset,e.byteLength)}function h(e){return e<<24&0xff000000|e<<8&0xff0000|e>>>8&65280|e>>>24&255}var g=new Uint8Array(new Uint32Array([287454020]).buffer)[0]===68?e=>e:function(e){for(let t=0;t<e.length;t++)e[t]=h(e[t]);return e};function _(e){if(typeof e!=`string`)throw TypeError(`string expected`);let t=new TextEncoder().encode(e);try{return new Uint8Array(t)}finally{p(t)}}function v(e,t=``){return typeof e==`string`?_(e):s(e,void 0,t)}function y(e,t,n=`opts`,i=[]){u(e,`defaults`),t!==void 0&&u(t,n);let a=Object.assign(Object.create(null),e,t);if(t===void 0)return a;let o=Object.getPrototypeOf(t);if((o===Object.prototype||o===null)&&Object.getOwnPropertyNames(t).length===Object.keys(t).length)return a;for(let n of i.concat(Object.keys(e)))if(r(t,n))Object.prototype.propertyIsEnumerable.call(t,n)||(a[n]=t[n]);else if(n in t){for(let e=o;e!==null;e=Object.getPrototypeOf(e))if(r(e,n)){if(e===Object.prototype)break;throw TypeError(`"${n}" option must be an own property`)}}return a}function b(e){let t;try{return t=new Uint8Array(a(e.outputLen)),e.digestInto(t),t}catch(n){throw t&&p(t),e.destroy(),n}}function x(e,t,n,r=!1){let i=Uint8Array.prototype,a=Object.getPrototypeOf,o=ArrayBuffer.isView,s=Object.prototype.hasOwnProperty,c=Object.getOwnPropertyDescriptor(a(i),Symbol.toStringTag).get;return Object.freeze(Object.assign((l,u)=>r&&u!==void 0||!o(l)||a(l)!==i||c.call(l)!==`Uint8Array`||s.call(l,`length`)||s.call(l,`buffer`)||s.call(l,`byteOffset`)||s.call(l,`byteLength`)||l.length>t?e(l,u):n(l,l.length),e))}function S(e,t){return function(e,t,n){let r=t(void 0);return e.outputLen=r.outputLen,e.blockLen=r.blockLen,e.canXOF=r.canXOF,e.create=e=>t(e),n&&Object.assign(e,n),Object.freeze(e)}((t,n)=>{let r=e(n);try{return r.update(t).digest()}catch(e){throw r.destroy(),e}},e,t)}var C=e=>({oid:Uint8Array.from([6,9,96,134,72,1,101,3,4,2,e])}),w=class{oHash;iHash;blockLen;outputLen;canXOF=!1;finished=!1;destroyed=!1;constructor(e,t){if(c(e),s(t,void 0,`key`),this.iHash=e.create(),typeof this.iHash.update!=`function`)throw Error(`expected Hash instance`);this.blockLen=this.iHash.blockLen,this.outputLen=this.iHash.outputLen;let n=this.blockLen,r=new Uint8Array(n),i,o;try{if(t.length>n){let n=e.create();try{i=new Uint8Array(a(n.outputLen)),n.update(t).digestInto(i)}finally{n.destroy()}}r.set(i??t);for(let e=0;e<r.length;e++)r[e]^=54;this.iHash.update(r),this.oHash=o=e.create();for(let e=0;e<r.length;e++)r[e]^=106;o.update(r)}catch(e){throw this.iHash.destroy(),o?.destroy(),e}finally{p(r),i&&p(i)}}update(e){return d(this),this.iHash.update(e),this}digestInto(e){d(this),f(e,this),this.finished=!0;let t=e.subarray(0,this.outputLen);this.iHash.digestInto(t),this.oHash.update(t),this.oHash.digestInto(t),this.destroy()}digest(){return d(this),b(this)}_cloneInto(e){let t=e;e||=Object.create(Object.getPrototypeOf(this),{});let{oHash:n,iHash:r,finished:i,destroyed:a,blockLen:o,outputLen:s,canXOF:c}=this;return e=e,e.finished=i,e.destroyed=a,e.blockLen=o,e.outputLen=s,e.canXOF=c,e.oHash=n._cloneInto(t?.oHash),e.iHash=r._cloneInto(t?.iHash),e}clone(){return this._cloneInto()}destroy(){this.destroyed=!0,this.oHash.destroy(),this.iHash.destroy()}},T=(()=>{let e=((e,t,n)=>function(e,t){try{return a(e.outputLen),e.update(t).digest()}catch(t){throw e.destroy(),t}}(new w(e,t),n));return e.create=(e,t)=>new w(e,t),e})(),E=e=>e/2**32|0,D=e=>e>>>0;function O(e,t,n,r){let i=E(n),a=D(n);e.setUint32(t,r?a:i,r),e.setUint32(t+4,r?i:a,r)}var k=class{blockLen;outputLen;canXOF=!1;padOffset;isLE;buffer;view;finished=!1;length=0;pos=0;destroyed=!1;constructor(e,t,n,r){i(e,`blockLen`),i(t,`outputLen`),i(n,`padOffset`),o(r,`isLE`),this.blockLen=e,this.outputLen=t,this.padOffset=n,this.isLE=r,this.buffer=new Uint8Array(e),this.view=m(this.buffer)}update(e){d(this),s(e);let{view:t,buffer:n,blockLen:r}=this,i=e.length,a=!1;for(let o=0;o<i;){let s=Math.min(r-this.pos,i-o);if(s===r){if(i-o<2*r&&e.byteLength-o>=r){n.set(i===r?e:e.subarray(o,o+r)),this.process(t,0),n.fill(0),o+=r,a=!0;continue}let s=m(e);for(;r<=i-o;o+=r)this.process(s,o);a=!0}else n.set(o===0&&s===i?e:e.subarray(o,o+s),this.pos),this.pos+=s,o+=s,this.pos===r&&(this.process(t,0),this.pos=0,a=!0)}return this.length+=e.length,a&&this.roundClean(),this}digestInto(e){d(this),f(e,this),this.finished=!0;let{buffer:t,view:n,blockLen:r,isLE:i}=this,{pos:a}=this;t[a++]=128,t.fill(0,a),this.padOffset>r-a&&(this.process(n,0),t.fill(0)),O(n,r-8,this.length*8,i),this.process(n,0),this.roundClean();let o=this.outputLen,s=o/4,c=this.get();if(o%4||s>c.length)throw Error(`invalid outputLen`);for(let t=0,n=0;t<s;t++,n+=4){let r=c[t];i?(e[n]=r,e[n+1]=r>>>8,e[n+2]=r>>>16,e[n+3]=r>>>24):(e[n]=r>>>24,e[n+1]=r>>>16,e[n+2]=r>>>8,e[n+3]=r)}}digest(){let{buffer:e,outputLen:t}=this;this.digestInto(e);let n=e.slice(0,t);return this.destroy(),n}_cloneIntoMeta(e){let{buffer:t,length:n,finished:r,destroyed:i,pos:a}=this;return e.destroyed=i,e.finished=r,e.length=n,e.pos=a,a&&e.buffer.set(t),e}clone(){return this._cloneInto()}};function A(e,t,n){let r=0;for(let n=2,i=0;i<e.length;n++){let a=2;for(;n%a;)a++;if(a===n){let a=t(n)%1*2**32|0;e[i++]=a,r=(r<<5)-r+a|0}}if(r!==n)throw Error(`invalid SHA2 constants`);return e}var j=A(new Uint32Array(8),Math.sqrt,-0x5a65adff),M=A(new Int32Array(64),Math.cbrt,-366505483),N=new Int32Array(new ArrayBuffer(64)),P=!1;function F(e,t,n){e[t]=n>>>24,e[t+1]=n>>>16,e[t+2]=n>>>8,e[t+3]=n}var I=new Int32Array(8);function L(e,t){let n=e[0],r=e[1],i=e[2],a=e[3],o=e[4],s=e[5],c=e[6],l=e[7],u=0,d=0;for(let e=0;e<64;e+=2){let f=e&15,p=t[f];if(e>=16){let e=t[f+1&15],n=t[f+14&15];p=(p+((e>>>7|e<<25)^(e>>>18|e<<14)^e>>>3)|0)+(t[f+9&15]+((n>>>17|n<<15)^(n>>>19|n<<13)^n>>>10)|0)|0,t[f]=p}u=((l+M[e]|0)+p|0)+(c^o&(s^c))|0,u=u+((o>>>6|o<<26)^(o>>>11|o<<21)^(o>>>25|o<<7))|0,d=((n>>>2|n<<30)^(n>>>13|n<<19)^(n>>>22|n<<10))+(n&r^i&(n^r))|0,l=c,c=s,s=o,o=a+u|0,a=i,i=r,r=n,n=u+d|0;let m=e+1&15,h=t[m];if(e>=16){let e=t[m+1&15],n=t[m+14&15];h=(h+((e>>>7|e<<25)^(e>>>18|e<<14)^e>>>3)|0)+(t[m+9&15]+((n>>>17|n<<15)^(n>>>19|n<<13)^n>>>10)|0)|0,t[m]=h}u=((l+M[e+1]|0)+h|0)+(c^o&(s^c))|0,u=u+((o>>>6|o<<26)^(o>>>11|o<<21)^(o>>>25|o<<7))|0,d=((n>>>2|n<<30)^(n>>>13|n<<19)^(n>>>22|n<<10))+(n&r^i&(n^r))|0,l=c,c=s,s=o,o=a+u|0,a=i,i=r,r=n,n=u+d|0}e[0]=n+e[0]|0,e[1]=r+e[1]|0,e[2]=i+e[2]|0,e[3]=a+e[3]|0,e[4]=o+e[4]|0,e[5]=s+e[5]|0,e[6]=c+e[6]|0,e[7]=l+e[7]|0}function R(e,t,n,r,i,a){a.set(n);for(let n=0;;n+=64){let r=Math.min(64,Math.max(0,t-n)),o=0;for(;o+4<=r;o+=4){let t=n+o;i[o>>>2]=e[t]<<24|e[t+1]<<16|e[t+2]<<8|e[t+3]}for(let e=o>>>2;e<16;e++)i[e]=0;let s=0,c=24;for(;o<r;o++,c-=8)s|=e[n+o]<<c;t>=n&&r<64&&(i[o>>>2]=s|128<<c);let l=t-n<56;if(l&&(i[15]=t*8),L(a,i),l)break}let o=new Uint8Array(r);for(let e=0;e<r;e+=4)F(o,e,a[e>>>2]);return o}function ee(e,t,n,r){let i=!P,a=i?N:new Int32Array(16),o=i?I:new Int32Array(8);i&&(P=!0);try{return R(e,t,n,r,a,o)}finally{for(let e=0;e<16;e++)a[e]=0;for(let e=0;e<8;e++)o[e]=0;i&&(P=!1)}}var te=class extends k{S;constructor(e,t){super(64,e,8,!1);let n=new Int32Array(8);n.set(t),this.S=n}get(){return this.S}_cloneInto(e){return(e||=new this.constructor).S.set(this.S),this._cloneIntoMeta(e)}process(e,t){for(let n=0;n<16;n++,t+=4)N[n]=e.getInt32(t,!1);L(this.S,N)}roundClean(){for(let e=0;e<16;e++)N[e]=0}destroy(){this.destroyed=!0,this.buffer.fill(0);for(let e=0;e<8;e++)this.S[e]=0}},ne=class extends te{constructor(){super(32,j)}},re=function(e,t){let n=e.outputLen;return x(e,119,(e,r)=>ee(e,r,t,n))}(S(()=>new ne,C(1)),j),ie=g,ae=S(()=>new ne);function oe(e,t,n,r){let i=v(e,`password`);try{let e=v(t,`salt`);try{let t=r??new Uint8Array(n),{iHash:a,oHash:o,outputLen:s}=T.create(ae,i),c=new Uint8Array(s),l=new Uint8Array(4),u=m(l),d=a._cloneInto().update(e),f=o._cloneInto();a._cloneInto,o._cloneInto;for(let e=1,r=0;r<n;e++,r+=s){let n=t.subarray(r,r+s);u.setInt32(0,e,!1),d._cloneInto(f).update(l).digestInto(c),o._cloneInto(f).update(c).digestInto(c),n.set(c.subarray(0,n.length))}return a.destroy(),o.destroy(),d.destroy(),f.destroy(),p(c),t}finally{typeof t==`string`&&p(e)}}finally{typeof e==`string`&&p(i)}}var se=0x40000800;function ce(e,t,n,r,i){let a=r,o=r+16*i,s=t+(2*i-1)*16,c=e[s],l=e[s+1],u=e[s+2],d=e[s+3],f=e[s+4],p=e[s+5],m=e[s+6],h=e[s+7],g=e[s+8],_=e[s+9],v=e[s+10],y=e[s+11],b=e[s+12],x=e[s+13],S=e[s+14],C=e[s+15];for(let r=0;r<2*i;r++){c^=e[t],l^=e[t+1],u^=e[t+2],d^=e[t+3],f^=e[t+4],p^=e[t+5],m^=e[t+6],h^=e[t+7],g^=e[t+8],_^=e[t+9],v^=e[t+10],y^=e[t+11],b^=e[t+12],x^=e[t+13],S^=e[t+14],C^=e[t+15],t+=16;let i=c,s=l,w=u,T=d,E=f,D=p,O=m,k=h,A=g,j=_,M=v,N=y,P=b,F=x,I=S,L=C;for(let e=0;e<4;e++){{let e=i+P|0;E^=e<<7|e>>>25}{let e=E+i|0;A^=e<<9|e>>>23}{let e=A+E|0;P^=e<<13|e>>>19}{let e=P+A|0;i^=e<<18|e>>>14}{let e=D+s|0;j^=e<<7|e>>>25}{let e=j+D|0;F^=e<<9|e>>>23}{let e=F+j|0;s^=e<<13|e>>>19}{let e=s+F|0;D^=e<<18|e>>>14}{let e=M+O|0;I^=e<<7|e>>>25}{let e=I+M|0;w^=e<<9|e>>>23}{let e=w+I|0;O^=e<<13|e>>>19}{let e=O+w|0;M^=e<<18|e>>>14}{let e=L+N|0;T^=e<<7|e>>>25}{let e=T+L|0;k^=e<<9|e>>>23}{let e=k+T|0;N^=e<<13|e>>>19}{let e=N+k|0;L^=e<<18|e>>>14}{let e=i+T|0;s^=e<<7|e>>>25}{let e=s+i|0;w^=e<<9|e>>>23}{let e=w+s|0;T^=e<<13|e>>>19}{let e=T+w|0;i^=e<<18|e>>>14}{let e=D+E|0;O^=e<<7|e>>>25}{let e=O+D|0;k^=e<<9|e>>>23}{let e=k+O|0;E^=e<<13|e>>>19}{let e=E+k|0;D^=e<<18|e>>>14}{let e=M+j|0;N^=e<<7|e>>>25}{let e=N+M|0;A^=e<<9|e>>>23}{let e=A+N|0;j^=e<<13|e>>>19}{let e=j+A|0;M^=e<<18|e>>>14}{let e=L+I|0;P^=e<<7|e>>>25}{let e=P+L|0;F^=e<<9|e>>>23}{let e=F+P|0;I^=e<<13|e>>>19}{let e=I+F|0;L^=e<<18|e>>>14}}let R=r&1?o:a;c=c+i|0,n[R]=c,l=l+s|0,n[R+1]=l,u=u+w|0,n[R+2]=u,d=d+T|0,n[R+3]=d,f=f+E|0,n[R+4]=f,p=p+D|0,n[R+5]=p,m=m+O|0,n[R+6]=m,h=h+k|0,n[R+7]=h,g=g+A|0,n[R+8]=g,_=_+j|0,n[R+9]=_,v=v+M|0,n[R+10]=v,y=y+N|0,n[R+11]=y,b=b+P|0,n[R+12]=b,x=x+F|0,n[R+13]=x,S=S+I|0,n[R+14]=S,C=C+L|0,n[R+15]=C,r&1?o+=16:a+=16}}function le(e,t,n){var r;let{N:o,r:c,p:l,dkLen:u,asyncTick:d,maxmem:f,onProgress:m}=y({dkLen:32,asyncTick:10,maxmem:se},n,`opts`,[`N`,`r`,`p`,`onProgress`]);if(i(o,`N`),i(c,`r`),i(l,`p`),i(u,`dkLen`),i(d,`asyncTick`),i(f,`maxmem`),m!==void 0&&typeof m!=`function`)throw TypeError(`"onProgress" must be a function`);if(c<1)throw Error(`"r" expected integer >= 1`);let h=128*c,g=h/4,_=2**32;if(o<=1||o&o-1||o>_)throw Error(`"N" expected a power of 2, and 2^1 <= N <= 2^32`);if(l<1||l>(_-1)*32/h)throw Error(`"p" expected integer 1..((2^32 - 1) * 32) / (128 * r)`);if(u<1||u>(_-1)*32)throw RangeError(`"dkLen" expected integer 1..(2^32 - 1) * 32`);a(u,`dkLen`);let b=h*(o+l+1);if(b>f)throw RangeError(`"maxmem" limit was hit: memUsed(128*r*(N+p+1))=`+b+`, maxmem=`+f);if(u>f)throw RangeError(`"maxmem" limit was hit: dkLen=`+u+`, maxmem=`+f);let x=v(e,`password`);typeof t!=`string`&&s(t,void 0,`salt`);let S=typeof e==`string`?x:function(e){return Uint8Array.from(s(e))}(x),C,w,T;try{let e=new Uint8Array(h*l);C=e,oe(S,t,e.length,e),w=new Int32Array(g*o),T=new Int32Array(g)}catch(e){throw p(S),C&&p(C),e}let E=(r=C,new Int32Array(r.buffer,r.byteOffset,Math.floor(r.byteLength/4))),D;if(m){let e=2*o*l,t=Math.max(Math.floor(e/1e4),1),n=0;D=()=>{if(n++,m&&(!(n%t)||n===e))try{m(n/e)}catch(e){throw p(C,w,T,S),e}}}return{N:o,r:c,p:l,dkLen:u,blockSize32:g,V:w,B32:E,B:C,tmp:T,pwd:S,blockMixCb:D,asyncTick:d}}function ue(e,t,n){let{N:r,r:i,p:a,dkLen:o,blockSize32:s,V:c,B32:l,B:u,tmp:d,pwd:f,blockMixCb:m}=le(e,t,n);ie(l);let h=r-1;for(let e=0;e<a;e++){let t=s*e;for(let e=0;e<s;e++)c[e]=l[t+e];for(let e=0,t=0;e<r-1;e++)ce(c,t,c,t+=s,i),m&&m();ce(c,(r-1)*s,l,t,i),m&&m();let n=l,a=t,o=d,u=0;for(let e=0;e<r;e++){let e=((n[a+s-16]&h)>>>0)*s;for(let t=0;t<s;t+=8){let r=a+t,i=e+t;n[r]^=c[i],n[r+1]^=c[i+1],n[r+2]^=c[i+2],n[r+3]^=c[i+3],n[r+4]^=c[i+4],n[r+5]^=c[i+5],n[r+6]^=c[i+6],n[r+7]^=c[i+7]}ce(n,a,o,u,i);let t=n;n=o,o=t;let r=a;a=u,u=r,m&&m()}}return ie(l),function(e,t,n,r,i){try{return oe(e,n,t)}finally{p(n,r,i,e)}}(f,o,u,c,d)}var z=e=>new TextEncoder().encode(e),de=e=>({update:e=>({digest:t=>Buffer.from(re(z(e))).toString(t)})}),B=e=>Buffer.from(crypto.getRandomValues(new Uint8Array(e))),et=(e,t,n)=>Buffer.from(ue(z(e),z(t),{N:16384,r:8,p:1,dkLen:n})),tt=(e,t)=>e.length===t.length&&e.every((e,n)=>e===t[n]),nt=(...e)=>({update:e=>Buffer.from(e),final:()=>Buffer.alloc(0),getAuthTag:()=>Buffer.alloc(16),setAuthTag(){}}),rt=nt,it=nt,at=`persona-demo-files`,V=new Map([[`/server/schema.sql`,new TextEncoder().encode(`CREATE EXTENSION IF NOT EXISTS vector;

-- Модуль 1. Оргструктура и доступ
CREATE TABLE IF NOT EXISTS org_units (
  id serial PRIMARY KEY,
  parent_id int REFERENCES org_units(id),
  name text NOT NULL,
  type text NOT NULL CHECK (type IN ('hq','branch','region','department')),
  external_id text UNIQUE
);
CREATE TABLE IF NOT EXISTS users (
  id serial PRIMARY KEY,
  email text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  full_name text NOT NULL,
  role text NOT NULL CHECK (role IN ('hr_director','recruiter','manager','senior_manager','mentor','admin')),
  org_unit_id int NOT NULL REFERENCES org_units(id),
  active boolean NOT NULL DEFAULT true
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash text PRIMARY KEY,
  user_id int NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS settings (key text PRIMARY KEY, value jsonb NOT NULL);

CREATE TABLE IF NOT EXISTS files (
  id serial PRIMARY KEY, name text NOT NULL, mime text NOT NULL, size int NOT NULL,
  storage_key text NOT NULL, created_by int REFERENCES users(id), created_at timestamptz NOT NULL DEFAULT now()
);

-- Модуль 4. Компетенции
CREATE TABLE IF NOT EXISTS competencies (
  id serial PRIMARY KEY, name text NOT NULL UNIQUE, description text NOT NULL DEFAULT '',
  indicators jsonb NOT NULL DEFAULT '[]', scale jsonb NOT NULL DEFAULT '[]',
  version int NOT NULL DEFAULT 1, active boolean NOT NULL DEFAULT true
);
CREATE TABLE IF NOT EXISTS competency_versions (
  competency_id int NOT NULL REFERENCES competencies(id), version int NOT NULL, data jsonb NOT NULL,
  changed_by int REFERENCES users(id), changed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (competency_id, version)
);
-- profile: [{competency_id, weight}]
CREATE TABLE IF NOT EXISTS positions (
  id serial PRIMARY KEY, title text NOT NULL, org_unit_id int REFERENCES org_units(id),
  profile jsonb NOT NULL DEFAULT '[]'
);

-- Модули 5, 6. Должностные инструкции
CREATE TABLE IF NOT EXISTS job_descriptions (
  id serial PRIMARY KEY, position_id int NOT NULL REFERENCES positions(id), title text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('uploaded','generated')), content text NOT NULL,
  analysis jsonb, status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','approved')),
  file_id int REFERENCES files(id), created_by int REFERENCES users(id), approved_by int REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Модуль 2. Заявки и вакансии
CREATE TABLE IF NOT EXISTS requisitions (
  id serial PRIMARY KEY, org_unit_id int NOT NULL REFERENCES org_units(id), position_id int NOT NULL REFERENCES positions(id),
  headcount int NOT NULL DEFAULT 1 CHECK (headcount > 0), justification text NOT NULL, requirements text NOT NULL DEFAULT '', desired_date date,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','pending','approved','rejected')),
  created_by int NOT NULL REFERENCES users(id), created_at timestamptz NOT NULL DEFAULT now(), approved_at timestamptz
);
CREATE TABLE IF NOT EXISTS vacancies (
  id serial PRIMARY KEY, requisition_id int UNIQUE REFERENCES requisitions(id), position_id int NOT NULL REFERENCES positions(id),
  org_unit_id int NOT NULL REFERENCES org_units(id), title text NOT NULL, description text NOT NULL DEFAULT '', requirements text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'approved' CHECK (status IN ('draft','pending','approved','in_progress','paused','closed')),
  profile jsonb NOT NULL DEFAULT '[]', interview_questions jsonb NOT NULL DEFAULT '[]',
  pass_score int NOT NULL DEFAULT 60, headcount int NOT NULL DEFAULT 1, recruiter_id int REFERENCES users(id),
  published boolean NOT NULL DEFAULT false, hh_vacancy_id text, times_opened int NOT NULL DEFAULT 0,
  approved_at timestamptz, opened_at timestamptz, closed_at timestamptz,
  close_reason text CHECK (close_reason IN ('hired','cancelled','frozen')), created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS vacancy_history (
  id serial PRIMARY KEY, vacancy_id int NOT NULL REFERENCES vacancies(id), status text NOT NULL, comment text,
  user_id int REFERENCES users(id), at timestamptz NOT NULL DEFAULT now()
);
-- Единый механизм согласований: заявки и решения о найме
CREATE TABLE IF NOT EXISTS approvals (
  id serial PRIMARY KEY, entity text NOT NULL CHECK (entity IN ('requisition','decision')), entity_id int NOT NULL, step int NOT NULL,
  role text NOT NULL, org_unit_id int NOT NULL REFERENCES org_units(id), created_by int NOT NULL REFERENCES users(id),
  status text NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting','pending','approved','rejected','skipped')),
  comment text, decided_by int REFERENCES users(id), pending_since timestamptz, decided_at timestamptz,
  UNIQUE (entity, entity_id, step)
);

-- Модуль 3. Кандидаты
CREATE TABLE IF NOT EXISTS candidates (
  id serial PRIMARY KEY, full_name text NOT NULL, phone text, email text, birth_date date,
  source text NOT NULL CHECK (source IN ('hh','career_site','referral','internal','manual')),
  resume_text text NOT NULL DEFAULT '', resume_file_id int REFERENCES files(id), external_id text UNIQUE,
  consent_status text NOT NULL DEFAULT 'none' CHECK (consent_status IN ('none','granted','withdrawn')),
  consent_at timestamptz, consent_expires_at timestamptz, language text NOT NULL DEFAULT 'ru',
  merged_into int REFERENCES candidates(id), anonymized_at timestamptz,
  created_by int REFERENCES users(id), created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS candidate_history (
  id serial PRIMARY KEY, candidate_id int NOT NULL REFERENCES candidates(id), event text NOT NULL, data jsonb,
  user_id int REFERENCES users(id), at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS applications (
  id serial PRIMARY KEY, candidate_id int NOT NULL REFERENCES candidates(id), vacancy_id int NOT NULL REFERENCES vacancies(id),
  source text NOT NULL, stage text NOT NULL DEFAULT 'new', stage_since timestamptz NOT NULL DEFAULT now(),
  screening jsonb, report jsonb, pool_suggestion jsonb, created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (candidate_id, vacancy_id)
);
CREATE TABLE IF NOT EXISTS stage_history (
  id serial PRIMARY KEY, application_id int NOT NULL REFERENCES applications(id), stage text NOT NULL,
  entered_at timestamptz NOT NULL DEFAULT now(), left_at timestamptz, user_id int REFERENCES users(id), comment text
);
CREATE INDEX IF NOT EXISTS stage_history_app ON stage_history(application_id);
CREATE TABLE IF NOT EXISTS comments (
  id serial PRIMARY KEY, application_id int NOT NULL REFERENCES applications(id), user_id int NOT NULL REFERENCES users(id),
  text text NOT NULL, at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS portal_tokens (
  token_hash text PRIMARY KEY, application_id int REFERENCES applications(id), employee_id int, expires_at timestamptz NOT NULL
);

-- Модуль 8. Тесты. questions: [{id,type,competency_id,text,options,correct,source}]
CREATE TABLE IF NOT EXISTS tests (
  id serial PRIMARY KEY, vacancy_id int NOT NULL REFERENCES vacancies(id), title text NOT NULL,
  time_limit_min int NOT NULL DEFAULT 30, max_attempts int NOT NULL DEFAULT 1,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','approved')), questions jsonb NOT NULL DEFAULT '[]',
  ai_generated boolean NOT NULL DEFAULT false, created_by int REFERENCES users(id), created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS test_assignments (
  id serial PRIMARY KEY, test_id int NOT NULL REFERENCES tests(id), application_id int NOT NULL REFERENCES applications(id),
  assigned_at timestamptz NOT NULL DEFAULT now(), UNIQUE (test_id, application_id)
);
CREATE TABLE IF NOT EXISTS test_attempts (
  id serial PRIMARY KEY, assignment_id int NOT NULL REFERENCES test_assignments(id), questions jsonb NOT NULL,
  status text NOT NULL DEFAULT 'started' CHECK (status IN ('started','needs_review','done')),
  answers jsonb NOT NULL DEFAULT '{}', grades jsonb NOT NULL DEFAULT '{}', by_competency jsonb NOT NULL DEFAULT '{}',
  total numeric, passed boolean, started_at timestamptz NOT NULL DEFAULT now(), deadline timestamptz NOT NULL, finished_at timestamptz, reviewed_at timestamptz
);

-- Модуль 9. AI-собеседование
CREATE TABLE IF NOT EXISTS ai_interviews (
  id serial PRIMARY KEY, application_id int NOT NULL UNIQUE REFERENCES applications(id),
  status text NOT NULL DEFAULT 'sent' CHECK (status IN ('sent','in_progress','finished')),
  questions jsonb NOT NULL, answers jsonb NOT NULL DEFAULT '[]', result jsonb, created_at timestamptz NOT NULL DEFAULT now(), finished_at timestamptz
);

-- Модуль 10. Оценки. scores: [{competency_id, score, comment}]
CREATE TABLE IF NOT EXISTS evaluations (
  id serial PRIMARY KEY, application_id int NOT NULL REFERENCES applications(id), evaluator_id int NOT NULL REFERENCES users(id),
  side text NOT NULL CHECK (side IN ('hr','manager')), scores jsonb NOT NULL, comment text NOT NULL DEFAULT '',
  recommendation text NOT NULL CHECK (recommendation IN ('hire','reject','reserve','extra')), submitted_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (application_id, side)
);

-- Модуль 11. Решение и оффер
CREATE TABLE IF NOT EXISTS decisions (
  id serial PRIMARY KEY, application_id int NOT NULL REFERENCES applications(id),
  decision text NOT NULL CHECK (decision IN ('hire','reject','reserve','extra')), reason text NOT NULL,
  status text NOT NULL CHECK (status IN ('pending','approved','rejected')), user_id int NOT NULL REFERENCES users(id), at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS offers (
  id serial PRIMARY KEY, application_id int NOT NULL UNIQUE REFERENCES applications(id),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','sent','accepted','declined','processing','started')),
  salary text, start_date date, checklist jsonb NOT NULL DEFAULT '[]', sent_at timestamptz, decided_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);

-- Модуль 12. Кадровый резерв
CREATE TABLE IF NOT EXISTS talent_pool (
  id serial PRIMARY KEY, candidate_id int NOT NULL UNIQUE REFERENCES candidates(id), reason text NOT NULL DEFAULT '',
  positions jsonb NOT NULL DEFAULT '[]', added_by int REFERENCES users(id), added_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL
);

-- Модуль 13. Адаптация
CREATE TABLE IF NOT EXISTS onboarding_templates (
  id serial PRIMARY KEY, name text NOT NULL, position_id int REFERENCES positions(id), org_unit_id int REFERENCES org_units(id),
  items jsonb NOT NULL DEFAULT '[]'
);
CREATE TABLE IF NOT EXISTS employees (
  id serial PRIMARY KEY, candidate_id int REFERENCES candidates(id), application_id int UNIQUE REFERENCES applications(id), full_name text NOT NULL,
  email text, org_unit_id int NOT NULL REFERENCES org_units(id), position_id int NOT NULL REFERENCES positions(id), manager_id int REFERENCES users(id),
  mentor_id int REFERENCES users(id), recruiter_id int REFERENCES users(id), start_date date NOT NULL, probation_end date NOT NULL,
  status text NOT NULL DEFAULT 'probation' CHECK (status IN ('probation','passed','extended','failed')), outcome_reason text, outcome_at timestamptz,
  risk jsonb, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS onboarding_items (
  id serial PRIMARY KEY, employee_id int NOT NULL REFERENCES employees(id),
  kind text NOT NULL CHECK (kind IN ('task','training','checkpoint')), title text NOT NULL, due_date date NOT NULL, done_at timestamptz, notes text
);
CREATE TABLE IF NOT EXISTS surveys (
  id serial PRIMARY KEY, employee_id int NOT NULL REFERENCES employees(id), day int NOT NULL,
  respondent text NOT NULL CHECK (respondent IN ('employee','manager')), due_date date NOT NULL, answers jsonb, comment text, invited_at timestamptz, submitted_at timestamptz,
  UNIQUE (employee_id, day, respondent)
);

-- Модуль 7. База знаний
CREATE TABLE IF NOT EXISTS documents (
  id serial PRIMARY KEY, title text NOT NULL, category text NOT NULL, org_unit_id int REFERENCES org_units(id),
  hr_only boolean NOT NULL DEFAULT false, content text NOT NULL, file_id int REFERENCES files(id),
  created_by int REFERENCES users(id), created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS doc_chunks (
  id serial PRIMARY KEY, document_id int NOT NULL REFERENCES documents(id) ON DELETE CASCADE, idx int NOT NULL, text text NOT NULL, embedding vector(256) NOT NULL
);

-- Модули 14, 15 и журналы
CREATE TABLE IF NOT EXISTS notifications (
  id serial PRIMARY KEY, user_id int NOT NULL REFERENCES users(id), type text NOT NULL, title text NOT NULL, link text,
  dedupe text, read_at timestamptz, at timestamptz NOT NULL DEFAULT now(), UNIQUE (user_id, dedupe)
);
CREATE TABLE IF NOT EXISTS outbox (
  id serial PRIMARY KEY, channel text NOT NULL CHECK (channel IN ('email','hris','lms')), recipient text, subject text NOT NULL, payload jsonb NOT NULL,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','sent','failed')), attempts int NOT NULL DEFAULT 0, error text,
  created_at timestamptz NOT NULL DEFAULT now(), sent_at timestamptz
);
CREATE TABLE IF NOT EXISTS calendar_events (
  id serial PRIMARY KEY, title text NOT NULL, kind text NOT NULL CHECK (kind IN ('interview','meeting','task')), starts_at timestamptz NOT NULL, ends_at timestamptz NOT NULL,
  application_id int REFERENCES applications(id), participants int[] NOT NULL DEFAULT '{}', location text NOT NULL DEFAULT '', created_by int REFERENCES users(id), CHECK (ends_at > starts_at)
);
CREATE TABLE IF NOT EXISTS audit_log (
  id serial PRIMARY KEY, user_id int REFERENCES users(id), action text NOT NULL, entity text NOT NULL, entity_id int, data jsonb, at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS ai_log (
  id serial PRIMARY KEY, operation text NOT NULL, prompt_version text NOT NULL, provider text NOT NULL, model text NOT NULL, input text NOT NULL, output jsonb,
  error text, duration_ms int NOT NULL, input_tokens int, output_tokens int, user_id int REFERENCES users(id), entity text, entity_id int, at timestamptz NOT NULL DEFAULT now()
);
`)]]),ot,H=e=>ot.transaction(`files`,e).objectStore(`files`),U=e=>new Promise((t,n)=>{e.onsuccess=()=>t(e.result),e.onerror=()=>n(e.error)});async function st(){let e=indexedDB.open(at,1);e.onupgradeneeded=()=>e.result.createObjectStore(`files`),ot=await U(e);let t=H(`readonly`),[n,r]=await Promise.all([U(t.getAllKeys()),U(t.getAll())]);n.forEach((e,t)=>V.set(String(e),r[t]))}var ct=(...e)=>{},lt=e=>V.has(e);function W(e,t){let n=V.get(e);if(!n)throw Error(`Файл не найден: ${e}`);return t?new TextDecoder().decode(n):Buffer.from(n)}function ut(e,t,...n){let r=typeof t==`string`?new TextEncoder().encode(t):new Uint8Array(t);V.set(e,r),H(`readwrite`).put(r,e)}async function dt(e,...t){V.delete(e),H(`readwrite`).delete(e)}var en=e=>{let t=[];for(let n of e.split(`/`))n===`..`?t.pop():n&&n!==`.`&&t.push(n);return`/${t.join(`/`)}`},G={join:(...e)=>en(e.join(`/`)),resolve:(...e)=>en(e.reduce((e,t)=>t.startsWith(`/`)?t:`${e}/${t}`,``)),dirname:e=>en(`${e}/..`),extname:e=>/.\.[^./]*$/.exec(e)?.[0].slice(1)??``},K=G.resolve(G.dirname((import.meta.url,`/server/core.ts`)),`..`);try{process.loadEnvFile(G.join(K,`.env`))}catch{}var q={host:globalThis.__demoEnv.HOST??`127.0.0.1`,port:Number(globalThis.__demoEnv.PORT??3100),databaseUrl:globalThis.__demoEnv.DATABASE_URL??``,dataDir:G.resolve(K,globalThis.__demoEnv.DATA_DIR??`data`),publicUrl:(globalThis.__demoEnv.PUBLIC_URL??`http://localhost:${globalThis.__demoEnv.PORT??3100}`).replace(/\/$/,``),secureCookie:globalThis.__demoEnv.PUBLIC_URL?.startsWith(`https://`)??!1},J=class extends Error{status;constructor(e,t){super(t),this.status=e}};function tn(e){return e instanceof J?{status:e.status,body:{error:e.message,...e.duplicates?{duplicates:e.duplicates}:{}}}:e?.code===`23505`?{status:409,body:{error:`Такая запись уже существует`}}:e?.code===`23503`?{status:400,body:{error:`Указана несуществующая связанная запись`}}:null}var Y,nn=1082;async function rn(t={}){if(q.databaseUrl&&!t.memory){let{default:t}=await e(async()=>{let{default:e}=await import(`./unavailable-CmVyxHD7.js`);return{default:e}},__vite__mapDeps([0,1]));t.types.setTypeParser(nn,e=>e);let n=new t.Pool({connectionString:q.databaseUrl}),r=e=>({query:async(t,n)=>(await e.query(t,n)).rows});return Y={...r(n),async tx(e){let t=await n.connect();try{await t.query(`BEGIN`);let n=await e(r(t));return await t.query(`COMMIT`),n}catch(e){throw await t.query(`ROLLBACK`),e}finally{t.release()}},close:()=>n.end()},await n.query(W(G.join(K,`server/schema.sql`),`utf8`)),Y}let{PGlite:n}=await e(async()=>{let{PGlite:e}=await import(`./pglite-CBukbzH7.js`);return{PGlite:e}},__vite__mapDeps([2,3,4,5,6])),{vector:r}=await e(async()=>{let{vector:e}=await import(`./dist-CsMCSViG.js`);return{vector:e}},[]);t.memory||q.dataDir;let i=new n({dataDir:t.memory?`memory://`:G.join(q.dataDir,`pg`),extensions:{vector:r},parsers:{[nn]:e=>e}}),a=e=>({query:async(t,n)=>(await e.query(t,n)).rows});return await i.exec(W(G.join(K,`server/schema.sql`),`utf8`)),Y={...a(i),tx:e=>i.transaction(t=>e(a(t))),close:()=>i.close()}}var X=e=>JSON.stringify(e);async function Z(e,t,n=[],r=`Запись не найдена`){let[i]=await e.query(t,n);if(!i)throw new J(404,r);return i}var an=e=>de(`sha256`).update(e).digest(`hex`),on=()=>B(32).toString(`base64url`);function sn(e){let t=B(16).toString(`hex`);return`${t}:${et(e,t,64).toString(`hex`)}`}function cn(e,t){let[n,r]=t.split(`:`);return tt(Buffer.from(r,`hex`),et(e,n,64))}function ln(e,t){let n=e.safeParse(t);if(!n.success)throw new J(400,n.error.issues.map(e=>`${e.path.join(`.`)||`запрос`}: ${e.message}`).join(`; `));return n.data}function un(e,t=`id`){let n=Number(e.params[t]);if(!Number.isInteger(n)||n<=0||n>0x7fffffff)throw new J(400,`Некорректный идентификатор`);return n}var dn={ai_external_allowed:!1,requisition_route:[`senior_manager`,`hr`],hire_route:[`hr_director`],consent_months:12,divergence_threshold:2,sla_hours:{review:48,evaluation:24,approval:48},escalation_hours:24,minutes_saved:{resume_screening:10,test_grading:15,interview_evaluation:40,job_description_analysis:60,job_description_generation:90,test_generation:60,summary_report:30},hire_checklist:[`Удостоверение личности`,`Документ об образовании`,`Справка о пенсионных отчислениях`,`Медицинская справка`,`Трудовой договор подписан`,`Рабочее место и доступы подготовлены`]};async function er(e=Y){let t=await e.query(`SELECT key, value FROM settings`);return{...dn,...Object.fromEntries(t.map(e=>[e.key,e.value]))}}var tr=(e,t,n,r,i,a)=>e.query(`INSERT INTO audit_log(user_id,action,entity,entity_id,data) VALUES ($1,$2,$3,$4,$5)`,[t,n,r,i,a===void 0?null:X(a)]);async function nr(e,t,n){for(let r of new Set(t.filter(e=>!!e))){let[t]=await e.query(`INSERT INTO notifications(user_id,type,title,link,dedupe) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (user_id,dedupe) DO NOTHING RETURNING id`,[r,n.type,n.title,n.link??null,n.dedupe??null]);if(!t)continue;let[i]=await e.query(`SELECT email FROM users WHERE id=$1 AND active`,[r]);i&&await rr(e,i.email,n.title,`${n.title}

${n.link?q.publicUrl+n.link:``}`)}}var rr=(e,t,n,r)=>e.query(`INSERT INTO outbox(channel,recipient,subject,payload) VALUES ('email',$1,$2,$3)`,[t,n,X({text:r})]),ir=(e,t,n,r)=>e.query(`INSERT INTO outbox(channel,subject,payload) VALUES ($1,$2,$3)`,[t,n,X(r)]),ar=[`hr_director`,`recruiter`],or=[`manager`,`senior_manager`],sr=[...ar,...or],cr=e=>ar.includes(e.role);async function lr(e){let t=e.cookies.sid;if(!t)return null;let[n]=await Y.query(`SELECT u.id,u.email,u.full_name,u.role,u.org_unit_id FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=$1 AND s.expires_at>now() AND u.active`,[an(t)]);return n??null}var ur=(...e)=>({preHandler:async(t,n)=>{let r=await lr(t);if(!r)throw new J(401,`Требуется вход в систему`);if(e.length&&!e.includes(r.role))throw new J(403,`Недостаточно прав`);t.user=r}});async function dr(e,t){return(await e.query(`WITH RECURSIVE t AS (SELECT id FROM org_units WHERE id=$1 UNION SELECT o.id FROM org_units o JOIN t ON o.parent_id=t.id) SELECT id FROM t`,[t])).map(e=>e.id)}async function ei(e,t){return(await e.query(`WITH RECURSIVE t AS (SELECT id,parent_id FROM org_units WHERE id=$1 UNION SELECT o.id,o.parent_id FROM org_units o JOIN t ON o.id=t.parent_id) SELECT id FROM t`,[t])).map(e=>e.id)}async function Q(e,t){return t.role===`hr_director`?null:sr.includes(t.role)?dr(e,t.org_unit_id):[]}var $=(e,t)=>`($${e}::int[] IS NULL OR v.org_unit_id = ANY($${e}::int[]) OR v.recruiter_id = $${t}::int)`;async function ti(e,t,n){return Z(e,`SELECT v.*, o.name org_name, p.title position_title, r.full_name recruiter_name FROM vacancies v JOIN org_units o ON o.id=v.org_unit_id
    JOIN positions p ON p.id=v.position_id LEFT JOIN users r ON r.id=v.recruiter_id WHERE v.id=$1 AND ${$(2,3)}`,[n,await Q(e,t),t.id],`Вакансия не найдена`)}async function ni(e,t,n){return Z(e,`SELECT a.*, v.title vacancy_title, v.org_unit_id, v.recruiter_id, v.profile, v.requirements, v.pass_score, v.position_id, v.status vacancy_status,
      c.full_name, c.email, c.phone, c.birth_date, c.resume_text, c.resume_file_id, c.consent_status, c.consent_expires_at, c.language, c.source candidate_source, c.anonymized_at
    FROM applications a JOIN vacancies v ON v.id=a.vacancy_id JOIN candidates c ON c.id=a.candidate_id WHERE a.id=$1 AND ${$(2,3)}`,[n,await Q(e,t),t.id],`Отклик не найден`)}var ri=(e,t,n)=>`($${e}::int[] IS NULL OR EXISTS (SELECT 1 FROM applications a JOIN vacancies v ON v.id=a.vacancy_id WHERE a.candidate_id=c.id AND ${$(e,t)})
    OR ($${n}::boolean AND (c.created_by=$${t}::int OR EXISTS (SELECT 1 FROM talent_pool t WHERE t.candidate_id=c.id) OR NOT EXISTS (SELECT 1 FROM applications a WHERE a.candidate_id=c.id))))`;async function ii(e,t,n){return Z(e,`SELECT c.* FROM candidates c WHERE c.id=$1 AND c.merged_into IS NULL AND ${ri(2,3,4)}`,[n,await Q(e,t),t.id,t.role===`recruiter`],`Кандидат не найден`)}var ai=(e,t)=>`($${e}::int[] IS NULL OR e.org_unit_id = ANY($${e}::int[]) OR e.mentor_id=$${t}::int OR e.recruiter_id=$${t}::int OR e.manager_id=$${t}::int)`;async function oi(e,t,n){return Z(e,`SELECT e.*, o.name org_name, p.title position_title, m.full_name manager_name, mt.full_name mentor_name FROM employees e JOIN org_units o ON o.id=e.org_unit_id
    JOIN positions p ON p.id=e.position_id LEFT JOIN users m ON m.id=e.manager_id LEFT JOIN users mt ON mt.id=e.mentor_id WHERE e.id=$1 AND ${ai(2,3)}`,[n,await Q(e,t),t.id],`Сотрудник не найден`)}async function si(e,t,n){let r=await Q(e,t);if(r&&!r.includes(n))throw new J(403,`Подразделение вне вашей зоны ответственности`)}async function ci(e,t){for(let n of await ei(e,t)){let t=await e.query(`SELECT id FROM users WHERE org_unit_id=$1 AND role IN ('manager','senior_manager') AND active ORDER BY role, id`,[n]);if(t.length)return t.map(e=>e.id)}return[]}export{ir as A,lt as B,cn as C,tn as D,rr as E,ln as F,ut as G,ct as H,er as I,B as J,rt as K,an as L,nr as M,Z as N,sn as O,rn as P,G as R,tr as S,Y as T,W as U,st as V,dt as W,dr as _,si as a,J as b,ai as c,oi as d,ti as f,Q as g,lr as h,ei as i,on as j,un as k,ni as l,ci as m,or as n,ur as o,cr as p,it as q,sr as r,ri as s,ar as t,ii as u,$ as v,q as w,X as x,dn as y,at as z};