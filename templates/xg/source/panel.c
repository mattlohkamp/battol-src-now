// XG Panel: receives the XG GLOBAL MIDI Out (its own MIDI port), passes ONLY the effect knobs (see fx.h)
// to the synth shim, and shows their real names. Notes, volume, pan and so on stop here.
#include "shared.h"
#include <stdio.h>
#include <string.h>
#include <stdlib.h>
typedef struct{uint16_t code;const wchar_t*name;}Type;
static const Type RT[]={{0x0000,L"Off"},{0x0100,L"Hall 1"},{0x0101,L"Hall 2"},{0x0200,L"Room 1"},{0x0201,L"Room 2"},{0x0202,L"Room 3"},{0x0300,L"Stage 1"},{0x0301,L"Stage 2"},{0x0400,L"Plate"},{0x1000,L"White Room"},{0x1100,L"Tunnel"},{0x1300,L"Basement"}};
static const Type CT[]={{0x0000,L"Off"},{0x4100,L"Chorus 1"},{0x4101,L"Chorus 2"},{0x4102,L"Chorus 3"},{0x4108,L"Chorus 4"},{0x4200,L"Celeste 1"},{0x4201,L"Celeste 2"},{0x4202,L"Celeste 3"},{0x4208,L"Celeste 4"},{0x4300,L"Flanger 1"},{0x4301,L"Flanger 2"},{0x4308,L"Flanger 3"}};
static const Type VT[]={{0x0000,L"Off"},{0x0500,L"Delay LCR"},{0x0600,L"Delay LR"},{0x0700,L"Echo"},{0x0800,L"Cross Delay"},{0x0900,L"Early Ref 1"},{0x0901,L"Early Ref 2"},{0x0A00,L"Gate Reverb"},{0x0B00,L"Reverse Gate"},{0x0100,L"Hall 1"},{0x0101,L"Hall 2"},{0x0200,L"Room 1"},{0x0201,L"Room 2"},{0x0202,L"Room 3"},{0x0300,L"Stage 1"},{0x0301,L"Stage 2"},{0x0400,L"Plate"},{0x1400,L"Karaoke 1"},{0x1401,L"Karaoke 2"},{0x1402,L"Karaoke 3"},{0x4100,L"Chorus 1"},{0x4101,L"Chorus 2"},{0x4102,L"Chorus 3"},{0x4108,L"Chorus 4"},{0x4200,L"Celeste 1"},{0x4201,L"Celeste 2"},{0x4202,L"Celeste 3"},{0x4208,L"Celeste 4"},{0x4300,L"Flanger 1"},{0x4301,L"Flanger 2"},{0x4308,L"Flanger 3"},{0x4400,L"Symphonic"},{0x4500,L"Rotary Speaker"},{0x4600,L"Tremolo"},{0x4700,L"Auto Pan"},{0x4800,L"Phaser 1"},{0x4808,L"Phaser 2"},{0x4900,L"Distortion"},{0x4A00,L"Overdrive"},{0x4B00,L"Amp Simulator"},{0x4C00,L"3-Band EQ"},{0x4D00,L"2-Band EQ"},{0x4E00,L"Auto Wah"}};
static const Type*const TAB[3]={RT,CT,VT};static const int TABN[3]={sizeof RT/sizeof*RT,sizeof CT/sizeof*CT,sizeof VT/sizeof*VT};
#define W 460
#define H 338
static HMODULE self;static HWND win;
static const wchar_t*nameOf(int t,int v){if(v){if(v>TABN[t])v=TABN[t];return TAB[t][v-1].name;}
 for(int i=0;i<TABN[t];i++)if(TAB[t][i].code==sh->base[t])return TAB[t][i].name;return L"custom";}
static void secs(int v,wchar_t*o){v=v>70?69:v-1;float s=v<48?.3f+.1f*v:v<58?5.5f+.5f*(v-48):v<68?11.f+(v-58):v==68?25.f:30.f;swprintf(o,40,L"%.1f s",s);}
// "Time 215 ms", "Drive 90" and so on; with a colon when the knob is at 0 or the effect has no such setting
static float lfoHz(int v){static const struct{int to;float st;}G[]={{64,.04206f},{76,.0841f},{88,.1682f},{100,.3365f},{112,.673f},{125,1.346f},{127,2.692f}};float f=0;for(int i=0,a=0;i<7;i++){int b=v<G[i].to?v:G[i].to;if(b>a)f+=(b-a)*G[i].st;a=G[i].to;}return f;}
static void detail(uint16_t code,int k,int v,wchar_t*o){Par p[4];int t=code>>8,lfo=t>=0x41;
 const wchar_t*n=k==K_TIME?(t>=0x41?L"Speed":t>=9&&t<=11?L"Pre-delay":t>=5&&t<=8?L"Time":L"Length"):k==K_FB?(t==0x4E?L"Resonance":L"Feedback"):k==K_DEPTH?(t>=0x49&&t<=0x4B?L"Drive":L"Depth"):k==K_TONE?L"Tone":L"Wet";
 if(!fxPar(code,k,1,p)){swprintf(o,120,L"%ls: not used",n);return;}if(!v){swprintf(o,120,L"%ls: default",n);return;}fxPar(code,k,v,p);
 if(k==K_TIME){if(t>=5&&t<=8)swprintf(o,120,L"Time %d ms",(t>=7&&v>71)?355:5*v);else if(lfo)swprintf(o,120,L"Speed %.2f Hz",lfoHz(v));else if(t>=9&&t<=11)swprintf(o,120,L"Pre-delay %d",p[0].v);else{wchar_t q[40];secs(v,q);swprintf(o,120,L"Length %ls",q);}}
 else swprintf(o,120,k==K_DEPTH?L"%ls %d":L"%ls %d%%",n,k==K_DEPTH?v:v*100/127);}
