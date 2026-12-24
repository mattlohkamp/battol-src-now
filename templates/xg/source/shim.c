// VST2 shim: loads the real syxg50.dll and feeds it the SysEx in xg-setup.txt.
// Sends on load and whenever the file is saved. FL Studio never sees the SysEx.
#include "shared.h"
#include <stdlib.h>
#include <string.h>
#define MAXMSG 250
#define RX 16384
typedef struct{Events ev;SysexEv sx[MAXMSG];uint8_t data[MAXMSG][128];}Block;
typedef struct Inst{AEffect*e;DispFn disp;ProcFn proc,repl;HANDLE th,stop;Block*volatile pend;Block*keep[2];FILETIME mt;float sr;int warm,queued;Events*merged;Fx fx;unsigned ring;LONG seen;SysexEv rx[RX];uint8_t rd[RX][12];}Inst;
static HMODULE self,synth;static Inst*volatile tab[32];static wchar_t cfg[1024];static char synthPath[2048];
static Inst*find(AEffect*e){for(int i=0;i<32;i++){Inst*p=tab[i];if(p&&p->e==e)return p;}return 0;}
static int mtime(FILETIME*t){WIN32_FILE_ATTRIBUTE_DATA d;if(!GetFileAttributesExW(cfg,GetFileExInfoStandard,&d))return 0;*t=d.ftLastWriteTime;return 1;}
static int hx(char c){return c>='0'&&c<='9'?c-'0':(c|32)>='a'&&(c|32)<='f'?(c|32)-'a'+10:-1;}
static Block*parse(int first){
 HANDLE h=CreateFileW(cfg,GENERIC_READ,FILE_SHARE_READ|FILE_SHARE_WRITE|FILE_SHARE_DELETE,0,OPEN_EXISTING,0,0);if(h==INVALID_HANDLE_VALUE)return 0;
 static const uint8_t ON[]={0xF0,0x43,0x10,0x4C,0,0,0x7E,0,0xF7};
 DWORD n=GetFileSize(h,0),got=0;if(n>1<<20)n=1<<20;char*s=malloc(n+1);ReadFile(h,s,n,&got,0);CloseHandle(h);s[got]=0;
 Block*b=calloc(1,sizeof*b);int k=0;
 for(char*l=s;l&&*l&&k<MAXMSG;){char*nx=strchr(l,'\n');if(nx)*nx++=0;char*c=strchr(l,'#');
  if(!strncmp(l,"synth=",6)){if(first){char*p=l+6;strncpy(synthPath,p,sizeof synthPath-1);synthPath[strcspn(synthPath,"\r")]=0;}l=nx;continue;}
  if(c)*c=0;int m=0,ok=1;uint8_t*d=b->data[k];
  for(char*p=l;*p;){if(*p==' '||*p=='\t'||*p=='\r'){p++;continue;}int a=hx(p[0]),z=a<0?-1:hx(p[1]);if(z<0||m>=128){ok=0;break;}d[m++]=a*16+z;p+=2;}
  for(int i=1;i<m-1;i++)if(d[i]>127)ok=0;
  // XG System On wipes patches FL has already chosen, so it is only sent on load.
  if(ok&&m>2&&d[0]==0xF0&&d[m-1]==0xF7&&(first||m!=9||memcmp(d,ON,9))){
   SysexEv*x=&b->sx[k];x->type=6;x->byteSize=sizeof*x;x->dumpBytes=m;x->dump=d;b->ev.ev[k++]=x;}
  l=nx;}
 free(s);b->ev.num=k;return b;}
static void keep(Inst*p,Block*b){free(p->keep[1]);p->keep[1]=p->keep[0];p->keep[0]=b;}
// Knobs become SysEx here; fx.h has the rules ("Add XG SysEx.exe" uses the same ones for the .mid).
typedef struct{Inst*p;int delta;void**o;int n;}Sink;
static void mk(void*c,int n,int a,int b,int d2){Sink*s=c;Inst*p=s->p;int i=p->ring++%RX;SysexEv*x=&p->rx[i];uint8_t*d=p->rd[i];
 memcpy(d,FXHEAD,6);d[6]=a;d[7]=b;d[8]=d2;d[6+n]=0xF7;memset(x,0,sizeof*x);x->type=6;x->byteSize=sizeof*x;x->delta=s->delta;x->dumpBytes=7+n;x->dump=d;s->o[s->n++]=x;}
