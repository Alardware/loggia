/* Le ciel en volume (ADR 0429) : des nuages qui ont une épaisseur, traversés pas à pas et éclairés par le soleil ou la lune.
 *
 * Trois programmes, aucune bibliothèque :
 *  - NUAGES : l'air et les nuages, sur une petite image (un quart à un peu plus de la moitié de la taille de l'écran) ;
 *  - NET : lisse cette petite image, une fois, pour que l'agrandir ne se voie pas ;
 *  - FIN : à la taille de l'écran, les étoiles, la lune, le soleil, l'éclair, le grain et le fondu vers la page.
 *
 * Trois choses le rendent assez léger pour une tablette :
 *  - la petite image se calcule en TRANCHES, une par image affichée ; pendant ce temps, l'écran passe en douceur de la
 *    précédente à la suivante. Les nuages avancent de quelques pixels par seconde : rien ne se voit, et chaque image ne paie
 *    que le quart du calcul ;
 *  - l'éclair est calculé UNE fois, juste avant de partir, à la place où il va tomber ; il ne reste qu'à l'allumer ;
 *  - `mesurer` chronomètre l'appareil avant la première image et donne la finesse qu'il peut tenir. S'il ne peut pas, ciel.js
 *    garde le ciel d'avant (« Léger »).
 *
 * Le bruit des nuages est une image de 256 × 256 qui se répète : le vent passe donc par des décalages repliés à 256 ICI, en
 * double précision, un par finesse. Repliés dans le shader, ils useraient la précision du float au fil des heures (ticket #25). */

/** Les tranches d'une petite image : autant d'images affichées pour en refaire une. */
export const TRANCHES = 4;
/** Le tour du temps, en secondes : toutes les vitesses du shader (des multiples de 0,01) y font un nombre entier de tours. */
export const TOUR = 25600;
/** Ce qu'une petite image entière a le droit de coûter à la carte graphique, en ms. Répartie, un quart par image affichée. */
const BUDGET_MS = 20;
const FIN_MIN = .25, PIXELS = 220000, ESSAI = [192, 128];

/* Les finesses du bruit : ce que le vent fait avancer (x, z), et ce que le temps fait monter (y). */
const K = 2.05;
const FINESSES = [[.42, 0], [.95, 0], [1.3, 0], [K, -.004], [K * 2.13, -.004 * 2.13], [K * 4.31, -.004 * 4.31], [K * 8.3, -.004 * 8.3 + .012], [K * 17.1, -.004 * 17.1]];
const repli = (v) => ((v % 256) + 256) % 256;

/** Où le vent et le temps ont mené chaque finesse du bruit, entre 0 et 256. */
export function decalages(vent, t, sortie = new Float32Array(FINESSES.length * 3)) {
  const dx = vent * 3.2, dz = vent * .9;
  FINESSES.forEach(([k, ky], i) => { sortie[i * 3] = repli(k * dx); sortie[i * 3 + 1] = repli(ky * t); sortie[i * 3 + 2] = repli(k * dz); });
  return sortie;
}

/** La finesse que l'appareil peut tenir : la petite image fait `finesse` fois la taille du ciel. 0 : trop lent pour le volume.
 * `cout` : microsecondes par pixel, mesurées par `CielVolume.mesurer`. */
export function finessePour(cout, l, h) {
  const aire = Math.max(1, l * h), belle = Math.min(.9, Math.max(.5, Math.sqrt(PIXELS / aire)));
  const tenue = cout > 0 ? Math.sqrt(BUDGET_MS * 1000 / (cout * aire)) : 1;
  return tenue < FIN_MIN ? 0 : Math.min(belle, tenue);
}