static void put(HDC d,HFONT f,COLORREF c,int x,int y,int w,UINT al,const wchar_t*s){RECT r={x,y,x+w,y+40};SelectObject(d,f);SetTextColor(d,c);DrawTextW(d,s,-1,&r,al|DT_SINGLELINE|DT_NOPREFIX|DT_END_ELLIPSIS);}
static void draw(HDC dc){HDC d=CreateCompatibleDC(dc);HBITMAP b=CreateCompatibleBitmap(dc,W,H),ob=SelectObject(d,b);
 RECT r={0,0,W,H};HBRUSH bg=CreateSolidBrush(RGB(38,46,54)),row=CreateSolidBrush(RGB(48,58,68)),bar=CreateSolidBrush(RGB(20,26,31)),fill=CreateSolidBrush(RGB(240,160,70));FillRect(d,&r,bg);SetBkMode(d,TRANSPARENT);
 HFONT big=CreateFontW(-21,0,0,0,600,0,0,0,DEFAULT_CHARSET,0,0,CLEARTYPE_QUALITY,0,L"Segoe UI"),sm=CreateFontW(-13,0,0,0,400,0,0,0,DEFAULT_CHARSET,0,0,CLEARTYPE_QUALITY,0,L"Segoe UI"),of=SelectObject(d,sm);
 COLORREF hi=RGB(245,247,249),lo=RGB(165,178,190);
 if(!sh){put(d,sm,hi,14,14,W-28,0,L"Could not open the link to the synth.");}else{
 static const wchar_t*const T[3]={L"Reverb",L"Chorus",L"Variation"};wchar_t s[120],q[40];
 for(int t=0;t<3;t++){int y=10+t*68;RECT k={10,y,W-10,y+60};FillRect(d,&k,row);int v=sh->val[t],lv=sh->val[4+t];
  put(d,sm,lo,20,y+6,90,0,T[t]);put(d,big,hi,110,y+2,210,0,nameOf(t,v));
  if(v)swprintf(s,120,L"knob %d",v>TABN[t]?TABN[t]:v);else swprintf(s,120,L"knob 0: from xg-setup.txt");put(d,sm,lo,110,y+34,210,0,s);
  if(!t){if(sh->val[3]){secs(sh->val[3],q);swprintf(s,120,L"time %ls",q);}else swprintf(s,120,L"time: default");put(d,sm,hi,W-140,y+34,120,DT_RIGHT,s);}
  if(t==2){swprintf(s,120,L"to reverb %d",sh->val[7]);put(d,sm,hi,W-140,y+34,120,DT_RIGHT,s);}
  swprintf(s,120,L"level %d",lv);put(d,sm,hi,W-140,y+6,120,DT_RIGHT,s);
  RECT m={W-140,y+27,W-20,y+32};FillRect(d,&m,bar);m.right=m.left+120*lv/127;FillRect(d,&m,fill);}
 {RECT k={10,210,W-10,280};FillRect(d,&k,row);int ins=sh->val[K_INS];uint16_t code=sh->val[2]?VTY[(sh->val[2]>TYN[2]?TYN[2]:sh->val[2])-1]:sh->base[2];
  put(d,sm,lo,20,216,90,0,L"Var. mode");if(ins)swprintf(s,120,L"Insert on part %d only",ins>16?16:ins);else swprintf(s,120,L"Send (each part's Variation send)");put(d,sm,ins?RGB(240,160,70):hi,110,216,330,0,s);
  static const int X[5]={20,166,312,20,166},Y[5]={236,236,236,257,257};for(int i=0;i<5;i++){detail(code,K_TIME+i,sh->val[K_TIME+i],s);put(d,sm,wcschr(s,L':')?lo:hi,X[i],Y[i],i%3==2?130:144,0,s);}}
 int n=sh->synths;put(d,sm,n>0?lo:RGB(255,170,120),14,H-46,W-28,0,n>0?L"Connected to the S-YXG50 (SysEx) channel.":L"No S-YXG50 (SysEx) channel found in this project.");
 put(d,sm,lo,14,H-26,W-28,0,L"Turn or automate the knobs on XG GLOBAL. Display only.");}
 BitBlt(dc,0,0,W,H,d,0,0,SRCCOPY);SelectObject(d,of);SelectObject(d,ob);DeleteObject(b);DeleteObject(big);DeleteObject(sm);DeleteObject(bg);DeleteObject(row);DeleteObject(bar);DeleteObject(fill);DeleteDC(d);}
