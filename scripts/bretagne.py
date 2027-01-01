#!/usr/bin/env python3
"""Côtes bretonnes du mode Plaisance : contours des communes → trait de côte compact, et position des pontons de départ.

Source : communes des départements 22, 29, 35, 44, 56, https://github.com/gregoiredavid/france-geojson (IGN, Admin Express 2018, Licence Ouverte).
Les enregistrer dans le dossier courant (56-morbihan.json, 29-finistere.json, 22-cotes-d-armor.json, 35-ille-et-vilaine.json, 44.json), puis :
    python3 scripts/bretagne.py public/index.html
Sorties : bzh_enc.json (à placer dans SITE_ENC.bretagne) et ports.json (PORTS). Pour le jeu seulement : ne pas utiliser pour naviguer.
"""
import sys
import json,shapely,pickle
from shapely.geometry import shape,box,Polygon,MultiPolygon
from shapely.ops import unary_union
U=unary_union([shape(x['geometry']).buffer(0) for f in ('56-morbihan','29-finistere','22-cotes-d-armor','35-ille-et-vilaine','44') if __import__('os').path.exists(f+'.json') for x in json.load(open(f+'.json'))['features']])
src=open(sys.argv[1]).read(); i=src.index('const SITE_ENC = { lorient: ')+len('const SITE_ENC = { lorient: '); d=0; j=i
while True:
    d+= (src[j]=='[') - (src[j]==']'); j+=1
    if d==0: break
E=json.loads(src[i:j]); L=[]
for e in E:
    a=o=0; p=[]
    for k in range(0,len(e),2): a+=e[k]; o+=e[k+1]; p.append((-4.1+o/1e5,47.2+a/1e5))
    L.append(Polygon(p).buffer(0))
L=unary_union(L); print('lorient',L.bounds,shapely.get_num_coordinates(L))
B=box(-5.35,47.1,-1.45,48.95); U=U.intersection(B)
U=U.buffer(0.0004).buffer(-0.0004) # joints
pickle.dump((U,L),open('u.pkl','wb')); G=[g for g in U.geoms]; print(len(G),shapely.get_num_coordinates(U), 'trous',sum(len(g.interiors) for g in G))

# ----- découpe en cases de 0,5° et codage
import pickle,shapely,json
from shapely.geometry import box,Polygon
from shapely.ops import unary_union
U,L=pickle.load(open('u.pkl','rb')); b=box(-3.62,47.56,-3.24,47.84)
U=unary_union([U.difference(b),L.intersection(b)]); U=U.buffer(0.00015,join_style=2).buffer(-0.00015,join_style=2)
U=U.intersection(box(-5.3,47.12,-1.5,48.94)); U=shapely.simplify(U,0.00010,preserve_topology=True)
# découpe en tuiles de 0,5° : polygones plus petits, tests plus rapides, raccords exacts
G=[]
import math
for i in range(-11,-2):
    for j in range(94,98):
        t=box(i*0.5,j*0.5,(i+1)*0.5,(j+1)*0.5); X=U.intersection(t)
        if X.is_empty: continue
        for g in (X.geoms if hasattr(X,'geoms') else [X]):
            if g.geom_type!='Polygon' or g.area<2e-8: continue
            if g.interiors: # trou relié par une coupe verticale
                for r in g.interiors:
                    if Polygon(r).area<4e-7: g=Polygon(g.exterior,[q for q in g.interiors if q is not r])
            if g.interiors:
                xs=sorted({round(Polygon(r).representative_point().x,6) for r in g.interiors}); w0,s0,e0,n0=g.bounds; cuts=[w0]+xs+[e0]
                for a,c in zip(cuts,cuts[1:]):
                    Y=g.intersection(box(a,s0,c,n0)); G+= [q for q in (Y.geoms if hasattr(Y,'geoms') else [Y]) if q.geom_type=='Polygon' and q.area>2e-8]
            else: G.append(g)