const COMMUN = `precision highp float;
uniform vec2 uRes;uniform float uT,uZone,uCover,uRain,uStorm,uFog,uSnow,uWind,uExc,uClair,uPhase;uniform vec3 uSun,uMoon;uniform sampler2D uBruit;
float hash(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float grille(vec2 p){return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))));}
vec3 rayon(vec2 uv){float asp=uRes.x/uRes.y;float y=uv.y-uZone*.42;return normalize(vec3((uv.x-.5)*asp*.62,.05+max(y,-.02)*.62,1.));}
float jour(){return smoothstep(-.12,.16,uSun.z);}
float crep(){return exp(-pow((uSun.z-.015)/.13,2.));}
float nuit(){return 1.-smoothstep(-.22,-.02,uSun.z);}
float lueur(){return .12+.88*(.5-.5*cos(uPhase*6.2832));}
`;

const NUAGES = COMMUN + `uniform vec3 uV[8];uniform float uEclat;uniform vec2 uFlashP;
const float BAS=1.,HAUT=2.05;
float n3(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);vec2 u=i.xy+vec2(37.,17.)*i.z+f.xy;vec2 s=texture2D(uBruit,(u+.5)/256.).rg;return mix(s.r,s.g,f.z);}
vec3 ton(vec3 c){c=max(c,0.);return pow(clamp((c*(2.51*c+.03))/(c*(2.43*c+.59)+.14),0.,1.),vec3(1./2.2));}
vec3 dirSoleil(){vec3 d=rayon(uSun.xy);if(uSun.z<.02)d=normalize(vec3(d.x,.05+uSun.z*.5,1.));return d;}
vec3 air(vec3 rd){
  float j=jour(),k=crep(),n=nuit();float h=pow(1.-clamp((rd.y-.05)*1.9,0.,1.),2.2);
  vec3 ds=dirSoleil();float mu=max(dot(rd,ds),0.);
  vec3 c=mix(mix(vec3(.030,.125,.40),vec3(.11,.25,.55),uClair),mix(vec3(.21,.43,.76),vec3(.42,.62,.86),uClair),h)*.92*j;
  vec3 kz=mix(vec3(.045,.06,.19),vec3(.16,.12,.27),h);
  vec3 kh=mix(vec3(.34,.16,.22),vec3(1.05,.36,.10),pow(mu,5.));
  c=mix(c,mix(kz,kh,pow(h,1.25)),k*.92);c*=1.-k*.52*(1.-smoothstep(.35,.99,mu));
  c+=n*mix(vec3(.0045,.0085,.024),vec3(.018,.030,.064),h);
  float couv=smoothstep(.55,.95,uCover);
  vec3 sc=mix(vec3(1.,.42,.14),vec3(1.,.93,.80),smoothstep(.02,.3,uSun.z));
  float v=smoothstep(-.09,.03,uSun.z)*(1.-couv*.85);
  c+=sc*v*((.035+.075*k)*pow(mu,6.)+(.10+.16*k)*pow(mu,48.)+.55*pow(mu,520.));
  vec3 dm=rayon(uMoon.xy);float mm=max(dot(rd,dm),0.);c+=vec3(.55,.68,1.)*n*uMoon.z*lueur()*(1.-couv*.8)*(.012*pow(mm,24.)+.05*pow(mm,300.));
  float g=dot(c,vec3(.3,.59,.11));c=mix(c,vec3(g)*vec3(.93,.98,1.06),couv*.72);c*=1.-couv*.30;c*=1.-uStorm*.52-uRain*.10;
  return c;
}
float densite(vec3 p,bool fin){
  float h=(p.y-BAS)/(HAUT-BAS);if(h<0.||h>1.)return 0.;
  float vent=smoothstep(.5,1.,uWind);
  vec3 q=vec3(p.x*(1.-.46*vent)+h*.55*vent,p.y,p.z);
  float amas=n3(vec3(q.xz*.42+uV[0].xz,3.7))*.65+n3(vec3(q.xz*.95+uV[1].xz,9.1))*.35;
  float c=clamp(uCover*1.17-.105+(amas-.5)*(mix(1.10,.62,smoothstep(.5,.95,uCover))+uStorm*.30)-smoothstep(.6,.95,uCover)*.05,0.,1.);
  float plat=smoothstep(.45,.95,uCover);
  float prof=smoothstep(0.,.10,h)*mix(smoothstep(1.,.25,h),smoothstep(1.,.55,h),plat);
  vec3 r=q*vec3(2.05,2.1,2.05);if(uStorm>.01){vec3 o=q*1.3+uV[2];r.xz+=uStorm*.55*vec2(n3(o+4.),n3(o+8.));}
  float b=n3(r+uV[3])*.53+n3(r*2.13+1.7+uV[4])*.28+n3(r*4.31+5.2+uV[5])*.19;
  float d=b*prof-(1.-c)*.92;if(d<=0.)return 0.;
  if(fin){float e=n3(r*8.3+vec3(0.,0.,2.)+uV[6])*.56+n3(r*17.1+uV[7])*.44;d-=e*(.27+.13*vent)*(1.-smoothstep(0.,.36,d));}
  return max(d,0.)*mix(15.,7.,plat);
}
float hg(float m,float g){float k=1.+g*g-2.*g*m;return (1.-g*g)/(k*sqrt(k)*12.566);}
void main(){
  vec2 uv=gl_FragCoord.xy/uRes;vec3 rd=rayon(uv);vec3 ciel=air(rd);
  float j=jour(),k=crep(),n=nuit();
  float lune=step(.5,n)*uMoon.z;vec3 L=lune>.0?rayon(uMoon.xy):dirSoleil();if(k>.25&&lune<=0.)L=normalize(vec3(L.x,max(L.y,.10),L.z*.8));
  float couv=smoothstep(.55,.95,uCover);
  vec3 lum=mix(vec3(1.,.92,.81)*4.4,vec3(1.,.40,.13)*5.6,k)*max(j,k*.95)+vec3(.50,.64,1.)*.46*n*lune*lueur();
  lum=mix(lum,vec3(dot(lum,vec3(.3,.59,.11)))*vec3(.93,.99,1.07),couv*.78*(1.-k*.8));lum*=1.-couv*.30;lum*=1.-uRain*.20-uStorm*.56;lum*=1.-(1.-couv)*mix((1.-uClair)*j*.42,.30,k);
  vec3 amb=mix(vec3(.25,.38,.62)*.50,vec3(.28,.21,.40)*.47,k)*max(j,k*.8)+vec3(.016,.024,.050)*n;
  amb=mix(amb,vec3(dot(amb,vec3(.33)))*vec3(.94,1.,1.08),couv*.7);amb*=1.+couv*.28;amb*=1.-uRain*.22-uStorm*.62;amb*=1.+uSnow*.25;amb*=1.+uClair*j*.75;
  float t0=BAS/rd.y,t1=min(HAUT/rd.y,t0+7.5);const int N=44;float pas=(t1-t0)/float(N);
  float t=t0+pas*grille(gl_FragCoord.xy);float T=1.;vec3 S=vec3(0.);float loin=0.,poids=0.;
  float mu=dot(rd,L);float ph=mix(hg(mu,.72),hg(mu,-.18),.55)+.045;
  for(int i=0;i<N;i++){
    vec3 p=rd*t;float d=densite(p,true);
    if(d>.002){
      float s=0.;float q=.07;for(int m=0;m<5;m++){s+=densite(p+L*q,m<1)*q*.85;q*=1.72;}
      float h=clamp((p.y-BAS)/(HAUT-BAS),0.,1.);vec3 c;
      if(uEclat>.5){vec3 e=vec3((uFlashP.x-.5)*7.,1.45,4.2)-p;c=vec3(.55,.66,1.)*(1.5*exp(-dot(e,e)*1.1)+.16*exp(-dot(e,e)*.16))*(.35+.65*exp(-s*.5));}
      else{float b=exp(-s*2.3)+.24*exp(-s*.62)+.07*exp(-s*.17);c=lum*b*ph*1.35+amb*(.30+.85*h)*(.55+.45*exp(-d*.4));}
      float a=1.-exp(-d*pas*1.55);S+=T*a*c;loin+=T*a*t;poids+=T*a;T*=1.-a;if(T<.012)break;
    }
    t+=pas;
  }
  float dist=poids>0.?loin/poids:20.;float brume=(1.-exp(-pow(max(dist-3.,0.)*.105,1.6)))*.86;
  float v=(uRain*.55+uSnow*.35)*smoothstep(.80,.15,uv.y);if(v>.004)v*=.35+.65*n3(vec3(uv.x*13.+uv.y*2.6+uT*.05,uv.y*.7,uT*.03));
  float b=0.;if(uFog>.2)b=clamp(uFog*(.62+.75*(.5*n3(vec3(uv.x*4.+uT*.03,uv.y*5.,uT*.05))+.5*n3(vec3(uv.x*9.-uT*.02,uv.y*9.,uT*.07))))*mix(smoothstep(1.35,.1,uv.y),1.,smoothstep(.5,.85,uFog)*.72),0.,.95);
  if(uEclat>.5){gl_FragColor=vec4(ton(S*(1.-brume)*(1.-v)*(1.-b)),1.);return;}
  vec3 fond=air(normalize(vec3(rd.x,.09,rd.z)));
  S=mix(S,fond*(1.-T),brume);
  vec3 col=mix(ciel*T+S,fond*.72,v);
  if(b>0.){vec3 f=mix(vec3(.02,.026,.04),mix(vec3(.27,.30,.345),vec3(.56,.60,.65),uClair),j)*(1.-k*.2)+vec3(.35,.18,.08)*k;f*=(.86+.3*uv.y)*(.62+.42*b/uFog);col=mix(col,f,b);T*=1.-uFog*.8;}
  if(uExc>.01){
    float a=.6*n3(vec3(uv.x*3.+uv.y*1.4+uT*.02,uv.y*3.2,uT*.03))+.4*n3(vec3(uv.x*8.+uT*.05,uv.y*7.,uT*.04));
    float h=smoothstep(1.,.1,uv.y);vec3 s=mix(vec3(.17,.062,.020),vec3(.50,.245,.085),h)*(.05+.95*max(j,k*.7));s+=vec3(.55,.26,.09)*pow(max(dot(rd,dirSoleil()),0.),22.)*.5*j;
    col=mix(col,s,uExc*(.80+.34*a));T*=1.-uExc*.75;
  }
  float expo=mix(1.12-k*mix(.20,.34,uClair),mix(.74,1.06,uClair),j*(1.-k));
  gl_FragColor=vec4(ton(col*expo)+(grille(gl_FragCoord.xy+17.)-.5)/255.,T);
}`;

