// The effect knobs of XG GLOBAL -> SysEx. Used by the live plugin AND the export tool, so both always agree.
#include <stdint.h>
#include <string.h>
#define NK 14
enum{K_REV,K_CHO,K_VAR,K_RTIME,K_RLEV,K_CLEV,K_VLEV,K_VREV,K_INS,K_TIME,K_FB,K_DEPTH,K_TONE,K_WET};
// CC20-27: reverb/chorus/variation type (0 = as in xg-setup.txt), reverb time, three levels, variation to reverb
// CC28: 0 = variation is a send, 1-16 = insert on that part. CC29,30,31,85,86: time/speed, feedback, depth/drive, tone, wet.
// For CC23 and CC29-86, 0 = the effect's own setting.
static const uint8_t KDEF[NK]={0,0,0,0,64,64,64,0,0,0,0,0,0,0};
static int knobOf(int cc){return cc>=20&&cc<=31?cc-20:cc==85?K_TONE:cc==86?K_WET:-1;}
static const uint16_t RTY[]={0x0000,0x0100,0x0101,0x0200,0x0201,0x0202,0x0300,0x0301,0x0400,0x1000,0x1100,0x1300};
static const uint16_t CTY[]={0x0000,0x4100,0x4101,0x4102,0x4108,0x4200,0x4201,0x4202,0x4208,0x4300,0x4301,0x4308};
static const uint16_t VTY[]={0x0000,0x0500,0x0600,0x0700,0x0800,0x0900,0x0901,0x0A00,0x0B00,0x0100,0x0101,0x0200,0x0201,0x0202,0x0300,0x0301,0x0400,0x1400,0x1401,0x1402,0x4100,0x4101,0x4102,0x4108,0x4200,0x4201,0x4202,0x4208,0x4300,0x4301,0x4308,0x4400,0x4500,0x4600,0x4700,0x4800,0x4808,0x4900,0x4A00,0x4B00,0x4C00,0x4D00,0x4E00};
static const uint16_t*const TY[3]={RTY,CTY,VTY};static const int TYN[3]={sizeof RTY/2,sizeof CTY/2,sizeof VTY/2};
static const uint8_t FXHEAD[6]={0xF0,0x43,0x10,0x4C,2,1};
typedef struct{uint8_t k[NK],con,part;uint16_t base[3];}Fx;
typedef void(*FxOut)(void*,int n,int a,int b,int c);   // n data bytes a,b,c after F0 43 10 4C 02 01
typedef struct{uint8_t a;uint16_t v;}Par;
static uint16_t fxCode(const Fx*f,int t){int v=f->k[t];return v?TY[t][(v>TYN[t]?TYN[t]:v)-1]:f->base[t];}
// Which parameters of a variation type a knob sets, and to what. Returns how many (0 = this type has no such setting).
static int fxPar(uint16_t code,int k,int v,Par*o){int t=code>>8,n=0;
 #define P(A,V) (o[n].a=(A),o[n].v=(V),n++)
 int delay=t>=5&&t<=8,early=t>=9&&t<=11,room=(t>=1&&t<=4)||t==0x10||t==0x11||t==0x13,lfo=(t>=0x41&&t<=0x48)||t==0x4E,dist=t>=0x49&&t<=0x4B;
 int damp=1+(v-1)*9/126,lpf=34+(v-1)*26/126,fb=64+(v>>1),ms=50*v,s=ms>3550?3550:ms;
 switch(k){
 case K_TIME:if(t==5){P(0x42,ms*2/3);P(0x44,ms/3);P(0x46,ms);P(0x48,ms);}else if(t==6){P(0x42,ms);P(0x44,ms);P(0x46,ms);P(0x48,ms);}
  else if(t==7){P(0x42,s);P(0x46,s);P(0x4C,s);P(0x4E,s);}else if(t==8){P(0x42,s);P(0x44,s);}
  else if(early)P(0x48,v>>1);else if(room)P(0x42,v>70?69:v-1);else if(lfo)P(0x42,v);break;
 case K_FB:if(t==5||t==6||early)P(0x4A,fb);else if(t==7){P(0x44,fb);P(0x48,fb);}else if(t==8||(t>=0x41&&t<=0x43))P(0x46,fb);else if(t==0x48)P(0x48,fb);else if(t==0x4E)P(0x48,10+v*110/127);break;
 case K_DEPTH:if(lfo)P(0x44,v);else if(dist)P(0x42,v);break;
 case K_TONE:if(t==5)P(0x4E,damp);else if(t==6)P(0x4C,damp);else if(t==7||t==8)P(0x4A,damp);else if(early)P(0x4E,lpf);else if(t==0x4B)P(0x46,lpf);else if(dist)P(0x48,lpf);else if(t==0x4E)P(0x46,v);break;
 case K_WET:if(t&&t!=0x46&&t!=0x47&&t!=0x4C&&t!=0x4D)P(0x54,v);break;}
 (void)delay;return n;
 #undef P
}
static void fxPut(const Fx*f,int k,FxOut out,void*c){Par p[4];int n=f->k[k]?fxPar(fxCode(f,2),k,f->k[k],p):0;for(int i=0;i<n;i++)out(c,3,p[i].a,p[i].v>>7,p[i].v&127);}
// A type change puts the type's own settings back, so the knobs that are in use are sent again after it.
static void fxType(const Fx*f,int t,FxOut out,void*c){uint16_t w=fxCode(f,t);out(c,3,t*0x20,w>>8,w&255);
 if(!t&&f->k[K_RTIME])out(c,2,0x02,f->k[K_RTIME]>70?69:f->k[K_RTIME]-1,0);if(t==2)for(int k=K_TIME;k<NK;k++)fxPut(f,k,out,c);}
static void fxIns(const Fx*f,FxOut out,void*c){int v=f->k[K_INS];if(v>16)v=16;out(c,2,0x5B,v?v-1:f->part,0);out(c,2,0x5A,v?0:f->con,0);}
static void fxTurn(Fx*f,int k,int v,FxOut out,void*c){static const uint8_t L[4]={0x0C,0x2C,0x56,0x58};if(f->k[k]==v)return;f->k[k]=v;
 if(k<3)fxType(f,k,out,c);else if(k==K_RTIME){if(v)out(c,2,0x02,v>70?69:v-1,0);else fxType(f,0,out,c);}
 else if(k<=K_VREV)out(c,2,L[k-4],v,0);else if(k==K_INS)fxIns(f,out,c);else if(v)fxPut(f,k,out,c);else fxType(f,2,out,c);}
static void fxClear(Fx*f){f->base[0]=0x0100;f->base[1]=0x4100;f->base[2]=0x0500;f->con=0;f->part=0x7F;}
static void fxRead(Fx*f,const uint8_t*d,int n){if(n<9||memcmp(d,FXHEAD,6))return;
 if(n==10)for(int t=0;t<3;t++)if(d[6]==t*0x20)f->base[t]=d[7]<<8|d[8];if(n==9&&d[6]==0x5A)f->con=d[7];if(n==9&&d[6]==0x5B)f->part=d[7];}
#define FXMAX 24   // most messages one knob move can make
