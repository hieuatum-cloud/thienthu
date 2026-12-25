import * as THREE from 'three';
import { W, H } from '../game/rules.ts';

/** Biến dùng chung cho mọi vật liệu: đổi một chỗ, cả thế giới đổi theo. */
export const U = {
  uTime: { value: 0 },
  /** 0 = thời Vua, 1 = nghìn năm sau */
  uAge: { value: 0 },
  /** bong bóng nơi thời kia tràn sang: x, z, bán kính, tuổi bên trong */
  uBub: { value: new THREE.Vector4(0, 0, 0, 1) },
  /** đường quét thời gian cho màn hình chính: bật, vị trí */
  uSweep: { value: new THREE.Vector2(0, 0) },
  uVis: { value: null as THREE.Texture | null },
  uAmbP: { value: new THREE.Color(0.62, 0.5, 0.4) },
  uSun: { value: new THREE.Color(0.62, 0.54, 0.4) },
  uAmbF: { value: new THREE.Color(0.02, 0.03, 0.035) },
  uTorch: { value: new THREE.Color(1.5, 1.0, 0.55) },
  uLp: { value: new THREE.Vector3(0, 1, 0) },
  uMem: { value: 0.1 },
  uFlash: { value: 0 },
};

export const COMMON = /* glsl */ `
uniform float uTime,uAge,uMem,uFlash; uniform vec4 uBub; uniform vec2 uSweep; uniform sampler2D uVis;
uniform vec3 uAmbP,uSun,uAmbF,uTorch,uLp;
float h21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y);}
float gEdge=0.;
float ageAt(vec2 p){
  float a=uAge; gEdge=0.;
  float n=vn(p*1.7+uTime*.35)*.6+vn(p*5.-uTime*.5)*.22;
  if(uSweep.x>.5){ float d=p.x*.9-p.y*.35+n*2.2-uSweep.y; a=smoothstep(-.06,.06,d); gEdge=exp(-abs(d)*7.); }
  if(uBub.z>.01){ float d=distance(p,uBub.xy)+(n-.4)*min(1.,uBub.z*.6); float k=1.-smoothstep(uBub.z-.08,uBub.z+.02,d); a=mix(a,uBub.w,k); gEdge=max(gEdge,exp(-abs(d-uBub.z)*9.)*min(1.,uBub.z*2.)); }
  return a;
}
vec4 visAt(vec2 p){ vec2 u=p/vec2(${W}.,${H}.)+.5; vec2 o=max(abs(u-.5)-.5,0.); if(o.x+o.y>.004) return vec4(0.); vec2 e=vec2(.22/${W}.,.22/${H}.);
  return .4*texture2D(uVis,u)+.15*(texture2D(uVis,u+vec2(e.x,0))+texture2D(uVis,u-vec2(e.x,0))+texture2D(uVis,u+vec2(0,e.y))+texture2D(uVis,u-vec2(0,e.y))); }
vec3 lit(vec3 bp,vec3 bf,vec3 n,vec3 w,float a,float mem){
  vec3 p=bp*(uAmbP+uSun*max(dot(n,normalize(vec3(-.55,1.,.42))),0.));
  vec4 v=visAt(w.xz);
  vec3 tl=normalize(uLp-w+vec3(0,.001,0));
  vec3 f=bf*(uAmbF+uTorch*v.r*(.38+.62*max(dot(n,tl),0.))+vec3(.5,.95,.85)*v.b*.6+vec3(.55,.8,.95)*uMem*mem*(.55+.45*n.y));
  return mix(p,f,a)+vec3(1.,.74,.3)*gEdge*.85+uFlash*vec3(.5,.42,.3)*.35;
}
`;

