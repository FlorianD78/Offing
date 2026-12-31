JEU=__import__("os").environ.get("JEU","..") # racine du dépôt
import pickle,json,math,shapely,gzip,re,numpy as np
from shapely.geometry import box,Polygon,Point
from shapely.ops import unary_union,nearest_points
OUT=JEU+'/public/plaisance/'; K2=111195**2*math.cos(math.radians(48))
src=open(JEU+'/public/index.html').read(); i=src.index('const SITE_ENC = { lorient: ')+len('const SITE_ENC = { lorient: '); L=[]
for e in json.loads(src[i:src.index(']]',i)+2]):
    a=o=0;p=[]
    for k in range(0,len(e),2): a+=e[k];o+=e[k+1];p.append((-4.1+o/1e5,47.2+a/1e5))
    L.append(Polygon(p).buffer(0))
L=unary_union(L); U=pickle.load(open('terre.pkl','rb')); b=box(-3.62,47.56,-3.24,47.84); B=box(-5.3,47.12,-1.5,48.94)
print('écart Lorient : ancien',round(L.intersection(b).area*K2/1e4),'ha, IGN',round(U.intersection(b).area*K2/1e4),'ha, différence',round(L.intersection(b).symmetric_difference(U.intersection(b)).area*K2/1e4))
G=[g for g in U.geoms if g.area*K2>=400]; R=[g for g in U.geoms if g.area*K2<400 and B.contains(g) and not (b.contains(g) and L.contains(g.representative_point()))]
V=unary_union([unary_union(G).difference(b),L.intersection(b)]).intersection(B); f=lambda g,k:shapely.transform(g,lambda a:a*[k,1])
V=f(V,.669); V=V.buffer(.00003,join_style=2).buffer(-.00003,join_style=2); V=shapely.simplify(V,10/111195,preserve_topology=True); V=f(V,1/.669).buffer(0)
O=[];st=.25
for i in range(-23,-5):
    for j in range(187,197):
        X=V.intersection(box(i*st,j*st,(i+1)*st,(j+1)*st))
        if X.is_empty: continue
        for g in (X.geoms if hasattr(X,'geoms') else [X]):
            if g.geom_type!='Polygon' or g.area*K2<160: continue
            g=Polygon(g.exterior,[r for r in g.interiors if Polygon(r).area*K2>2500])
            if g.interiors:
                xs=sorted({round(Polygon(r).representative_point().x,6) for r in g.interiors});w,s,e,n=g.bounds;c=[w]+xs+[e]
                for p,q in zip(c,c[1:]):
                    Y=g.intersection(box(p,s,q,n));O+=[z for z in (Y.geoms if hasattr(Y,'geoms') else [Y]) if z.geom_type=='Polygon' and z.area*K2>30]
            else: O.append(g)
enc=[]
for g in O:
    a=o=0;e=[]
    for x,y in list(g.exterior.coords)[:-1]:
        A=round((y-47.2)*1e5);N=round((x+4.1)*1e5)
        if e and A==a and N==o: continue
        e+=[A-a,N-o];a,o=A,N
    if len(e)>=6: enc.append(e)
R=sorted(((round((g.centroid.y-47.2)*1e5),round((g.centroid.x+4.1)*1e5),max(1,min(20,round(math.sqrt(g.area*K2/math.pi))))) for g in R)); r=[];a=o=0
for A,N,s in R: r+=[A-a,N-o,s];a,o=A,N
t=json.dumps({'cote':enc,'rochers':r},separators=(',',':')); open(OUT+'cote.json','w').write(t); print(len(enc),'polygones',sum(map(len,enc))//2,'points',len(R),'rochers',len(t)//1024,'Ko gz',len(gzip.compress(t.encode()))//1024)
W=unary_union([Polygon([(-4.1+x,47.2+y) for x,y in zip(np.cumsum(e[1::2])/1e5,np.cumsum(e[0::2])/1e5)]).buffer(0) for e in enc]); pickle.dump(W,open('cote_fine.pkl','wb'))
# pontons : eau libre d'au moins 2,5 m, reliée au large, au plus près de chaque port
C=math.cos(math.radians(48)); m=lambda g:shapely.transform(g,lambda a:a*[111195*C,111195]); T=m(W); i=src.index('const PORTS = ')+14; P=json.loads(src[i:src.index(']]',i)+2])
M=np.load('M.npy'); prof=lambda la,lo:float(M[int(round((la-47.05)/.001)),int(round((lo+5.45)/.0015))])
j=src.index('bretagne: [[',src.index('const SITE_ENC')); old=[]
for e in json.loads(src[j+10:src.index(']]',j)+2]): old.append(Polygon([(-4.1+x,47.2+y) for x,y in zip(np.cumsum(e[1::2])/1e5,np.cumsum(e[0::2])/1e5)]).buffer(0))
Told=m(unary_union(old)); out=[P[0]]
ref={'tudy':(47.6455,-3.4455),'palais':(47.3475,-3.1515),'trinite':(47.586,-3.023),'crouesty':(47.5425,-2.898),'vannes':(47.601,-2.86),'haliguen':(47.488,-3.0985),'glenan':(47.7205,-4.002),'concarneau':(47.869,-3.915),'benodet':(47.872,-4.11),'audierne':(48.007,-4.548),'sein':(48.0395,-4.848),'douarnenez':(48.099,-4.338),'camaret':(48.279,-4.593),'brest':(48.389,-4.433),'wrach':(48.5985,-4.562),'roscoff':(48.718,-3.963),'trebeurden':(48.77,-3.588),'perros':(48.805,-3.439),'brehat':(48.8395,-3.001),'stquay':(48.646,-2.817),'stmalo':(48.642,-2.026)}
for p in P[1:]:
    la,lo=ref[p[0]]; q0=Point(lo*111195*C,la*111195); z=q0.buffer(6000); sea=z.difference(T.intersection(z).buffer(48)); S=[g for g in (sea.geoms if hasattr(sea,'geoms') else [sea]) if g.intersects(z.exterior) and g.area>3e6]; best=None
    for d in range(0,2600,20):
        for a in range(0,360,15 if d<300 else 8):
            q=Point(q0.x+d*math.sin(math.radians(a)),q0.y+d*math.cos(math.radians(a)))
            if not any(s.contains(q) for s in S) or Told.distance(q)<30: continue
            A,N=q.y/111195,q.x/111195/C
            if prof(A,N)>-2.6: continue
            t_=T.distance(q)
            if t_>130: continue
            best=(d,q,t_); break
        if best: break
        if d==0: continue
    if not best: print(p[0],'AUCUN'); out.append(p); continue
    d,q,t_=best; n=nearest_points(T.boundary.intersection(q.buffer(400)),q)[0]; h=round(math.degrees(math.atan2(q.x-n.x,q.y-n.y)))%360; A,N=q.y/111195,q.x/111195/C
    out.append([p[0],p[1],round(A,5),round(N,5),h]); print(p[0],'à',d,'m du port, côte',round(t_),'m, fond',round(prof(A,N),1),'m, cap',h,'| ancien écart',round(math.hypot((A-p[2])*111195,(N-p[3])*111195*C)),'m')
json.dump(out,open('ports2.json','w'),ensure_ascii=False,separators=(',',':'))