const NET = `precision highp float;uniform vec2 uRes;uniform sampler2D uImg;
void main(){vec2 u=gl_FragCoord.xy/uRes,e=.75/uRes;gl_FragColor=texture2D(uImg,u)*.34+(texture2D(uImg,u+e)+texture2D(uImg,u+vec2(-e.x,e.y))+texture2D(uImg,u+vec2(e.x,-e.y))+texture2D(uImg,u-e))*.165;}`;

/* La lune est celle du ciel d'avant (vraie phase, mers de la face visible, Tycho et Copernic, lumière cendrée). Les étoiles
 * scintillent chacune à son rythme, en périodes entières sur un tour du temps. */
const FIN = COMMUN + `uniform sampler2D uA,uB,uE;uniform float uMel,uFlash;uniform vec3 uFond;
float bruit(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return texture2D(uBruit,(i+f+.5)/256.).r;}
#ifdef VITRE
/* Des gouttes sur la vitre : une par case, les grosses glissent par à-coups et laissent des perles. Rend le décalage de l'image. */
vec3 vitre(vec2 p,float t){
  vec2 r=vec2(0.);float net=0.;
  for(int k=0;k<2;k++){
    float e=k==0?5.5:9.5;vec2 g=p*vec2(e,e*.42);float col=floor(g.x);float a=hash(vec2(col,3.+float(k)*7.));
    g.y+=t*(.05+.05*step(.5,a))+a*9.;vec2 c=floor(g),f=fract(g);float h=hash(mod(c,64.)+float(k)*31.);
    if(h>.42){float ph=fract(t*(.06+.01*floor(h*6.))+h*7.);float y=.86-.72*(ph+.06*sin(ph*18.)*(1.-ph));float x=.5+(h-.7)*.9+.05*sin(f.y*9.+h*40.);
      vec2 d=(f-vec2(x,y))/vec2(1.,.42);d.y*=d.y>0.?.72:1.;float ray=.15+.10*hash(mod(c,64.)+4.);float l=length(d);float m=smoothstep(ray,ray*.55,l);r+=d*m*1.7;net=max(net,m);
      float tr=smoothstep(.055,.02,abs(f.x-x))*step(y,f.y)*smoothstep(1.,y,f.y);float pe=fract(f.y*15.);vec2 dp=vec2(f.x-x,(pe-.5)/15.);float mp=smoothstep(.030,.012,length(dp*vec2(1.,.9)))*tr;r+=dp*mp*9.;net=max(net,mp*.8);}
  }
  vec2 g=p*26.,c=floor(g),f=fract(g)-.5;float h=hash(c+5.);vec2 o=(vec2(hash(c+1.),hash(c+2.))-.5)*.6;float u=fract(h*9.+t*.03);float vie=smoothstep(0.,.25,u)*smoothstep(1.,.6,u);
  float m=smoothstep(.20*h,.06*h,length(f-o))*step(.35,h)*vie;r+=(f-o)*m*1.5;net=max(net,m);
  return vec3(r,net);
}
#endif
void main(){
  vec2 uv=gl_FragCoord.xy/uRes;float asp=uRes.x/uRes.y;vec2 p=vec2(uv.x*asp,uv.y),u=uv;float gt=0.;
#ifdef VITRE
  float mouille=smoothstep(.05,.4,uRain);if(mouille>.01){vec3 v=vitre(p*1.15,uT);gt=v.z*mouille;u=clamp(uv-v.xy*vec2(1./asp,1.)*.55*mouille,.002,.998);}
#endif
  vec4 s=mix(texture2D(uA,u),texture2D(uB,u),uMel);vec3 c=s.rgb;float T=s.a;
  if(uFlash>.01)c=1.-(1.-min(c,1.))*(1.-min(uFlash,1.)*texture2D(uE,u).rgb)*(1.-vec3(.6,.7,1.)*uFlash*.035);
  float n=nuit(),couv=smoothstep(.55,.95,uCover);
  if(n>.01){
    for(int k=0;k<2;k++){vec2 g=p*(k==0?70.:128.)+float(k)*31.;vec2 i=floor(g);float a=hash(i);float seuil=k==0?.976:.958;
      if(a>seuil){
        vec2 o=(vec2(hash(i+3.),hash(i+7.))-.5)*.6;float b=hash(i+13.),r2=hash(i+11.),r3=hash(i+23.),kh=6.2831853/25600.;
        float sc=.80+.20*(.6*sin(uT*kh*floor(3500.+r2*18500.)+r3*6.2831853)+.4*sin(uT*kh*floor(9200.+r3*24000.)+r2*6.2831853));
        float ta=k==0?.13+.17*b*b:.15;float e=smoothstep(ta,0.,length(fract(g)-.5-o));
        c+=mix(vec3(.72,.82,1.),vec3(1.,.86,.70),hash(i+19.))*e*sc*(k==0?.75+.6*b:.42)*n*T*T*smoothstep(.10,.5,uv.y);
      }}
    float voie=exp(-pow((uv.y-.62-(uv.x-.5)*.55)*3.6,2.));float g=smoothstep(.2,.85,texture2D(uBruit,p*.016).r*.6+texture2D(uBruit,p*.034+.3).g*.4);
    c+=vec3(.060,.070,.110)*voie*(.25+.75*g)*n*T*T*(1.-uMoon.z*lueur()*.45);
    float mv=uMoon.z*n*T,mR=.042;vec2 m=(p-vec2(uMoon.x*asp,uMoon.y))/mR;float mr=length(m);
    if(mv>.001&&mr<1.3){
      float mpx=1./(mR*uRes.y),mDisc=1.-smoothstep(1.-1.5*mpx,1.+.5*mpx,mr),mz=sqrt(max(0.,1.-mr*mr)),mTh=uPhase*6.2832,mFr=.5-.5*cos(mTh);
      vec3 mL=vec3(sin(mTh),0.,-cos(mTh));float mca=cos(-.35),msa=sin(-.35);mL.xy=vec2(mca*mL.x-msa*mL.y,msa*mL.x+mca*mL.y);
      float mLit=smoothstep(-.03,.09,dot(vec3(m,mz),mL)),mare=0.;vec2 a;
      a=(m-vec2(-.52,.1))*vec2(1.5,1.);mare+=.75*exp(-dot(a,a)/.1);
      a=m-vec2(-.25,.42);mare+=.85*exp(-dot(a,a)/.048);
      a=m-vec2(.17,.43);mare+=.8*exp(-dot(a,a)/.02);
      a=m-vec2(.3,.14);mare+=.8*exp(-dot(a,a)/.03);
      a=m-vec2(.66,.3);mare+=.85*exp(-dot(a,a)/.009);
      a=m-vec2(.52,-.13);mare+=.6*exp(-dot(a,a)/.017);
      a=m-vec2(.35,-.31);mare+=.55*exp(-dot(a,a)/.007);
      a=m-vec2(-.16,-.36);mare+=.6*exp(-dot(a,a)/.022);
      a=(m-vec2(0.,.72))*vec2(.45,2.2);mare+=.5*exp(-dot(a,a)/.04);
      mare=clamp(mare*(.72+.56*bruit(m*6.+3.1)),0.,1.);
      a=m-vec2(-.12,-.68);float tyc=exp(-dot(a,a)/.0012);a=m-vec2(-.28,.12);float cop=exp(-dot(a,a)/.0009);
      vec3 surf=mix(vec3(.95,.93,.88)*(.86+.14*bruit(m*12.+7.7)),vec3(.56,.56,.58),mare*.72)+vec3(.14)*(tyc+cop*.6);surf*=.86+.14*mz;
      vec3 mDark=c*.72+vec3(.06,.07,.09)*(1.-mFr)*(.55+.45*(1.-mare));
      c=mix(c,mix(mDark,surf,mLit),mDisc*mv);
    }
  }
  float vs=smoothstep(-.05,.03,uSun.z)*(1.-couv);
  if(vs>.01){float d=length(p-vec2(uSun.x*asp,uSun.y));vec3 sc=mix(vec3(1.,.62,.30),vec3(1.,.985,.94),smoothstep(.02,.28,uSun.z));c=mix(c,sc,smoothstep(.036,.024,d)*vs*T);c+=sc*exp(-d*15.)*.24*vs*(.35+.65*T);}
#ifdef VITRE
  if(gt>0.){vec2 b=vec2(0.,.010);float hi=mix(texture2D(uA,u+b).g-texture2D(uA,u-b).g,texture2D(uB,u+b).g-texture2D(uB,u-b).g,uMel);c+=gt*(.045+hi*.5);c*=1.-gt*.05;}
#endif
  c+=(hash(gl_FragCoord.xy+fract(uT))-.5)*.012;
  float f=smoothstep(uZone+.14,0.,uv.y);if(uClair>.5){f=pow(smoothstep(uZone+.08,0.,uv.y),1.8);c=pow(mix(sqrt(max(c,0.)),sqrt(uFond),f),vec3(2.));}else c=mix(c,uFond,f);
  gl_FragColor=vec4(c,1.);
}`;