const VERT = /* glsl */ `
attribute vec3 aCol;
#ifdef INST
attribute float aSink;
#endif
varying vec3 vW,vN,vCol; varying vec2 vUv;
${COMMON}
void main(){
  vec4 p=vec4(position,1.); vec3 n=normal;
  #ifdef USE_INSTANCING
  p=instanceMatrix*p; n=mat3(instanceMatrix)*n;
  #endif
  vec4 w=modelMatrix*p;
  #ifdef INST
  vec2 c=(modelMatrix*instanceMatrix*vec4(0,0,0,1)).xz;
  w.y-=aSink*.86*step(.5,ageAt(c));
  #endif
  #ifdef SWAY
  float s=max(0.,w.y-.3)*.05; w.x+=sin(uTime*1.3+w.z*2.)*s; w.z+=cos(uTime*1.1+w.x*2.)*s;
  #endif
  vW=w.xyz; vN=normalize(mat3(modelMatrix)*n); vUv=uv; vCol=aCol;
  gl_Position=projectionMatrix*viewMatrix*w;
}`;

const FRAG = /* glsl */ `
varying vec3 vW,vN,vCol; varying vec2 vUv;
uniform float uForm,uMemK,uKeep,uGlow,uFade;
#ifdef MAPS
uniform sampler2D tP,tF;
#endif
${COMMON}
void main(){
  float a=ageAt(vW.xz);
  if(uForm>.5&&uForm<1.5&&a>.5)discard;
  if(uForm>1.5&&a<.5)discard;
  if(uFade<.999&&vn(vW.xz*9.+vW.y*13.)>uFade)discard;
  vec3 bp,bf;
  #ifdef MAPS
    #ifdef PLANAR
    vec2 u=vW.xz/vec2(${W}.,${H}.)+.5;
    #else
    vec2 u=vUv;
    #endif
    bp=texture2D(tP,u).rgb; bf=texture2D(tF,u).rgb;
  #else
    bp=vCol*(.92+.16*vn(vW.xz*14.+vW.y*9.));
    float l=dot(vCol,vec3(.35,.5,.15));
    float m=smoothstep(.45,.75,vn(vW.xz*4.+vW.y*3.));
    bf=mix(mix(l*vec3(.78,.95,.88)+.06,vec3(.3,.46,.27),m*.6),vCol,uKeep);
  #endif
  vec3 c=lit(bp,bf,normalize(vN),vW,a,uMemK);
  c+=vCol*uGlow;
  gl_FragColor=vec4(min(c,vec3(1.)),1.);
}`;

export interface MatOpt { maps?: [THREE.Texture, THREE.Texture]; planar?: boolean; inst?: boolean; sway?: boolean; form?: 0 | 1 | 2; mem?: number; keep?: number; glow?: number }
export function mat(o: MatOpt = {}) {
  const defines: Record<string, string> = {};
  if (o.maps) defines.MAPS = ''; if (o.planar) defines.PLANAR = ''; if (o.inst) defines.INST = ''; if (o.sway) defines.SWAY = '';
  return new THREE.ShaderMaterial({
    defines, vertexShader: VERT, fragmentShader: FRAG,
    uniforms: {
      ...U, uForm: { value: o.form ?? 0 }, uMemK: { value: o.mem ?? 0 }, uKeep: { value: o.keep ?? 0 }, uGlow: { value: o.glow ?? 0 }, uFade: { value: 1 },
      ...(o.maps ? { tP: { value: o.maps[0] }, tF: { value: o.maps[1] } } : {}),
    },
  });
}

const DV = /* glsl */ `varying vec3 vW; varying vec2 vUv; void main(){ vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; vUv=uv; gl_Position=projectionMatrix*viewMatrix*w; }`;

