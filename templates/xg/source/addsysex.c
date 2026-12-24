// Adds the SysEx from xg-setup.txt to .mid files exported from FL Studio: song.mid -> song_xg.mid
// Drag files onto the .exe. Knobs become SysEx by the same rules (fx.h) as syxg50_sysex.dll uses live.
#include <windows.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <math.h>
#include <setjmp.h>
#include "fx.h"
typedef struct{uint8_t*d;size_t n,cap;}Buf;
typedef struct{uint32_t dt;uint8_t*d;uint32_t n;}Ev;          // d includes the status byte
typedef struct{Ev*e;int n,cap;}Trk;
static jmp_buf bad;
static void fail(const char*m){printf("FAILED: %s\n",m);longjmp(bad,1);}
static void*grow(void*p,size_t n){p=realloc(p,n?n:1);if(!p){puts("out of memory");exit(1);}return p;}
static void add(Buf*b,const void*d,size_t n){if(b->n+n>b->cap)b->d=grow(b->d,b->cap=(b->n+n)*2+64);if(n)memcpy(b->d+b->n,d,n);b->n+=n;}
static void var(Buf*b,uint32_t v){uint8_t t[5];int i=5;t[--i]=v&127;while(v>>=7)t[--i]=(v&127)|128;add(b,t+i,5-i);}
static void put(Trk*t,uint32_t dt,uint8_t*d,uint32_t n){if(t->n==t->cap)t->e=grow(t->e,(t->cap=t->cap*2+64)*sizeof(Ev));t->e[t->n++]=(Ev){dt,d,n};}
static uint32_t rdvar(const uint8_t*d,size_t end,size_t*i){uint32_t n=0;for(int k=0;k<4;k++){if(*i>=end)break;uint8_t b=d[(*i)++];n=n<<7|(b&127);if(b<128)return n;}fail("the file is damaged");return 0;}
static uint8_t*copy(const void*d,size_t n){uint8_t*p=grow(0,n);memcpy(p,d,n);return p;}
static uint8_t*slurp(const wchar_t*f,size_t*n){FILE*h=_wfopen(f,L"rb");if(!h)return 0;fseek(h,0,SEEK_END);long z=ftell(h);rewind(h);uint8_t*d=grow(0,z+1);*n=fread(d,1,z,h);d[*n]=0;fclose(h);return d;}

static Fx fx;static Trk setup;   // setup.e[].d = raw messages, F0..F7
static void msg(void*o,int n,int a,int b,int c){uint8_t d[10];memcpy(d,FXHEAD,6);d[6]=a;d[7]=b;d[8]=c;d[6+n]=0xF7;put(o,0,copy(d,7+n),7+n);}

static int hx(int c){return c>='0'&&c<='9'?c-'0':(c|32)>='a'&&(c|32)<='f'?(c|32)-'a'+10:-1;}
static void loadSetup(uint8_t*s){int no=0;char*l=(char*)s;if(!memcmp(l,"\xEF\xBB\xBF",3))l+=3;setup.n=0;
 while(l){no++;char*nx=strchr(l,'\n');if(nx)*nx++=0;char*c;if(!strncmp(l,"synth=",6)){l=nx;continue;}if((c=strchr(l,'#')))*c=0;
  uint8_t d[128];int m=0,ok=1;for(char*p=l;*p;){if(*p==' '||*p=='\t'||*p=='\r'){p++;continue;}int a=hx(p[0]),z=a<0?-1:hx(p[1]);if(z<0||m==128){ok=0;break;}d[m++]=a*16+z;p+=2;}
  for(int i=1;i<m-1;i++)if(d[i]>127)ok=0;
  if(!ok||(m&&(m<3||d[0]!=0xF0||d[m-1]!=0xF7))){char e[90];snprintf(e,90,"xg-setup.txt line %d is not a valid SysEx message",no);fail(e);}
  if(m)put(&setup,0,copy(d,m),m);l=nx;}
 fxClear(&fx);for(int i=0;i<setup.n;i++)fxRead(&fx,setup.e[i].d,setup.e[i].n);}

