"""Bâtiments IGN (BD TOPO) autour de chaque ponton : rectangle, orientation, hauteur → public/plaisance/bati/<port>.json"""
JEU=__import__("os").environ.get("JEU","..") # racine du dépôt
import json,math,os,shapely,gzip
from shapely.geometry import shape
from dl import wfs
OUT=JEU+'/public/plaisance/bati/'; os.makedirs(OUT,exist_ok=True); os.makedirs('bat',exist_ok=True); tot=0
for id,_,la,lo,h in json.load(open('ports2.json')):
    if id=='kernevel': continue
    r=1300; d=r/111195; e=d/math.cos(math.radians(la)); F=wfs('BDTOPO_V3:batiment',(la-d,lo-e,la+d,lo+e),f'bat/{id}.json','geometrie,hauteur,nature'); C=math.cos(math.radians(la)); B=[]
    for f in F:
        g=shape(f['geometry']); g=shapely.transform(shapely.force_2d(g),lambda a:(a-[lo,la])*[111195*C,111195])
        for p in getattr(g,'geoms',[g]):
            if p.area<18: continue
            q=p.minimum_rotated_rectangle
            if q.geom_type!='Polygon': continue
            c=list(q.exterior.coords); a,b=(c[1][0]-c[0][0],c[1][1]-c[0][1]),(c[2][0]-c[1][0],c[2][1]-c[1][1]); l,w=math.hypot(*a),math.hypot(*b)
            if l<w: a,l,w=b,w,l
            k=min(1,p.area/(l*w)) # emprise en L ou en U : rectangle de même surface
            x,y=q.centroid.coords[0]; H=f['properties']['hauteur'] or 5
            if math.hypot(x,y)<r: B.append((math.hypot(x,y),[round(x),round(y),round(l*10),round(w*10*k),round(math.degrees(math.atan2(a[1],a[0])))%180,round(H*10),1 if 'glise' in (f['properties']['nature'] or '') or 'Chapelle' in (f['properties']['nature'] or '') else 0]))
    B.sort(key=lambda b:b[0]-(400 if b[1][6] else 0)-min(300,b[1][2]*b[1][3]/100*.3)); B=[b[1] for b in B[:1500]]; t=json.dumps([v for b in B for v in b],separators=(',',':')); open(OUT+id+'.json','w').write(t); tot+=len(gzip.compress(t.encode())); print(id,len(F),'→',len(B),'églises',sum(b[6] for b in B),len(t)//1024,'Ko')
print('total gz',tot//1024,'Ko')
import pickle; O,P=pickle.load(open('bal.pkl','rb'))
import re
nom=lambda n:re.sub(r'\s+',' ',re.sub(r'^N(?:o|°)\s*(?=\d)','N° ',n.replace(', rear',' (postérieur)').replace(', Rear',' (postérieur)').replace(', front',' (antérieur)').replace(', Front',' (antérieur)'))).strip()
j=json.dumps({'b':[[t,k,round(y,5),round(x,5),nom(n)]+([f] if f else []) for t,k,y,x,n,f in O],'p':[[round(y,5),round(x,5),round(h),f,nom(n.title() if n.isupper() else n),round(v)] for y,x,h,f,n,v in P]},separators=(',',':'),ensure_ascii=False); open(JEU+'/public/plaisance/balises.json','w').write(j); print('balises',len(O),len(j)//1024,'Ko gz',len(gzip.compress(j.encode()))//1024)
