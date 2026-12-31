# altitudes IGN (RGE ALTI) au pas de 0,001° × 0,0015°, nœuds de grille : lat 47.05→49.05, lon -5.45→-1.40
import numpy as np,urllib.request,concurrent.futures as cf,time,os
La0,Lo0,dA,dO=47.05,-5.45,.001,.0015; NY,NX=2001,2701; C=500
def get(a):
    j,i=a; h=min(C,NY-j); w=min(C,NX-i); la=La0+(j-.5)*dA; lo=Lo0+(i-.5)*dO
    u=f"https://data.geopf.fr/wms-r?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=ELEVATION.ELEVATIONGRIDCOVERAGE.HIGHRES&STYLES=&CRS=EPSG:4326&BBOX={la:.6f},{lo:.6f},{la+h*dA:.6f},{lo+w*dO:.6f}&WIDTH={w}&HEIGHT={h}&FORMAT=image/x-bil;bits=32"
    for k in range(5):
        try:
            b=urllib.request.urlopen(u,timeout=90).read(); z=np.frombuffer(b,'<f4').reshape(h,w)[::-1]; return j,i,z
        except Exception as e: err=e; time.sleep(2+3*k)
    print('échec',a,err); return j,i,np.full((h,w),-99999,'f4')
Z=np.zeros((NY,NX),'f4')
with cf.ThreadPoolExecutor(4) as p:
    for j,i,z in p.map(get,[(j,i) for j in range(0,NY,C) for i in range(0,NX,C)]): Z[j:j+z.shape[0],i:i+z.shape[1]]=z
np.save('alti.npy',Z); print(Z.shape,(Z<-9000).mean(),Z[Z>-9000].min(),Z.max())