static int turn(Inst*p,int i,int v,int delta,void**o){Sink s={p,delta,o,0};fxTurn(&p->fx,i,v,mk,&s);return s.n;}
static int isKnob(void*ev){MidiEv*m=ev;return m->type==1&&(m->midi[0]&0xF0)==0xB0?knobOf(m->midi[1]&127):-1;}
// returns the number of events written to o, or -1 if ev is not one of our knobs
static int knob(Inst*p,void*ev,void**o){MidiEv*m=ev;int k=isKnob(ev);return k<0?-1:turn(p,k,m->midi[2]&127,m->delta,o);}
// Knob moves arriving through the XG Panel (at most 256 at a time).
static int fromPanel(Inst*p,void**o){if(!sh)return 0;LONG w=sh->w;int n=0;
 if((ULONG)(w-p->seen)>256){for(int i=0;i<NK;i++)n+=turn(p,i,sh->val[i],0,o+n);p->seen=w;return n;}
 for(;p->seen!=w;p->seen++){uint16_t x=sh->ring[p->seen&1023];n+=turn(p,(x>>8)%NK,x&127,0,o+n);}return n;}
static void readBase(Inst*p,Block*b){fxClear(&p->fx);for(int i=0;i<b->ev.num;i++){SysexEv*x=b->ev.ev[i];fxRead(&p->fx,x->dump,x->dumpBytes);}
 if(sh)for(int t=0;t<3;t++)sh->base[t]=p->fx.base[t];}
// The synth only keeps the last event list it gets before each process call, so the SysEx must
// never be sent as a separate list next to the host's. host = the host's own list, or NULL.
static intptr_t deliver(Inst*p,Events*host){
 Block*b=InterlockedExchangePointer((void*volatile*)&p->pend,0);int n=host?host->num:0,hit=0;
 int hits=0;for(int i=0;i<n;i++)hits+=isKnob(host->ev[i])>=0;hit=hits>0;
 if(!b&&!hit&&!(sh&&sh->w!=p->seen))return host?p->disp(p->e,effEvents,0,0,host,0):0;
 Events*m=malloc(sizeof(Events)+(MAXMSG+4*FXMAX+FXMAX*(256+hits)+n)*sizeof(void*));m->num=0;m->res=0;
 if(b){readBase(p,b);memcpy(m->ev,b->ev.ev,b->ev.num*sizeof(void*));m->num=b->ev.num;
  Sink s={p,0,m->ev,m->num};uint8_t*k=p->fx.k;int var=k[K_VAR];for(int i=K_TIME;i<NK;i++)var|=k[i];
  if(k[K_REV]||k[K_RTIME])fxType(&p->fx,0,mk,&s);if(k[K_CHO])fxType(&p->fx,1,mk,&s);if(var)fxType(&p->fx,2,mk,&s);if(k[K_INS])fxIns(&p->fx,mk,&s);m->num=s.n;}
 m->num+=fromPanel(p,m->ev+m->num);
 if(!p->warm){
  // First time: send the setup and any knob settings, then run 1.5 s of silence so the effects
  // have faded in before any music.
  static float buf[2][64];float*o[2]={buf[0],buf[1]};int k=0;
  void**rest=malloc((n+1)*sizeof(void*));  // the host owns its list: never write to it
  for(int i=0;i<n;i++){int c=knob(p,host->ev[i],m->ev+m->num);if(c<0)rest[k++]=host->ev[i];else m->num+=c;}
  for(int i=0;i<m->num;i++)((SysexEv*)m->ev[i])->delta=0;
  p->disp(p->e,effEvents,0,0,m,0);for(int i=0;i<(int)(p->sr*1.5f/64);i++)p->repl(p->e,o,o,64);
  p->warm=1;m->num=0;for(int i=0;i<k;i++)m->ev[m->num++]=rest[i];free(rest);
 }else for(int i=0;i<n;i++){int c=knob(p,host->ev[i],m->ev+m->num);if(c<0)m->ev[m->num++]=host->ev[i];else m->num+=c;}
 intptr_t r=p->disp(p->e,effEvents,0,0,m,0);free(p->merged);p->merged=m;if(b)keep(p,b);return r;}