const TEMPS = ['uRes', 'uT', 'uZone', 'uCover', 'uRain', 'uStorm', 'uFog', 'uSnow', 'uWind', 'uExc', 'uClair', 'uPhase', 'uSun', 'uMoon', 'uBruit'];
const ECRAN = [...TEMPS, 'uA', 'uB', 'uE', 'uMel', 'uFlash', 'uFond'];

/** Les programmes à compiler, pour `compiler` de ciel.js (hors du fil principal quand le pilote le permet). */
export const programmes = (vitre) => [
  { cle: 'nuages', fs: NUAGES, uni: [...TEMPS, 'uV', 'uEclat', 'uFlashP'] },
  { cle: 'net', fs: NET, uni: ['uRes', 'uImg'] },
  vitre ? { cle: 'vitre', fs: '#define VITRE\n' + FIN, uni: ECRAN } : { cle: 'fin', fs: FIN, uni: ECRAN },
];

export class CielVolume {
  /** `progs` : les programmes rendus par le compilateur de ciel.js ({ pr, u, loc }) ; `buf` : le rectangle qui couvre l'écran. */
  constructor(gl, buf, progs) {
    this.gl = gl; this.buf = buf; this.progs = progs; this.v = new Float32Array(FINESSES.length * 3); this.ok = true;
    this.bruit = this.texture(256, 256, bruit256(), true);
    // Deux images montrées (l'une se fond dans l'autre), celle qui se calcule, et l'éclair.
    [this.a, this.b, this.brut, this.eclat] = [0, 1, 2, 3].map(() => this.cible());
    this.l = this.h = 0; this.recommencer();
  }
  texture(l, h, donnees, repete) {
    const gl = this.gl, t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, l, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, donnees);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, repete ? gl.REPEAT : gl.CLAMP_TO_EDGE);
    return t;
  }
  cible() {
    const gl = this.gl, tex = this.texture(4, 4, null, false), fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) this.ok = false;
    return { tex, fb };
  }
  /** Tout est à refaire d'un coup : la première image, une nouvelle taille, un retour après une absence. */
  recommencer() { this.entier = true; this.tranche = 0; this.eclatDe = null; }
  taille(l, h) {
    l = Math.max(8, Math.round(l)); h = Math.max(8, Math.round(h));
    if (l !== this.l || h !== this.h) {
      const gl = this.gl; this.l = l; this.h = h; gl.activeTexture(gl.TEXTURE1);
      for (const c of [this.a, this.b, this.brut, this.eclat]) { gl.bindTexture(gl.TEXTURE_2D, c.tex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, l, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null); }
    }
    this.recommencer();
  }
  utiliser(nom, cible, l, h) {
    const gl = this.gl, p = this.progs[nom];
    gl.bindFramebuffer(gl.FRAMEBUFFER, cible ? cible.fb : null); gl.viewport(0, 0, l, h); gl.useProgram(p.pr);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf); gl.enableVertexAttribArray(p.loc); gl.vertexAttribPointer(p.loc, 2, gl.FLOAT, false, 0, 0);
    gl.uniform2f(p.u.uRes, l, h);
    return p.u;
  }
  image(unite, tex, u) { const gl = this.gl; gl.activeTexture(gl['TEXTURE' + unite]); gl.bindTexture(gl.TEXTURE_2D, tex); gl.uniform1i(u, unite); }
  temps(u, c) {
    const gl = this.gl;
    gl.uniform1f(u.uT, c.t % TOUR); gl.uniform1f(u.uZone, c.zone); gl.uniform1f(u.uClair, c.clair); gl.uniform1f(u.uPhase, c.phase);
    gl.uniform3f(u.uSun, c.sun[0], c.sun[1], c.sun[2]); gl.uniform3f(u.uMoon, c.moon[0], c.moon[1], c.moon[2]);
    for (const [k, v] of [['uCover', c.cover], ['uRain', c.rain], ['uSnow', c.snow], ['uFog', c.fog], ['uStorm', c.storm], ['uWind', c.wind], ['uExc', c.exc]]) gl.uniform1f(u[k], v || 0);
    this.image(0, this.bruit, u.uBruit);
  }
  /** Les nuages de `c`, dans l'image en cours de calcul : entière, ou la tranche `n`. `foudre` : seulement ce que l'éclair allume. */
  nuages(c, n, foudre) {
    const gl = this.gl, u = this.utiliser('nuages', this.brut, this.l, this.h);
    this.temps(u, c); gl.uniform3fv(u.uV, decalages(c.vent, c.t, this.v)); gl.uniform1f(u.uEclat, foudre ? 1 : 0); gl.uniform2f(u.uFlashP, foudre ? foudre[0] : .5, foudre ? foudre[1] : .75);
    if (n != null) { const bas = Math.floor(this.h * n / TRANCHES); gl.enable(gl.SCISSOR_TEST); gl.scissor(0, bas, this.l, Math.floor(this.h * (n + 1) / TRANCHES) - bas); }
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    if (n != null) gl.disable(gl.SCISSOR_TEST);
  }
  /** L'image calculée, lissée, dans `cible`. */
  lisser(cible) { const u = this.utiliser('net', cible, this.l, this.h); this.image(1, this.brut.tex, u.uImg); this.gl.drawArrays(this.gl.TRIANGLE_STRIP, 0, 4); }
  /** Le coût d'un pixel de nuages, en microsecondes : chronométré sur une petite image, le temps que la carte graphique réponde. */
  mesurer(c) {
    const gl = this.gl, px = new Uint8Array(4), [l, h] = ESSAI;
    this.taille(l, h);
    // Le ciel le plus long à calculer : des trouées, en plein jour. Le premier passage prépare le pilote, il ne compte pas.
    const pire = { ...c, cover: .48, rain: 0, snow: 0, fog: 0, storm: 0, wind: .2, exc: 0, sun: [.6, .8, .5] };
    const une = () => { const t = performance.now(); this.nuages(pire); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); return performance.now() - t; };
    une(); let ms = une();
    // Au démarrage, un à-coup du pilote passerait pour de la lenteur : on garde le meilleur passage. Un appareil vraiment lent
    // s'arrête avant.
    for (let k = 0, total = ms; k < 2 && total < 150; k++) { const v = une(); total += v; ms = Math.min(ms, v); }
    return ms * 1000 / (l * h);
  }
  /** Une image : une tranche de nuages (ou tout), puis l'écran. `prevu` : où tombera le prochain éclair, s'il approche. */
  dessiner(c, l, h, prevu) {
    const gl = this.gl;
    if (this.entier) {
      this.nuages(c); this.lisser(this.a); this.lisser(this.b); this.entier = false; this.tranche = 0;
    } else {
      if (!this.tranche) {
        // Entre deux images de nuages, l'éclair qui approche se calcule : il est prêt avant de partir.
        if (prevu && this.eclatDe !== prevu) { this.nuages(c, null, prevu); this.lisser(this.eclat); this.eclatDe = prevu; }
        this.fige = { ...c };
      }
      this.nuages(this.fige, this.tranche);
      if (++this.tranche === TRANCHES) { const vieux = this.a; this.a = this.b; this.b = vieux; this.lisser(this.b); this.tranche = 0; }
    }
    const u = this.utiliser(this.progs.vitre ? 'vitre' : 'fin', null, l, h);
    this.temps(u, c); gl.uniform3f(u.uFond, c.fond[0], c.fond[1], c.fond[2]); gl.uniform1f(u.uFlash, this.eclatDe ? c.flash : 0); gl.uniform1f(u.uMel, this.tranche / TRANCHES);
    this.image(1, this.a.tex, u.uA); this.image(2, this.b.tex, u.uB); this.image(3, this.eclat.tex, u.uE);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
  liberer() {
    const gl = this.gl; if (!gl) return; this.gl = null;
    try { gl.deleteTexture(this.bruit); for (const c of [this.a, this.b, this.brut, this.eclat]) { gl.deleteFramebuffer(c.fb); gl.deleteTexture(c.tex); } } catch { /* contexte déjà perdu */ }
  }
}

/** Le bruit : 256 × 256 valeurs tirées toujours pareil ; le vert est le rouge décalé d'une couche, pour lire deux étages en une fois. */
function bruit256() {
  let g = 987654321; const R = new Uint8Array(65536), D = new Uint8Array(262144);
  for (let i = 0; i < 65536; i++) { g = (Math.imul(g, 1664525) + 1013904223) >>> 0; R[i] = g >>> 24; }
  for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) { const i = y * 256 + x; D[i * 4] = R[i]; D[i * 4 + 1] = R[((y + 17) % 256) * 256 + (x + 37) % 256]; D[i * 4 + 3] = 255; }
  return D;
}