static uint32_t be(const uint8_t*p,int n){uint32_t v=0;while(n--)v=v<<8|*p++;return v;}
static void readTrack(Trk*t,uint8_t*d,size_t end){size_t i=0;int run=0;while(i<end){uint32_t dt=rdvar(d,end,&i);if(i>=end)fail("the file is damaged");uint8_t s=d[i];
  if(s==0xFF||s==0xF0||s==0xF7){size_t j=i+(s==0xFF?2:1);uint32_t n=rdvar(d,end,&j);if(n>end-j)fail("the file is damaged");put(t,dt,d+i,j+n-i);i=j+n;run=0;}
  else{if(s>=0x80){run=s;i++;}if(!run)fail("the file is damaged");int n=(run>>4)==0xC||(run>>4)==0xD?1:2;if(end-i<(size_t)n)fail("the file is damaged");
   uint8_t b[3]={run,d[i],n>1?d[i+1]:0};put(t,dt,copy(b,n+1),n+1);i+=n;}}}
static int isKnob(Ev*e){return e->d[0]>>4==0xB&&knobOf(e->d[1])>=0;}
static int isGlobal(Trk*t){for(int i=0;i<t->n;i++){Ev*e=&t->e[i];if(e->n<3||e->d[0]!=0xFF||e->d[1]!=3)continue;int a=3,b=e->n;while(a<b&&(e->d[a]==0||e->d[a]==' '))a++;while(b>a&&(e->d[b-1]==0||e->d[b-1]==' '))b--;
  if(b-a==9&&!_strnicmp((char*)e->d+a,"XG GLOBAL",9))return 1;}return 0;}
typedef struct{uint32_t tick;int t,i;}Hit;
static int cmp(const void*a,const void*b){const Hit*x=a,*y=b;return x->tick!=y->tick?(x->tick<y->tick?-1:1):x->t!=y->t?x->t-y->t:x->i-y->i;}
static void sysex(Buf*b,Ev*m){uint8_t f=0xF0;add(b,&f,1);var(b,m->n-1);add(b,m->d+1,m->n-1);}

