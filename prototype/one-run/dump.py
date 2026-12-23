# dump.py PROGRAM RECORDING [how many] : prints the last raw events of a recording
import struct,sys,subprocess
from read import tool
exe,rec=sys.argv[1:3]; k=int(sys.argv[3]) if len(sys.argv)>3 else 60
d=open(rec,'rb').read(4096); m,cap,n,base,th,argc=struct.unpack_from('<6Q',d); print('events',n,'threads',th,'argc',argc)
K='? LOAD STORE EDGE ENTER LEAVE ALLOC FREE PRINT COPY'.split(); f=open(rec,'rb'); f.seek(4096); d=f.read(24*min(n,cap))
ev=[struct.unpack_from('<3Q',d,24*i) for i in range(min(n,cap))]
pcs=sorted({(h&0xffffffffffff)-base-1 for h,_,_ in ev if h&0xffffffffffff})
r=subprocess.run([tool('llvm-symbolizer'),'--obj='+exe,'--output-style=GNU','--functions=linkage','--basenames','--no-inlines'],input='\n'.join(map(hex,pcs)),capture_output=True,text=True,timeout=20).stdout.split('\n')
loc={p:(r[2*i],r[2*i+1]) for i,p in enumerate(pcs)}
for h,a,v in ev[-k:]:
    pc=h&0xffffffffffff; print(K[h>>48&15].ljust(6),1<<(h>>52&7),*(loc[pc-base-1] if pc else ('-','-')),hex(a)[-6:],v if v<1<<32 else hex(v))
