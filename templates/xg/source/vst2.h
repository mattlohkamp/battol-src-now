#include <windows.h>
#include <stdint.h>
typedef struct AEffect AEffect;
typedef intptr_t (__cdecl *HostCb)(AEffect*,int32_t,int32_t,intptr_t,void*,float);
typedef intptr_t (__cdecl *DispFn)(AEffect*,int32_t,int32_t,intptr_t,void*,float);
typedef void (__cdecl *ProcFn)(AEffect*,float**,float**,int32_t);
struct AEffect{int32_t magic;DispFn dispatcher;ProcFn process;void*setP;void*getP;
 int32_t numPrograms,numParams,numInputs,numOutputs,flags;intptr_t r1,r2;int32_t delay,rq,oq;float ratio;
 void*object;void*user;int32_t uniqueID,version;ProcFn processReplacing;void*processDouble;char future[56];};
typedef struct{int32_t type,byteSize,delta,flags,noteLen,noteOff;uint8_t midi[4];uint8_t tail[4];}MidiEv;
typedef struct{int32_t type,byteSize,delta,flags,dumpBytes;intptr_t r1;uint8_t*dump;intptr_t r2;}SysexEv;
typedef struct{int32_t num;intptr_t res;void*ev[256];}Events;
typedef struct{double samplePos,sampleRate,nano,ppq,tempo,bar,cs,ce;int32_t num,den,so,sf,clk,flags;}TimeInfo;
enum{effOpen=0,effClose=1,effSetSR=10,effSetBS=11,effMains=12,effEvents=25};