static LRESULT CALLBACK proc(HWND h,UINT m,WPARAM a,LPARAM l){switch(m){case WM_ERASEBKGND:return 1;case WM_TIMER:InvalidateRect(h,0,0);return 0;
 case WM_PRINTCLIENT:draw((HDC)a);return 0;case WM_PAINT:{PAINTSTRUCT p;draw(BeginPaint(h,&p));EndPaint(h,&p);return 0;}}return DefWindowProcW(h,m,a,l);}
static void push(int i,int v){if(!sh)return;sh->val[i]=v;LONG w=sh->w;sh->ring[w&1023]=i<<8|v;MemoryBarrier();InterlockedIncrement(&sh->w);}
static intptr_t __cdecl disp(AEffect*e,int32_t op,int32_t i,intptr_t v,void*p,float f){static short rc[4]={0,0,H,W};static char st[33];
 switch(op){
 case effClose:if(win){DestroyWindow(win);win=0;}free(e);return 1;
 case effEvents:{Events*ev=p;for(int k=0;k<ev->num;k++){MidiEv*m=ev->ev[k];if(m->type==1&&(m->midi[0]&0xF0)==0xB0&&knobOf(m->midi[1]&127)>=0){int c=knobOf(m->midi[1]&127),x=m->midi[2]&127;if(sh&&sh->val[c]!=x)push(c,x);}}return 1;}
 case 13:*(short**)p=rc;return 1;
 case 14:{WNDCLASSW c={0};c.lpfnWndProc=proc;c.hInstance=self;c.lpszClassName=L"XGPanelWnd";c.hCursor=LoadCursorW(0,(LPCWSTR)IDC_ARROW);RegisterClassW(&c);
  if(win)DestroyWindow(win);win=CreateWindowW(L"XGPanelWnd",0,WS_CHILD|WS_VISIBLE,0,0,W,H,(HWND)p,0,self,0);if(win)SetTimer(win,1,60,0);return win!=0;}
 case 15:if(win){DestroyWindow(win);win=0;}return 1;
 // The settings are saved in the project, so the synth has them before the first note.
 case 23:memcpy(st,"XGP2",4);for(int k=0;k<NK;k++)st[4+k]=sh?sh->val[k]:KDEF[k];*(void**)p=st;return sizeof st;
 case 24:if(p&&v>=4+NK&&(!memcmp(p,"XGP1",4)||!memcmp(p,"XGP2",4)))for(int k=0;k<(((char*)p)[3]=='1'?8:NK);k++){int x=((uint8_t*)p)[4+k]&127;if(sh&&sh->val[k]!=x)push(k,x);}return 1;
 case 35:return 2;case 58:return 2400;
 case 45:case 48:strcpy(p,"XG Panel");return 1;case 47:strcpy(p,"XG tools");return 1;
 case 51:return p&&(!strcmp(p,"receiveVstEvents")||!strcmp(p,"receiveVstMidiEvent"))?1:0;}return 0;}
static void __cdecl run(AEffect*e,float**i,float**o,int32_t n){for(int c=0;c<2;c++)memset(o[c],0,n*sizeof(float));}
static void __cdecl nop(AEffect*e,int32_t i,float v){}static float __cdecl zero(AEffect*e,int32_t i){return 0;}
__declspec(dllexport) AEffect*__cdecl VSTPluginMain(HostCb cb){shOpen();for(int i=0;i<NK;i++)if(sh&&sh->val[i]!=KDEF[i])push(i,KDEF[i]);
 AEffect*e=calloc(1,sizeof*e);e->magic=0x56737450;e->dispatcher=disp;e->process=run;e->processReplacing=run;e->setP=nop;e->getP=zero;
 e->numPrograms=1;e->numOutputs=2;e->flags=0x131;e->ratio=1;e->uniqueID=0x5847506E;e->version=1;return e;}
BOOL WINAPI DllMain(HINSTANCE h,DWORD r,void*x){if(r==DLL_PROCESS_ATTACH){self=h;DisableThreadLibraryCalls(h);}else if(r==DLL_PROCESS_DETACH&&!x)UnregisterClassW(L"XGPanelWnd",h);return 1;}