function decal(frag: string, uniforms: Record<string, THREE.IUniform>, add = false) {
  return new THREE.ShaderMaterial({
    vertexShader: DV, fragmentShader: `varying vec3 vW; varying vec2 vUv;\n${COMMON}\n${frag}`, uniforms: { ...U, ...uniforms },
    transparent: true, depthWrite: false, blending: add ? THREE.AdditiveBlending : THREE.NormalBlending, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
}
/** Hình khắc / vết nứt. form như trên; uLit=1 thì phải có ánh sáng mới thấy. */
export const stampMat = (map: THREE.Texture, color: string, form: number, litK: number, near = 0) => decal(/* glsl */ `
uniform sampler2D tM; uniform vec3 uC; uniform float uForm,uLit,uFade,uNear;
void main(){
  float a=ageAt(vW.xz); if(uForm>.5&&uForm<1.5&&a>.5)discard; if(uForm>1.5&&a<.5)discard;
  float k=texture2D(tM,vUv).a*uFade; vec4 v=visAt(vW.xz);
  float l=mix(1.,clamp(v.r*1.5,0.,1.),uLit);
  if(uNear>0.) l*=smoothstep(uNear,uNear*.55,distance(vW.xz,uLp.xz));
  gl_FragColor=vec4(uC,k*l);
}`, { tM: { value: map }, uC: { value: new THREE.Color(color) }, uForm: { value: form }, uLit: { value: litK }, uFade: { value: 1 }, uNear: { value: near } });

export const waterMat = () => decal(/* glsl */ `
uniform float uFade,uLen;
void main(){
  float a=ageAt(vW.xz); vec2 p=vW.xz;
  float n=vn(p*3.+vec2(uTime*.7,uTime*.25))+vn(p*6.5-vec2(uTime*.5,uTime*.9))*.5;
  float cr=smoothstep(.93,1.02,n)*(1.-smoothstep(1.02,1.12,n));
  vec2 e=vec2(min(vUv.x,1.-vUv.x),min(vUv.y,1.-vUv.y)*uLen);
  float d=min(e.x,e.y), wob=(vn(p*4.)-.5)*.12;
  vec3 pc=mix(vec3(.16,.62,.72),vec3(.75,.97,.95),cr); float rim=smoothstep(.14,.1,d)*step(.04,d); pc=mix(pc,vec3(.93,.73,.36),rim);
  float pa=step(.04,d);
  vec4 v=visAt(p);
  vec3 fc=mix(vec3(.05,.2,.25),vec3(.55,.9,.95),cr*.8)*(uAmbF*1.6+.05+uTorch*v.r*1.05+v.b*.5+uMem*.8*step(.3,v.r));
  float fa=smoothstep(.0,.09,d+wob)*mix(smoothstep(.02,.1,v.r+uAmbF.r),1.,step(.3,uAmbF.r));
  float al=mix(pa,fa*.95,a)*uFade;
  if(al<.01)discard;
  gl_FragColor=vec4(mix(pc*(uAmbP+uSun*.8),fc,a)+vec3(1.,.74,.3)*gEdge*.8,al);
}`, { uFade: { value: 1 }, uLen: { value: 1 } });

/** Không gian rạn nứt trước khi quá khứ kịp đổi thay. */
export const riftMat = (map: THREE.Texture) => decal(/* glsl */ `
uniform sampler2D tM; uniform float uP;
void main(){
  if(ageAt(vW.xz)<.5)discard;
  float d=distance(vUv,vec2(.5))*2.; float v=visAt(vW.xz).r; float see=max(smoothstep(.02,.14,v),step(.3,uAmbF.r));
  float k=texture2D(tM,vUv).a*smoothstep(uP*1.35+.05,uP*1.1-.15,d);
  float ring=exp(-abs(d-uP)*16.)*(1.-uP*.5);
  float fl=.75+.25*sin(uTime*34.+d*8.);
  gl_FragColor=vec4(mix(vec3(1.,.62,.2),vec3(1.,.95,.75),k)*(k*1.5+ring)*fl*see,1.);
}`, { tM: { value: map }, uP: { value: 0 } }, true);

export const ghostMat = () => new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  uniforms: { ...U, uOp: { value: 1 } },
  vertexShader: `varying vec3 vN,vV; void main(){ vec4 w=modelViewMatrix*vec4(position,1.); vN=normalize(normalMatrix*normal); vV=-w.xyz; gl_Position=projectionMatrix*w; }`,
  fragmentShader: `varying vec3 vN,vV; uniform float uTime,uOp; void main(){ float f=1.-abs(dot(normalize(vN),normalize(vV))); gl_FragColor=vec4(mix(vec3(.12,.45,.6),vec3(.7,1.,1.),f)*(.55+f)*uOp*(.85+.15*sin(uTime*9.)),1.); }`,
});