static void publish(Inst*p,Block*b){free(InterlockedExchangePointer((void*volatile*)&p->pend,b));}
static DWORD WINAPI watch(void*v){Inst*p=v;while(WaitForSingleObject(p->stop,250)==WAIT_TIMEOUT){FILETIME t;
  if(mtime(&t)&&CompareFileTime(&t,&p->mt)){Sleep(50);Block*b=parse(0);if(b){p->mt=t;publish(p,b);}}}return 0;}
static intptr_t __cdecl disp(AEffect*e,int32_t op,int32_t i,intptr_t v,void*ptr,float f){Inst*p=find(e);if(!p)return 0;
 if(op==effEvents){p->queued=1;return deliver(p,ptr);}
 if(op==effSetSR)p->sr=f;
 if(op==effClose){DispFn d=p->disp;SetEvent(p->stop);WaitForSingleObject(p->th,INFINITE);CloseHandle(p->th);CloseHandle(p->stop);
  for(int j=0;j<32;j++)if(tab[j]==p)tab[j]=0;
  if(sh)InterlockedDecrement(&sh->synths);
  intptr_t r=d(e,op,i,v,ptr,f);free(p->pend);free(p->keep[0]);free(p->keep[1]);free(p->merged);free(p);return r;}
 return p->disp(e,op,i,v,ptr,f);}
static void __cdecl repl(AEffect*e,float**i,float**o,int32_t n){Inst*p=find(e);if(!p)return;if(!p->queued)deliver(p,0);p->queued=0;p->repl(e,i,o,n);}
static void __cdecl proc(AEffect*e,float**i,float**o,int32_t n){Inst*p=find(e);if(!p)return;if(!p->queued)deliver(p,0);p->queued=0;p->proc(e,i,o,n);}
__declspec(dllexport) AEffect*__cdecl VSTPluginMain(HostCb cb){
 GetModuleFileNameW(self,cfg,1000);wchar_t*s=wcsrchr(cfg,L'\\');wcscpy(s?s+1:cfg,L"xg-setup.txt");
 Inst*p=calloc(1,sizeof*p);mtime(&p->mt);p->pend=parse(1);
 if(!synth){wchar_t w[2048];wcscpy(w,cfg);wcscpy(wcsrchr(w,L'\\')+1,L"syxg50.dll");synth=LoadLibraryW(w);}  // next to this file, or else synth= in xg-setup.txt
 if(!synth&&*synthPath){wchar_t w[2048];MultiByteToWideChar(CP_UTF8,0,synthPath,-1,w,2048);synth=LoadLibraryW(w);}
 AEffect*(__cdecl*m)(HostCb)=synth?(void*)GetProcAddress(synth,"main"):0;AEffect*e=m?m(cb):0;
 int j=0;while(j<32&&tab[j])j++;
 if(!e||j==32){free(p->pend);free(p);return 0;}
 shOpen();if(sh){InterlockedIncrement(&sh->synths);p->seen=sh->w-1000;}  // start from the panel's current values
 p->sr=44100;memcpy(p->fx.k,KDEF,NK);fxClear(&p->fx);p->e=e;p->disp=e->dispatcher;p->proc=e->process;p->repl=e->processReplacing;
 p->stop=CreateEventW(0,1,0,0);tab[j]=p;e->dispatcher=disp;e->processReplacing=repl;if(e->process)e->process=proc;
 e->uniqueID=0x73584753;p->th=CreateThread(0,0,watch,p,0,0);return e;}
BOOL WINAPI DllMain(HINSTANCE h,DWORD r,void*x){if(r==DLL_PROCESS_ATTACH)self=h;return 1;}
