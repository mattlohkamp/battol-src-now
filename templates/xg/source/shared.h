// Shared by the XG Panel and the synth shim, which FL may run in separate processes.
#include "vst2.h"
#include "fx.h"
#define XGMAGIC 0x32475850
typedef struct{volatile LONG magic,w,synths;volatile uint8_t val[NK];volatile uint16_t base[3];volatile uint16_t ring[1024];}Shared;
static HANDLE shMap;static Shared*sh;
static void shOpen(void){if(sh)return;shMap=CreateFileMappingW(INVALID_HANDLE_VALUE,0,PAGE_READWRITE,0,sizeof(Shared),L"Local\\XGPanelLink2");
 if(!shMap)return;sh=MapViewOfFile(shMap,FILE_MAP_ALL_ACCESS,0,0,sizeof(Shared));
 if(sh&&InterlockedCompareExchange(&sh->magic,XGMAGIC,0)==0){for(int i=0;i<NK;i++)sh->val[i]=KDEF[i];sh->base[0]=0x0100;sh->base[1]=0x4100;sh->base[2]=0x0500;}}