print(len(G),'polygones',sum(len(g.exterior.coords) for g in G),'points, trous',sum(len(g.interiors) for g in G))
out=[]
for g in G:
    a=o=0; e=[]
    for x,y in list(g.exterior.coords)[:-1]:
        A=round((y-47.2)*1e5); O=round((x+4.1)*1e5)
        if e and A==a and O==o: continue
        e+=[A-a,O-o]; a,o=A,O
    if len(e)>=6: out.append(e)
s=json.dumps(out,separators=(',',':')); open('bzh_enc.json','w').write(s); import gzip; print(len(s)//1024,'Ko, gz',len(gzip.compress(s.encode()))//1024)

# ----- pontons : eau libre reliée au large la plus proche de chaque port
import json,math,shapely
from shapely.geometry import Polygon,Point,box
from shapely.ops import unary_union,nearest_points
from shapely.affinity import scale
K=math.cos(math.radians(48)); E=json.load(open('bzh_enc.json')); G=[]
for e in E:
    a=o=0;p=[]
    for k in range(0,len(e),2): a+=e[k];o+=e[k+1];p.append(((-4.1+o/1e5)*111195*K,(47.2+a/1e5)*111195))
    G.append(Polygon(p).buffer(0))
U=unary_union(G); c=lambda la,lo:Point(lo*111195*K,la*111195)
sea=box(-5.6*111195*K,47.0*111195,-1.75*111195*K,49.0*111195).difference(U.buffer(55)); S=max(sea.geoms,key=lambda g:g.area).buffer(-5)
P=[('kernevel','Lorient · Kernével','Lorient · Kernével',47.7186,-3.3665),('tudy','Groix · Port-Tudy','Groix · Port-Tudy',47.6455,-3.4455),('palais','Belle-Île · Le Palais','Belle-Île · Le Palais',47.3475,-3.1515),('trinite','La Trinité-sur-Mer','',47.5860,-3.0230),('crouesty','Port du Crouesty','',47.5425,-2.8980),('vannes','Golfe du Morbihan · Port-Blanc','',47.6010,-2.8600),('haliguen','Quiberon · Port Haliguen','',47.4880,-3.0985),('glenan','Les Glénan · Saint-Nicolas','',47.7205,-4.0020),('concarneau','Concarneau','',47.8690,-3.9150),('benodet','Bénodet · Sainte-Marine','',47.8720,-4.1100),('audierne','Audierne · Sainte-Evette','',48.0070,-4.5480),('sein','Île de Sein','',48.0395,-4.8480),('douarnenez','Douarnenez · Tréboul','',48.0990,-4.3380),('camaret','Camaret-sur-Mer','',48.2790,-4.5930),('brest','Brest · Moulin Blanc','',48.3890,-4.4330),('wrach','L’Aber Wrac’h','',48.5985,-4.5620),('roscoff','Roscoff · Bloscon','',48.7180,-3.9630),('trebeurden','Trébeurden','',48.7700,-3.5880),('perros','Perros-Guirec','',48.8050,-3.4390),('brehat','Île de Bréhat · Port-Clos','',48.8395,-3.0010),('stquay','Saint-Quay-Portrieux','',48.6460,-2.8170),('stmalo','Saint-Malo · Les Sablons','',48.6420,-2.0260)]
out=[]
for i,n,_,la,lo in P:
    p=c(la,lo); q=nearest_points(S,p)[0]; b=nearest_points(U.boundary,q)[0]; d=q.distance(p); hd=math.degrees(math.atan2(q.x-b.x,q.y-b.y))%360
    if q.distance(b)>80:
        r=q.distance(b); w=Point(b.x+(q.x-b.x)/r*78,b.y+(q.y-b.y)/r*78); q=w if S.contains(w) else q
    b2=nearest_points(U.boundary,q)[0]; hd=math.degrees(math.atan2(q.x-b2.x,q.y-b2.y))%360
    out.append([i,n,round(q.y/111195,5),round(q.x/111195/K,5),round(hd)]); print(n,'décalage',round(d),'m, côte à',round(q.distance(b)),'m, cap',round(hd))
json.dump(out,open('ports.json','w'),ensure_ascii=False)
