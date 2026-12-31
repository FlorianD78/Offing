"""Relief et fonds de Bretagne : altitudes IGN (RGE ALTI) + profondeurs Shom (MNT façade Atlantique 100 m, Morbihan 20 m), niveau moyen de la mer = 0."""
JEU=__import__("os").environ.get("JEU","..") # racine du dépôt
import numpy as np,pickle,shapely,netCDF4,glob,os
from PIL import Image,ImageDraw
OUT=JEU+'/public/plaisance/sol/'
U=pickle.load(open('terre.pkl','rb'))
def masque(La0,Lo0,dA,dO,NY,NX):
    im=Image.new('1',(NX,NY)); d=ImageDraw.Draw(im); B=shapely.box(Lo0,La0,Lo0+dO*NX,La0+dA*NY)
    for g in shapely.intersection(np.array(U.geoms),B):
        for p in (g.geoms if hasattr(g,'geoms') else [g]):
            if p.geom_type=='Polygon' and p.area>0: d.polygon([((x-Lo0)/dO,(y-La0)/dA) for x,y in p.exterior.coords],fill=1)
    return np.array(im)
K=511/np.log(101)
def code(h): # 10 bits, 512 = niveau moyen ; pas de 4 cm près de 0, 1 m à 100 m
    return np.clip(np.round(512+np.sign(h)*K*np.log1p(np.abs(h)/4)),1,1023).astype(np.uint16)
def ecrit(M,nom):
    c=code(M); a=np.zeros(c.shape+(3,),np.uint8); a[...,0]=c>>2; a[...,1]=(c&3)*85; Image.fromarray(a[::-1]).save(OUT+nom+'.webp',lossless=True,quality=100,method=6); return os.path.getsize(OUT+nom+'.webp')
if __name__=='__main__':
    for f in glob.glob(OUT+'*'): os.remove(f)
    A=np.load('alti.npy'); F=np.load('fond.npy'); La0,Lo0,dA,dO=47.05,-5.45,.001,.0015; T=masque(La0,Lo0,dA,dO,*A.shape); A=np.where(A<-60,np.nan,A); print('terre',T.mean())
    M=np.where(T,np.where(np.isnan(A),np.where(np.isnan(F),3,np.maximum(F,.8)),np.maximum(A,.8)),np.where(np.isnan(F),np.where(np.isnan(A),np.nan,np.minimum(A,2)),F))
    from scipy import ndimage
    i=ndimage.distance_transform_edt(np.isnan(M),return_distances=False,return_indices=True); M=M[tuple(i)]; np.save('M.npy',M)
    t=0
    for j in range(0,4):
        for k in range(0,8): # cases de 0,5° × 0,5025° (500 × 335 mailles), une maille de recouvrement
            y0=j*500; x0=k*335; b=M[y0:y0+501,x0:x0+336]
            if b.shape!=(501,336): q=np.full((501,336),b[-1,-1]); q[:b.shape[0],:b.shape[1]]=b; b=q
            t+=ecrit(b,f'{j}_{k}')
    print('100 m :',t//1024,'Ko')
    d=netCDF4.Dataset(glob.glob('shom/morb/**/*.grd',recursive=True)[0]); x=d['x'][:];y=d['y'][:];z=np.ma.filled(d['z'][:],np.nan); print('20 m',z.shape,np.nanmin(z),np.nanmax(z))
    # Morbihan : pas de 0,0004° × 0,0006° (≈ 45 m), cases de 0,1° × 0,15° (250 × 250 mailles)
    s=0;n=0
    for j in range(0,5):
        for k in range(0,6):
            la=47.2+j*.1; lo=-3.33+k*.15; ys=np.round((la+np.arange(251)*.0004-y[0])/(y[1]-y[0])).astype(int); xs=np.round((lo+np.arange(251)*.0006-x[0])/(x[1]-x[0])).astype(int)
            ok=(ys[:,None]<z.shape[0])&(xs[None]<z.shape[1])&(xs[None]>=0); b=np.where(ok,z[np.clip(ys,0,z.shape[0]-1)][:,np.clip(xs,0,z.shape[1]-1)],np.nan)
            LA=np.clip(np.round((la+np.arange(251)*.0004-La0)/dA).astype(int),0,2000);LO=np.clip(np.round((lo+np.arange(251)*.0006-Lo0)/dO).astype(int),0,2700); g=M[LA][:,LO]; m=masque(la,lo,.0004,.0006,251,251)
            if np.isnan(b).mean()>.97: continue
            b=np.where(np.isnan(b)|m.astype(bool)&(b<.8),g,b); s+=ecrit(b,f'm{j}_{k}'); n+=1
    print('45 m :',n,'cases',s//1024,'Ko')