static void convert(const wchar_t*src,uint8_t*cfg){
 size_t n;uint8_t*d=slurp(src,&n);if(!d)fail("could not open the file");
 if(n<14||memcmp(d,"MThd",4))fail("this is not a MIDI file");
 uint32_t hl=be(d+4,4);int fmt=be(d+8,2),div=be(d+12,2),nt=0,notes=0;if(div&0x8000||!div)fail("this kind of MIDI timing (SMPTE) is not supported");
 Trk*T=0;for(size_t i=8+(size_t)hl;i<n&&n-i>=8;){uint32_t z=be(d+i+4,4);size_t left=n-i-8;if(z>left)fail("the file is cut short");if(!memcmp(d+i,"MTrk",4)){T=grow(T,(nt+1)*sizeof*T);memset(&T[nt],0,sizeof*T);readTrack(&T[nt++],d+i+8,z);}i+=8+(size_t)z;}
 if(!nt)fail("the file has no tracks");
 for(int t=0;t<nt;t++)for(int i=0;i<T[t].n;i++)if(T[t].e[i].d[0]==0xF0)fail("it already has SysEx in it. Use the .mid straight from FL Studio, not the _xg one.");
 loadSetup(cfg);memcpy(fx.k,KDEF,NK);
 // Only the effect knobs may pass from XG GLOBAL
 for(int t=0;t<nt;t++)if(isGlobal(&T[t])){Trk r={0};uint32_t carry=0;for(int i=0;i<T[t].n;i++){Ev e=T[t].e[i];carry+=e.dt;if(e.d[0]<0xF0&&!isKnob(&e)){notes+=e.d[0]>>4==9&&e.d[2]>0;continue;}put(&r,carry,e.d,e.n);carry=0;}T[t]=r;}
 if(notes)printf("WARNING: left out %d note(s) found on XG GLOBAL; that channel is only for effect knobs\n",notes);
 // Knobs, in time order
 Hit*h=0;int nh=0,moved=0;for(int t=0;t<nt;t++){uint32_t k=0;for(int i=0;i<T[t].n;i++){k+=T[t].e[i].dt;if(isKnob(&T[t].e[i])){if(!(nh&1023))h=grow(h,(nh+1024)*sizeof*h);h[nh++]=(Hit){k,t,i};}}}
 if(nh)qsort(h,nh,sizeof*h,cmp);Trk start={0},**swap=grow(0,nt*sizeof*swap);for(int t=0;t<nt;t++)swap[t]=calloc(T[t].n+1,sizeof(Trk));
 for(int i=0;i<setup.n;i++)put(&start,0,setup.e[i].d,setup.e[i].n);
 for(int i=0;i<nh;i++){Ev*e=&T[h[i].t].e[h[i].i];Trk*o=h[i].tick?&swap[h[i].t][h[i].i]:&start;fxTurn(&fx,knobOf(e->d[1]),e->d[2]&127,msg,o);if(h[i].tick)moved+=o->n;}
 uint32_t tempo=500000;for(int t=0;t<nt;t++)for(int i=0;i<T[t].n&&!T[t].e[i].dt;i++){Ev*e=&T[t].e[i];if(e->n>=6&&e->d[0]==0xFF&&e->d[1]==0x51)tempo=be(e->d+3,3);}
 if(!tempo)tempo=500000;
 int beats=(int)rint(1e6/tempo+0.499);if(beats<1)beats=1;uint32_t lead=beats*div,step=lead/(4*(start.n?start.n:1));if(!step)step=1;
 Buf out={0};add(&out,"MThd\0\0\0\6",8);uint8_t hd[6]={fmt>>8,fmt,nt>>8,nt,div>>8,div};add(&out,hd,6);
 for(int t=0;t<nt;t++){Buf b={0};uint32_t used=0,carry=0;int first=1,pre=1;
  // names, tempo and time signature stay at 0
  #define ISHEAD(e) ((e)->d[0]==0xFF&&(e)->d[1]!=0x2F)
  for(int i=0;i<T[t].n&&!T[t].e[i].dt;i++)if(ISHEAD(&T[t].e[i])){var(&b,0);add(&b,T[t].e[i].d,T[t].e[i].n);}
  if(!t)for(int i=0;i<start.n;i++){var(&b,i?step:0);sysex(&b,&start.e[i]);if(i)used+=step;}
  for(int i=0;i<T[t].n;i++){Ev*e=&T[t].e[i];if(e->dt)pre=0;carry+=e->dt;if(pre&&ISHEAD(e))continue;Trk*s=isKnob(e)?&swap[t][i]:0;
   for(int k=0;k<(s?s->n:1);k++){var(&b,carry+(first?lead-used:0));first=0;carry=0;if(s)sysex(&b,&s->e[k]);else add(&b,e->d,e->n);}}
  uint8_t th[8]={'M','T','r','k',b.n>>24,b.n>>16,b.n>>8,b.n};add(&out,th,8);add(&out,b.d,b.n);}
 wchar_t dst[4096];wcsncpy(dst,src,4000);dst[4000]=0;wchar_t*dot=wcsrchr(dst,L'.'),*sl=wcsrchr(dst,L'\\');if(dot&&(!sl||dot>sl+1))*dot=0;wcscat(dst,L"_xg.mid");
 FILE*f=_wfopen(dst,L"wb");int ok=f&&fwrite(out.d,1,out.n,f)==out.n;if(f&&fclose(f))ok=0;if(!ok)fail("could not write the new file (is it open in another program?)");
 printf("Added %d SysEx messages at the start and %d from knob changes later on. Music starts %d beat(s) later.\nDONE: ",start.n,moved,beats);fflush(stdout);
 sl=wcsrchr(dst,L'\\');wprintf(L"%ls\n",sl?sl+1:dst);fflush(stdout);}

int main(void){int argc,worst=0;wchar_t**argv=CommandLineToArgvW(GetCommandLineW(),&argc),p[2100];SetConsoleTitleW(L"Add XG SysEx");
 GetModuleFileNameW(0,p,2000);wchar_t*s=wcsrchr(p,L'\\')+1;size_t n;wcscpy(s,L"plugins\\xg-setup.txt");uint8_t*cfg=slurp(p,&n);if(!cfg){wcscpy(s,L"xg-setup.txt");cfg=slurp(p,&n);}
 if(argc<2)puts("Drag one or more .mid files exported from FL Studio onto this program.\nEach song.mid gets a song_xg.mid next to it. The original is not changed.");
 else if(!cfg){puts("FAILED: xg-setup.txt was not found. Keep this program in the kit folder.");worst=1;}
 else for(int i=1;i<argc;i++){wchar_t*b=wcsrchr(argv[i],L'\\');printf("\n=== ");fflush(stdout);wprintf(L"%ls\n",b?b+1:argv[i]);fflush(stdout);uint8_t*c=copy(cfg,n+1);if(setjmp(bad))worst=1;else convert(argv[i],c);}
 DWORD id;if(GetConsoleProcessList(&id,1)==1){printf("\nPress Enter to close.");fflush(stdout);getchar();}return worst;}
