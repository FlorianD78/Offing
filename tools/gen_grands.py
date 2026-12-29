"""Modèles 3D de l'IMOCA et de l'Ocean Fifty (coque, pont, rouf, cockpit) : python3 tools/gen_grands.py  ->  public/models/{imoca,o50}-{hi,lo}.json
IMOCA : étrave haute et fine, pont bombé, rouf vitré, cockpit fermé avec siège de veille central (règle de classe 2028 : 18,28 x 5,85 m, 1,12 m de large
à 1 m de l'étrave, franc-bord 1,55 m devant et 1,05 m derrière). Ocean Fifty : flotteurs fins à l'arrière ouvert, bras en X, cabane fermée avec volant
(règles 2026 : 15,24 x 15,24 m, flotteurs de 10 m3 au moins).
Repère du jeu, en mètres : x tribord, y haut (flottaison = 0), z vers l'arrière. Mât, gréement, bôme, quille et foils de l'IMOCA viennent du modèle
d'origine et ne sont pas redessinés (tools/imoca-greement-{hi,lo}.json) ; les foils servent aussi à la Rafale 30.
Groupes : static (coque, pont, rouf), cabine (aménagement, bateau du joueur), siege, maniv et volant (pièces mobiles, repère de leur pivot), flot (un
flotteur, repère de son axe), bras (bras et bâches), filet (trampolines)."""
import sys,os,json,base64,struct,numpy as np
ICI=os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0,ICI)
import gen_ponts as G
from gen_ponts import Mesh,interp,sm,nb,A
SORTIE=os.path.join(ICI,'..','public','models')
# couleurs (sRGB) des petites pièces, cuites dans les sommets : un seul appel de dessin pour tout l'aménagement
TEINTE=dict(Coach_White='#eef0f0',Carbon='#1b2126',Noir='#0e1215',Tissu='#343d46',Orange='#e8722a',Antiderapant='#59636b',Cockpit_Floor='#8a9399',Steel='#c4ccd1',Steel_Dark='#30373d',Light_Red='#d22222',Rouge='#d8433c',
  Hatch_Grey='#a9b0b6',Solar_Panel='#121e44',Window_Tint='#12161c',Bottom_Teal='#1f2328',Deck_Grip='#878b90',Flanc='#2c343b',Bout_orange='#f07a28',Bout_bleu='#2c6fd6',Bout_rouge='#d6333a',Bout_vert='#2f9e58',Bout_jaune='#efc636',Bout_blanc='#e9edee')
def lin(h): c=A([int(h[i:i+2],16)/255 for i in(1,3,5)]); return np.where(c<=.04045,c/12.92,((c+.055)/1.055)**2.4)
class Coque:
    """coque à bouchain + pont : B(t) demi-largeur, ys livet, yb quille, yc bouchain, fx largeur du bouchain / B, cam(t), forme(u) du bouge"""
    def __init__(s,L,z0,B,ys,yb,yc,fx,cam,forme,bev=(.05,.10),n=2.4,x0=0,wl=.05): s.L,s.z0,s.B,s.n,s.bev,s.x0,s.wl=L,z0,B,n,bev,x0,wl; s.ys,s.yb,s.yc,s.fx,s.cam=map(interp,(ys,yb,yc,fx,cam)); s.f=forme
    def z(s,t): return s.z0+t*s.L
    def xe(s,t): return max(float(s.B(t))-s.bev[0]*float(sm(0,.05,t)),0.)
    def yd(s,t,x): e=max(s.xe(t),1e-4); return float(s.ys(t))+float(s.cam(t))*float(s.f(min(abs(x)/e,1.)))
    def sec(s,t): B=float(s.B(t)); return B,float(s.ys(t)),float(s.yb(t)),float(s.yc(t)),B*float(s.fx(t))
    def pts(s,t,k=None,j=None):
        k=k or nb(12,5); j=j or nb(7,3)
        B,ys,yb,yc,xc=s.sec(t); z=s.z(t); wl=s.wl; n=s.n; sw=0 if yb>=wl else min(1,((wl-yb)/(yc-yb))**(1/n)); f=lambda q:[xc*q,yb+(yc-yb)*q**n,z]; bh=s.bev[1]*float(sm(0,.04,t))
        return [f(q) for q in np.linspace(0,sw,k)],[f(q) for q in np.linspace(sw,1,k)],[[xc+(B-xc)*np.sin(q*np.pi/2)**.9,yc+(ys-bh-yc)*q,z] for q in np.linspace(0,1,j)],[[B,ys-bh,z],[s.xe(t),ys,z]]
    def volume(s):
        T=np.linspace(0,1,120); a=[]
        for t in T:
            b1,b2,sd,bv=s.pts(t); P=A(b1+b2+sd+bv)[:,:2]; P=np.vstack([P,[[x,s.yd(t,x)] for x in np.linspace(s.xe(t),0,12)]]); x,y=P[:,0],P[:,1]; a.append(abs(np.dot(x,np.roll(y,-1))-np.dot(y,np.roll(x,-1))))
        return np.trapezoid(a,T*s.L)
def coque(M,C,tc=None,cw=None,cd=0,deck='Deck_Grip',nose=True,bevm='acc',ns=52,ferme=True):
    st=np.concatenate([np.linspace(0,1,nb(16,8))**2*.12,np.linspace(.12,1,nb(ns,20))[1:]]); 
    if tc: st=np.unique(np.concatenate([st[abs(st-tc)>.005],[tc]]+[getattr(C,'sts',[])]))
    m0=Mesh(); b,tb,sd,bv=zip(*[C.pts(t) for t in st]); m0.grid('Bottom_Teal',b,(.05,-1,0)); m0.grid('hull',tb,(.3,-1,0)); m0.grid('hull',sd,(1,.05,0)); m0.grid(bevm,bv,(1,.6,0))
    row=lambda t,i:[[x,C.yd(t,x),C.z(t)] for x in (np.linspace(i,C.xe(t),nb(21,8)) if i<C.xe(t) else np.full(nb(21,8),C.xe(t)))]
    fw=st if not tc else st[st<=tc+1e-9]; m0.grid(deck,[row(t,0) for t in fw],(0,1,0))
    fl=None
    if tc:
        af=st[st>=tc-1e-9]; m0.grid(deck,[row(t,cw) for t in af],(0,1,0)); y0=float(C.ys(tc))-cd; fl=getattr(C,'flf',None) or (lambda t:y0-.05*(t-tc)/(1-tc)); mur=getattr(C,'mur','Coach_White'); r=.07; W=[];F=[]
        for t in af: z=C.z(t); y=C.yd(t,cw); W.append([[cw,y,z],[cw-.03,y-.03,z],[cw-.05,y-r,z],[cw-.12,fl(t)+r,z],[cw-.15,fl(t)+.02,z],[cw-.19,fl(t),z]]); F.append([[q*(cw-.19),fl(t),z] for q in(0,.5,1)])
        m0.grid(mur,W,(-1,.4,0)); m0.grid('Cockpit_Floor',F,(0,1,0)); z=C.z(tc); m0.poly(mur,[[0,fl(tc),z],[cw-.12,fl(tc),z],[cw,C.yd(tc,cw),z],[cw/2,C.yd(tc,cw/2),z],[0,C.yd(tc,0),z]],(0,0,1))
    # tableau : colonnes verticales entre la carène et le pont (forme concave au droit du cockpit)
    B,ys,yb,yc,xc=C.sec(1.); z=C.z(1.); low=A([[xc*q,yb+(yc-yb)*q**C.n] for q in np.linspace(0,1,24)]+[p[:2] for p in C.pts(1.,j=16)[2][1:]]); xe=C.xe(1.)
    bas=lambda x: float(np.interp(x,low[:,0],low[:,1]))
    def haut(x):
        if x>=xe: return ys-C.bev[1]*(x-xe)/max(B-xe,1e-6)
        if tc and x<cw: return fl(1.) if x<=cw-.19 else fl(1.)+(C.yd(1.,cw)-fl(1.))*np.interp(x,[cw-.19,cw-.12,cw-.05,cw],[0,.06,.90,1])
        return C.yd(1.,x)
    xs=np.unique(np.concatenate([np.linspace(0,xe,nb(16,7)),[xe,B]]+([[cw-.19,cw-.12,cw-.05,cw]] if tc else [])))
    if ferme: m0.grid('hull',[[[x,min(bas(x),haut(x))*(1-v)+haut(x)*v,z] for v in(0,.5,1)] for x in xs],(0,0,1))
    k=getattr(C,'rake',0)
    if k:
        for q in m0.p.values():
            for v,f in q: v[:,2]+=k*(v[:,1]-float(C.yb(0)))*np.clip(1-(v[:,2]-C.z0)/(.16*C.L),0,1)**2
    for (mt,g),L in m0.p.items():
        for v,f in L: M.add(mt,v+[C.x0,0,0],f)
    return fl
def filieres(M,C,ts,h,r=.014,av=True):
    top=[]
    for t in ts: x=C.xe(t)-.06; y=C.yd(t,x); M.tube('Steel',[[x,y,C.z(t)],[x-.02,y+h,C.z(t)]],r,6 if G.Q>.7 else 3); top.append([x-.02,y+h,C.z(t)])
    for q in((1,.52) if G.Q>.7 else (1,)): M.tube('Steel',[[p[0]+.02*(1-q),p[1]-h*(1-q),p[2]] for p in top],.005,4)
def lame(M,mat,pts,ch,ep,both=True,k=17):
    """aile : pts [(centre, corde, épaisseur)] section en y-z, envergure x"""
    R=[]
    for (c,co,e) in pts:
        c=A(c,float); w=np.linspace(0,2*np.pi,k); R.append([[c[0],c[1]+e*.5*np.sin(q)*(1-.35*np.cos(q))*(1.15 if np.sin(q)>0 else .85),c[2]-co*.5*np.cos(q)] for q in w])
    M.grid(mat,R,None,both)
BOUTS=['Bout_orange','Bout_bleu','Bout_rouge','Bout_vert','Bout_jaune','Bout_blanc']
class Rouf:
    """rouf vitré : stations (t, base, haut, hauteur) ; panneaux ajourés en long (t) et en travers"""
    def __init__(s,C,st,crown,rnd,n=46,bords=()):
        n=nb(n,14)
        s.C,s.st,s.crown,s.rnd=C,st,crown,rnd; s.f=[interp([(q[0],q[i]) for q in st]) for i in(1,2,3)]; s.t0,s.t1=st[0][0],st[-1][0]
        cass=np.unique([q[0] for q in st]+list(bords)); T=np.linspace(s.t0,s.t1,n); s.T=np.unique(np.concatenate([[q for q in T if min(abs(cass-q))>.0035],cass]))
    def P(s,t):
        wb,wt,h=[float(q(t)) for q in s.f]; yt=s.C.yd(t,0)+h; return wb,wt,yt-s.crown*min(1,h/.25),yt,s.C.yd(t,wb)-.012
    def haut(s,t,u): wb,wt,ye,yt,y0=s.P(t); r=min(s.rnd,(yt-y0)*.3); w=max(wt-r,1e-3); return [w*u,yt-(yt-ye)*(w*u/max(wt,1e-3))**2,s.C.z(t)]
    def flanc(s,t,v):
        wb,wt,ye,yt,y0=s.P(t); r=min(s.rnd,(yt-y0)*.3); a=A(s.haut(t,1.)[:2]); e=A([wb,y0]); d=e-A([wt,ye]); d/=np.linalg.norm(d); b=A([wt,ye])+d*r; k=.16
        if v<k: q=v/k; c=A([wt,ye]); p=a*(1-q)**2+2*c*q*(1-q)+b*q*q
        else: p=b+(e-b)*(v-k)/(1-k)
        return [p[0],p[1],s.C.z(t)]
    def peau(s,M,mat,fn,J,vit,ref,verre='Window_Tint',cadre='Carbon',r=.012):
        """vit : (ta,tb,ja,jb)"""
        J=np.unique(np.round(np.concatenate([J]+[[w[2],w[3]] for w in vit]),5)); T=s.T; V=A([[fn(t,j) for j in J] for t in T],float); n=len(J); F=[];V2=[]; nu=getattr(s,'nu',None)
        for i in range(len(T)-1):
            for k in range(n-1):
                tm,jm=(T[i]+T[i+1])/2,(J[k]+J[k+1])/2; o=i*n+k; f=[[o,o+1,o+n+1],[o,o+n+1,o+n]]
                if nu and fn==s.flanc and nu[0]<tm<nu[1] and nu[2]<jm<nu[3]: continue
                (V2 if any(a<tm<b and c<jm<d for a,b,c,d in vit) else F).extend(f)
        W=V.reshape(-1,3)
        for mt,f in((mat,F),(verre,V2)):
            if not f or not mt: continue
            f=A(f); N=np.cross(W[f[:,1]]-W[f[:,0]],W[f[:,2]]-W[f[:,0]]).sum(0); f=f[:,::-1] if N@A(ref,float)<0 else f; M.add(mt,W,f); M.add(mt,W*[-1,1,1],f[:,::-1])
        for a,b,c,d in (vit if G.Q>.7 else ()):
            tt=np.linspace(a,b,9); jj=np.linspace(c,d,7); P=[fn(t,c) for t in tt]+[fn(b,j) for j in jj[1:]]+[fn(t,d) for t in tt[::-1][1:]]+[fn(a,j) for j in jj[::-1][1:]]
            if c==0: P=[fn(b,j) for j in jj]+[fn(t,d) for t in tt[::-1][1:]]+[fn(a,j) for j in jj[::-1][1:]]
            M.tube(cadre,P,r,5)
    def avant(s,M,mat):
        t=s.t0; X=np.linspace(0,1,6); wb,wt,ye,yt,y0=s.P(t); M.grid(mat,[[s.haut(t,u) for u in X],[[wb*u,s.C.yd(t,wb*u)-.012,s.C.z(t)-.03] for u in X]],(0,0,-1))
    def arche(s,M,mat,r=.035): M.tube(mat,[s.haut(s.t1,u) for u in np.linspace(0,1,9)]+[s.flanc(s.t1,v) for v in np.linspace(.05,1,12)],r,8)
    def demi(s,t,y):
        wb,wt,ye,yt,y0=s.P(t)
        if y<=y0: return wb
        Q=A([s.haut(t,u)[:2] for u in np.linspace(0,1,30)]+[s.flanc(t,v)[:2] for v in np.linspace(0,1,30)]); return float(np.interp(-y,-Q[:,1],Q[:,0]))
def cloison(M,R,t,z,cw,fl,trous,mat='Coach_White',verre='Window_Tint'):
    """cloison fermée du plancher au toit ; trous : (x0,x1,y0,y1,'vitre'|'vide'|'noir'), x>=0 en miroir"""
    yt=R.P(t)[3]-.012; Y=np.unique(np.round(np.concatenate([np.linspace(fl,yt,nb(26,7))]+[[q[2],q[3]] for q in trous]),4)); w=lambda y:(cw-.05 if y<R.C.yd(t,cw) else R.demi(t,y)-.01)
    X0=np.unique(np.round(np.concatenate([np.linspace(0,1.7,nb(18,7))]+[[q[0],q[1]] for q in trous]),4)); F={}
    for a,b in zip(Y[:-1],Y[1:]):
        for c,d in zip(X0[:-1],X0[1:]):
            wa,wb=w(a+1e-4),w(b-1e-4)
            if c>=max(wa,wb): continue
            m='mur'
            for q in trous:
                if q[0]<(c+d)/2<q[1] and q[2]<(a+b)/2<q[3]: m=q[4]
            if m=='vide': continue
            mt={'mur':mat,'vitre':verre,'noir':'Noir'}[m]; P=[[min(c,wa),a,z],[min(d,wa),a,z],[min(d,wb),b,z],[min(c,wb),b,z]]; o=len(F.setdefault(mt,([],[]))[0]); F[mt][0].extend(P); F[mt][1].extend([[o,o+1,o+2],[o,o+2,o+3]])
    for mt,(V,f) in F.items(): V=A(V,float); f=A(f); M.add(mt,V,f); M.add(mt,V*[-1,1,1],f[:,::-1])
    for q in (trous if G.Q>.7 else ()):
        P=[[q[0],q[2],z],[q[1],q[2],z],[q[1],q[3],z],[q[0],q[3],z]]; P=P+[P[0]] if q[0]>0 else [[0,q[2],z],[q[1],q[2],z],[q[1],q[3],z],[0,q[3],z]]
        for e,g in zip(P[:-1],P[1:]): M.tube('Carbon',[e,g],.013,5)
def rbox(M,mat,x0,x1,y0,y1,z0,z1,r=.05,both=True):
    """bloc à arêtes adoucies (dessus et façade)"""
    cx,cz=(x0+x1)/2,(z0+z1)/2; hx,hz=(x1-x0)/2,(z1-z0)/2; R=[]
    for ins,y in((0,y0),(0,y1-r),(.29*r,y1-.29*r),(r,y1),(min(hx,hz),y1)):
        a,b=max(hx-ins,0),max(hz-ins,0); q=min(r,a,b); P=[]
        for sx,sz,p0 in((1,1,0),(-1,1,90),(-1,-1,180),(1,-1,270)):
            for g in np.radians([p0,p0+30,p0+60,p0+90]): P.append([cx+sx*(a-q)+q*np.cos(g),y,cz+sz*(b-q)+q*np.sin(g)])
        R.append(P+[P[0]])
    M.grid(mat,R,None,both)
def winch(M,x,y,z,s=1.,bout='Bout_orange',both=True,tours=4):
    if G.Q<.7: M.rev('Steel_Dark',[x,y,z],[(0,.11*s),(.24*s,.10*s),(.245*s,0)],12,both); return
    M.rev('Steel_Dark',[x,y,z],[(0,.12*s),(.03*s,.12*s),(.05*s,.10*s)],20,both); M.rev('Carbon',[x,y,z],[(.05*s,.10*s),(.09*s,.082*s),(.17*s,.082*s),(.20*s,.10*s)],20,both)
    M.rev('Steel',[x,y,z],[(.20*s,.10*s),(.205*s,.112*s),(.225*s,.112*s),(.23*s,.07*s),(.245*s,.07*s),(.25*s,0)],20,both)
    if bout:
        for k in range(tours): h=(.075+.024*k)*s; M.rev(bout,[x,y,z],[(h-.011,.084*s),(h-.007,.094*s),(h,.099*s),(h+.007,.094*s),(h+.011,.084*s)],18,both)
def colonne(M,Mv,x,y,z,h=.92,acc='Rouge',ang=.6):
    """colonne de moulin à café ; les manivelles (Mv) sont dans le repère du pivot, qui est renvoyé"""
    M.rev('Steel_Dark',[x,y,z],[(0,.17),(.025,.17),(.03,0)],20,False)
    M.grid('Carbon',[[[x+a*(.10-.02*q),y+.02+h*q,z+b*(.075-.012*q)] for a,b in((1,.7),(.7,1),(-.7,1),(-1,.7),(-1,-.7),(-.7,-1),(.7,-1),(1,-.7),(1,.7))] for q in np.linspace(0,1,6)],None,False)
    t=y+h; rbox(M,'Carbon',x-.10,x+.10,t-.09,t+.09,z-.075,z+.075,.03,False)
    for s in(1,-1): M.tube(acc,[[x+s*.082,y+.25,z+.077],[x+s*.074,t-.12,z+.071]],.008,5,False)
    for s in(1,-1):
        c=A([s*.13,0,0]); d=A([0,s*np.sin(ang),s*np.cos(ang)]); e=c+d*.26; Mv.tube('Steel',[[s*.09,0,0],c],.026,10,False); Mv.tube('Carbon',[c,c+d*.13,e],.021,8,False); Mv.rev('Steel',[c[0],-.03,0],[(0,.03),(.06,.03),(.061,0)],10,False)
        Mv.tube('Noir',[e,e+[s*.17,0,0]],.026,10,False)
    return [x,t,z]
def baquet(M,x,y,z,s=1.,rec=.35,coque='Carbon',tissu='Tissu',both=False,liser='acc'):
    """siège baquet moulé, face à l'avant ; (x,y,z) = milieu de l'assise"""
    if G.Q<.7: b=A([x,y+s*.10,z+s*.235]); t=b+s*.86*A([0,np.cos(rec),np.sin(rec)]); w=s*.24*A([1,0,0]); M.grid(coque,[[A([x,y,z-.3*s])-w,A([x,y,z-.3*s])+w],[b-w,b+w],[t-w*.6,t+w*.6]],None,both); return
    pr=[(-.34,.03,.23),(-.24,.055,.24),(-.10,.015,.25),(.05,-.01,.255),(.17,.02,.255),(.235,.10,.25)]; b=A([.235,.10])
    for k,(l,w) in enumerate(((.14,.25),(.30,.265),(.46,.27),(.58,.24),(.68,.175),(.80,.155),(.88,.13))): pr.append((b[0]+l*np.sin(rec),b[1]+l*np.cos(rec),w))
    pr=A(pr); tg=np.gradient(pr[:,:2],axis=0); tg/=np.linalg.norm(tg,axis=1)[:,None]; nn=np.stack([-tg[:,1],tg[:,0]],1)
    rel=[.03,.05,.09,.12,.15,.17,.17,.16,.15,.12,.09,.09,.05]; W=np.linspace(-1,1,13)
    def surf(e,k): return [[[x+s*w*u*(1+e*.05),y+s*(yy+n[1]*(rl*abs(u)**3.2*k-e*.028)),z+s*(zz+n[0]*(rl*abs(u)**3.2*k-e*.028))] for u in W] for (zz,yy,w),n,rl in zip(pr,nn,rel)]
    M.grid(coque,surf(1,1.),None,both); I=surf(0,.92); M.grid(tissu,I,None,both); E=surf(.6,1.02); M.tube(liser,[r[0] for r in E]+[q for q in E[-1][1:-1]]+[r[-1] for r in E[::-1]],.011*s,6,both)
def oeil(x,y,z,s=1.,rec=.35): return [x,y+s*(.10+.72*np.cos(rec)),z+s*(.235+.72*np.sin(rec)-.17)]
def ecran(M,L,x,y,z,w,h,vers,kind,both=False):
    """écran orienté vers le point 'vers' ; la dalle est posée par la page"""
    d=A(vers,float)-[x,y,z]; d/=np.linalg.norm(d); r=np.cross([0,1,0],d); r/=np.linalg.norm(r); u=np.cross(d,r); c=A([x,y,z]); 
    P=[[c+r*a*(w/2+.02)+u*b*(h/2+.02)+d*e for a,b in((1,1),(-1,1),(-1,-1),(1,-1),(1,1))] for e in(-.045,-.004)]; M.grid('Noir',P,None,False); 
    for e,k in((-.045,0),(-.004,1)): M.poly('Noir',P[k][:4],d*(1 if k else -1),False)
    L.append(dict(c=(c+d*.001).tolist(),r=r.tolist(),u=u.tolist(),w=w,h=h,k=kind)); return c-d*.05
def bras(M,a,b): a,b=A(a,float),A(b,float); m=[b[0],a[1]+.12,a[2]*.5+b[2]*.5]; M.tube('Carbon',[a,(a+m)/2+[0,.03,0],m,b],.018,7,False)
def echeveau(M,x,y,z,mat,h=.34,l=.09,axe='x',n=4):
    for k in range(n):
        j=rng.normal(0,.007,2); a=np.linspace(0,2*np.pi,22); hh=h*(1+.07*k); X=(l*np.sin(a))*(1+.35*np.cos(a)*-1)+j[0]; Y=-hh/2+hh/2*np.cos(a); P=[[x+(p if axe=='x' else .012*k),y+q,z+(.012*k if axe=='x' else p)] for p,q in zip(X,Y)]; M.tube(mat,P,.0085,5,False)
    M.tube('Steel_Dark',[[x-(.03 if axe=='x' else 0),y+.005,z-(0 if axe=='x' else .03)],[x+(.03 if axe=='x' else 0),y+.005,z+(0 if axe=='x' else .03)]],.012,6,False)
def piano(M,xs,y,z,dz=.16):
    for i,x in enumerate(xs): m=BOUTS[i%6]; M.box('Noir',[x,y+.03,z],[.05,.06,dz],False); M.box(m,[x,y+.075,z+.02],[.032,.014,.13],False,0,-.22)
def bout(M,mat,pts,r=.0085,both=False): 
    P=A(pts,float); from_=np.linspace(0,1,len(P)); from scipy.interpolate import PchipInterpolator as PI; q=np.linspace(0,1,max(10,6*len(P))); M.tube(mat,np.stack([PI(from_,P[:,i])(q) for i in range(3)],1),r,5,both)
def plancher(M,x,z0,z1,y,n):
    for i in range(n): a=z0+(z1-z0)*i/n; b=z0+(z1-z0)*(i+1)/n; M.box('Antiderapant',[0,y+.006,(a+b)/2],[2*x,.012,(b-a)-.05],False)
def tasBouts(M,x,y,z,mats,r=.22,n=3):
    if G.Q<.7: return
    for m in mats:
        a=np.linspace(0,2*np.pi*n,26*n); q=r*(.55+.45*rng.random())*(1+.25*np.sin(a*.7+rng.random()*6)); M.tube(m,np.stack([x+q*np.cos(a)+rng.normal(0,.01),y+.012+.022*np.abs(np.sin(a*1.3)),z+q*.8*np.sin(a)],1),.0085,5,False); x+=rng.normal(0,.12); z+=rng.normal(0,.12)

def lire(f):
    """pièces OFM1 : (matière, groupe, sommets, faces, couleurs)"""
    b=base64.b64decode(json.load(open(f))['b64']); hl=struct.unpack('<I',b[4:8])[0]; h=json.loads(b[8:8+hl]); base=8+hl; pad=lambda n:n+(4-n%4)%4; R=[]
    for p in h['parts']:
        o=base+p['off']; q=np.frombuffer(b,'<u2',p['nv']*3,o).reshape(-1,3).astype(float); o+=pad(p['nv']*6); i=np.frombuffer(b,'<u4' if p.get('i32') else '<u2',p['ni'],o); o+=pad(p['ni']*(4 if p.get('i32') else 2)); mn,mx=A(p['min']),A(p['max'])
        c=np.frombuffer(b,'u1',p['nv']*3,o+(p['nv']*4 if p.get('uv') else 0)).reshape(-1,3)/255 if p.get('col') else None; R.append((p['mat'],p['grp'],mn+q/65535*(mx-mn),i.reshape(-1,3).astype(int),c))
    return h['meta'],R
def ecrire(nom,L,meta,mats):
    """L : (matière, groupe, sommets, faces, couleurs|None) ; les pièces de même matière et de même groupe sont réunies"""
    D={}
    for m,g,v,f,c in L: D.setdefault((m,g),[]).append((A(v,float),A(f,int),c))
    parts=[];blob=b'';nt=0
    for (m,g),Q in D.items():
        v=np.concatenate([q[0] for q in Q]); f=np.concatenate([q[1]+o for q,o in zip(Q,np.cumsum([0]+[len(q[0]) for q in Q]))]); col=np.concatenate([q[2] for q in Q]) if m=='vcol' else None
        mn,mx=v.min(0),v.max(0); mx=np.maximum(mx,mn+1e-6); b=lambda a:a.tobytes()+b'\0'*((4-len(a.tobytes())%4)%4); i32=len(v)>65535
        d=dict(name=f'p{len(parts)}',mat=m,grp=g,nv=len(v),ni=int(f.size),off=len(blob),i32=i32,min=mn.tolist(),max=mx.tolist()); blob+=b(np.round((v-mn)/(mx-mn)*65535).astype('<u2'))+b(f.astype('<u4' if i32 else '<u2'))
        if col is not None: d['col']=True; blob+=b(np.round(np.clip(col,0,1)*255).astype('u1'))
        parts.append(d); nt+=len(f)
    h=json.dumps(dict(v=2,meta=meta,parts=parts)).encode(); h+=b' '*((4-len(h)%4)%4)
    p=os.path.join(SORTIE,nom+'.json'); json.dump(dict(format='OFM1',b64=base64.b64encode(b'OFM1'+struct.pack('<I',len(h))+h+blob).decode(),mats=mats),open(p,'w')); print(f'{nom}: {nt} triangles, {len(parts)} pièces, {os.path.getsize(p)//1024} ko')
def pieces(M,garde,forc=None,grp=None):
    """Mesh -> pièces ; les matières hors de « garde » passent en couleurs par sommet (vcol)"""
    R=[]
    for (m,g),Q in M.p.items():
        for v,f in Q: k=m in garde; R.append((m if k else 'vcol',grp or g,v,f,None if k else np.tile(lin(TEINTE[m]),(len(v),1))))
    return R
def masque(C,y,k=.985):
    """demi-largeur intérieure de la coque à la hauteur y : contour du couvercle qui retire l'eau de l'intérieur"""
    R=[]
    for t in np.linspace(0,1,60):
        b1,b2,sd,bv=C.pts(t,12,7); P=A(b1+b2+sd+bv)
        if P[0,1]<y-.01: i=np.argmax(P[:,1]>=y); a,b=P[i-1],P[i]; x=a[0]+(b[0]-a[0])*(y-a[1])/max(b[1]-a[1],1e-6); R.append([round(float(C.z(t)),3),round(float(x)*k,3)])
    return R
FIN=dict(hi=1.,lo=.3); HI=('hull','acc','foil','uni','Deck_Grip','Bottom_Teal','Coach_White','Window_Tint','Hatch_Grey','Solar_Panel','Cockpit_Floor','Carbon'); LO=('hull','acc','foil','uni')
MATS=json.load(open(os.path.join(ICI,'quilles.json')))['mats']
# ================================================================== IMOCA
def imoca(niv):
    global rng; rng=np.random.default_rng(4); G.Q=FIN[niv]; hi=niv=='hi'; L=18.28; Bm=2.925; M,I,Si,Mv=Mesh(),Mesh(),Mesh(),Mesh()
    def Bt(t): t=np.asarray(t,float); d=np.clip(t*L/9.4,0,1); b=Bm*(1-(1-d)**1.88); b=np.where(t*L<.35,Bm*(1-(1-.35/9.4)**1.88)*(np.maximum(t*L,0)/.35)**.8,b); return b-(Bm-2.72)*sm(.60,1.1,t)
    C=Coque(L,-L/2,Bt,[(0,1.98),(.12,1.80),(.35,1.52),(.65,1.30),(1,1.14)],[(0,.80),(.03,.50),(.08,.20),(.18,-.16),(.42,-.44),(.65,-.38),(.85,-.14),(1,.05)],[(0,1.30),(.1,1.02),(.3,.62),(.6,.42),(1,.36)],[(0,.72),(.15,.80),(.4,.90),(1,.94)],[(0,.02),(.08,.16),(.3,.36),(.7,.36),(1,.20)],lambda u:1-u**2.0,bev=(.05,.10))
    # cotes de jauge
    b=A([float(Bt(t)) for t in np.linspace(.02,.5,200)]); assert 2*b.max()<=5.85 and 2*float(Bt(1/L))<=1.12 and np.diff(b,2).max()<1e-4 and min(float(C.ys(q)) for q in(0,1/L))>=1.55 and min(float(C.ys(q)) for q in(1-1/L,1))>=1.05
    Z=C.z; tq=lambda z:(z-C.z0)/C.L; ti=tq(1.75); tb=.826; yi=.28; cw=1.45
    C.flf=lambda t: yi if t<tb else .62-.05*(t-tb)/(1-tb); C.sts=[tb-.0015,tb]; fl=coque(M,C,ti,cw,0); E=[]; W=[]
    # rouf vitré
    st=[(.566,.66,.46,.02),(.590,1.14,.88,.32),(.622,1.58,1.18,.66),(.68,1.74,1.32,.74),(.76,1.72,1.30,.74),(.830,1.62,1.22,.68)]
    vh=[(.5755,.606,0,.40),(.5795,.610,.46,.93),(.640,.690,.10,.86),(.708,.752,.10,.86)]; vf=[(.624,.672,.24,.80),(.684,.734,.24,.80),(.746,.800,.24,.80)]
    R=Rouf(C,st,.10,.12,50,[q for w in vh+vf for q in w[:2]]); R.peau(M,'Coach_White',R.haut,np.linspace(0,1,nb(9,5)),vh,(0,1,0)); R.peau(M,'Carbon',R.flanc,np.linspace(0,1,nb(12,6)),vf,(1,.3,0)); R.avant(M,'Coach_White'); R.arche(M,'Carbon')
    # panneaux solaires souples de part et d'autre de l'axe, derrière la verrière
    for a,b_ in((.764,.790),(.794,.820)): M.grid('Solar_Panel',[[(A(R.haut(t,u))+[0,.012,0]).tolist() for u in np.linspace(.08,.88,nb(6,3))] for t in np.linspace(a,b_,3)],(0,1,0))
    zb=Z(tb)-.01; cloison(M,R,tb-.0007,zb,cw,yi,[(0,.34,1.62,2.08,'vitre'),(.56,1.08,.74,1.86,'vide' if hi else 'noir')])
    M.box('Coach_White',[1.38,1.30,zb+.10],[.52,1.08,.03],True,-.5)
    # pont : goulotte centrale, panneaux, rails, filières, bout-dehors
    M.tube('Carbon',[[.16,C.yd(t,.16)+.03,Z(t)] for t in np.linspace(.30,.54,6)],.04,5)
    for t in(.075,.20,.33): d=t<.3; y=C.yd(t,0)+.03-(0 if d else .03); M.box('Hatch_Grey',[0 if d else .75,y,Z(t)],[.62,.05,.62],both=not d); M.box('Window_Tint',[0 if d else .75,y+.008,Z(t)],[.5,.05,.5],both=not d)
    for a,b_,u in((.32,.46,.62),(.60,.72,.86)): M.tube('Steel_Dark',[[u*C.xe(t),C.yd(t,u*C.xe(t))+.02,Z(t)] for t in np.linspace(a,b_,nb(8,4))],.025,5)
    filieres(M,C,[.05,.14,.24,.35,.46,.58,.70,.82,.93],.62); xb=C.xe(.05)-.06; yb=C.yd(.05,xb); M.tube('Steel',[[xb,yb,Z(.05)],[xb*.98,yb+.62,Z(.047)],[xb*.62,yb+.70,Z(.022)],[.16,yb+.70,Z(.008)]],.018,7)
    y0=float(C.ys(0)); M.tube('Carbon',[[0,C.yd(.05,0)+.03,Z(.06)],[0,y0+.08,Z(0)],[0,y0+.12,Z(0)-1.80]],.075,10,both=False)
    # cockpit arrière : winchs de chariot, postes de barre, rail d'écoute
    winch(M,cw+.20,C.yd(.875,cw+.20)-.01,Z(.875),1.25,'Bout_blanc')
    for s in(1,-1): M.tube('Carbon',[[s*1.72,.95,Z(.965)],[s*1.52,1.30,Z(.935)],[s*1.20,1.42,Z(.905)]],.024,8,False); baquet(M,s*1.95,1.20,Z(.93),.8,.2,liser='Rouge')
    M.box('Carbon',[0,fl(.955)+.05,Z(.955)],[2.5,.07,.09],False); tasBouts(M,.5,fl(.9),Z(.89),['Bout_orange','Bout_bleu'])
    # safrans relevables sous la voûte
    ax=A([np.sin(.26),-np.cos(.26),0]); o0=A([1.75,.32,Z(.955)]); rows=[]
    for u in np.linspace(0,1,nb(10,5)): ch=.52*(1-.42*u**1.5); th=.055; o=o0+ax*2.35*u; rows.append([o+A([0,0,1])*ch*(.5*np.cos(w)+.1)+A([np.cos(.26),np.sin(.26),0])*th*np.sin(w)*(.6-.4*np.cos(w)) for w in np.linspace(0,2*np.pi,nb(15,9))])
    M.grid('foil',rows,(1,0,0))
    cab=None
    if hi:
        plancher(I,1.16,1.85,Z(tb)-.05,yi,5)
        # pavois avant : piano, instruments, écheveaux
        rbox(I,'Coach_White',-1.25,1.25,yi,.98,1.76,2.12,.05,False); xs=[-1.05,-.95,-.85,-.75,-.65,.65,.75,.85,.95,1.05]; piano(I,xs,.98,1.98)
        for i,x in enumerate(xs): s=np.sign(x); k=i%5; bout(I,BOUTS[i%6],[[x,1.01,1.80],[x,1.01,2.08],[s*(1.0+.03*k),.99,2.45],[s*(1.10+.02*k),1.06,2.95 if k%2 else 3.5]])
        for i,x in enumerate((-1.12,-.92,.92,1.12)): echeveau(I,x,1.40,1.79,BOUTS[(i*2+1)%6],.36,.075)
        rbox(I,'Noir',-.50,.50,1.13,1.52,1.755,1.80,.02,False)
        for x,k in((-.33,'big:BSP'),(0,'big:TWS'),(.33,'big:TWA')): ecran(I,E,x,1.405,1.835,.27,.16,[x,1.66,2.835],k)
        ecran(I,E,-.25,1.215,1.86,.42,.13,[-.25,1.475,2.86],'bar:AWA'); ecran(I,E,.25,1.215,1.86,.42,.13,[.25,1.475,2.86],'bar:POL')
        # pupitres latéraux : deux winchs chacun
        rbox(I,'Coach_White',.90,1.44,yi,1.02,2.75,4.05,.07)
        for z,b_ in((3.05,'Bout_orange'),(3.72,'Bout_bleu')): winch(I,1.13,1.02,z,1.25,b_); W+=[[1.13,1.02,z,1.25],[-1.13,1.02,z,1.25]]
        for z in(2.95,3.45): I.box('Tissu',[.885,.62,z+.2],[.03,.34,.40])
        piv=colonne(I,Mv,0,yi,3.30,.94)
        # siège de veille suspendu, au centre
        y,z=1.27,4.62; rbox(I,'Carbon',-.24,.24,yi,.80,4.42,4.98,.05,False)
        I.tube('Steel',[[.16,.80,4.56],[.16,1.24,4.72]],.020,8); I.tube('Rouge',[[.16,.90,4.62],[.16,1.12,4.685]],.038,10)
        baquet(Si,0,y,z,1.06,.42,liser='Rouge'); o=oeil(0,y,z,1.06,.42); I.box('Carbon',[0,.80,3.98],[.46,.03,.20],False,0,.5); I.tube('Carbon',[[0,.30,4.42],[0,.78,4.02]],.03,8,False)
        c=ecran(I,E,-.60,1.60,3.86,.58,.36,o,'main'); bras(I,[-.24,.72,4.5],c); c=ecran(I,E,.58,1.56,3.88,.44,.29,o,'perf'); bras(I,[.24,.72,4.5],c)
        # couchette tribord, coin nav et rangements à bâbord
        I.box('Carbon',[1.20,.70,5.10],[.46,.04,1.66],False); rbox(I,'Tissu',.98,1.42,.72,.86,4.30,5.90,.05,False); rbox(I,'Orange',1.0,1.40,.86,.98,5.56,5.88,.05,False)
        rbox(I,'Coach_White',-1.44,-.98,yi,.98,4.45,5.80,.05,False); I.box('Noir',[-1.18,.995,4.85],[.30,.02,.42],False); ecran(I,E,-1.38,1.24,4.85,.44,.28,[0,1.5,4.8],'race')
        for i,zz in enumerate((5.25,5.5)): echeveau(I,-1.36,1.42,zz,BOUTS[i*3%6],.34,.08,'z')
        I.rev('Light_Red',[-1.2,.98,5.62],[(0,.055),(.28,.055),(.32,.025),(.36,.025),(.37,0)],14,False)
        I.tube('Steel',[[.62,R.P(tq(q))[3]-.10,q] for q in(2.9,3.6,4.4,5.2)],.014,7)
        cab=dict(oeil=o,ecrans=E,winchs=W,colonne=piv,lampes=[[0,1.62,2.7,.75],[0,1.5,5.35,.55]],leds=[[2.3,.012,.014,0,1.005,2.13],[.012,.012,1.2,.885,.33,3.4],[.012,.012,1.2,-.885,.33,3.4]])
    garde=HI if hi else LO; P=pieces(M,garde)+pieces(I,(),grp='cabine')+pieces(Si,(),grp='siege')+pieces(Mv,(),grp='maniv'); m0,V=lire(os.path.join(ICI,f'imoca-greement-{niv}.json'))
    for m,g,v,f,c in V:
        if g=='rig': # outriggers posés sur le nouveau pont, sous-barbe et pataras repris sur les nouveaux points
            v=v.copy(); v[(abs(v[:,0])>.02)&(v[:,1]<3.3)&(v[:,2]>.3)&(v[:,2]<4.3),1]+=.12; k=(v[:,2]<-9.0)&(v[:,1]<2); v[k,1]+=.26*np.clip((-9.04-v[k,2])/1.87,0,1); k=(v[:,2]>8)&(v[:,1]<1.4); v[k,1]-=.50; v[k,2]+=.40
        P.append((m,g,v,f,c))
    meta=dict(m0,bowY=1.90,deckY=1.28,masque=masque(C,.8)); meta.update(cab=cab) if cab else None; ecrire(f'imoca-{niv}',P,meta,MATS)
# ================================================================== OCEAN FIFTY
X=7.15
def o50(niv):
    global rng; rng=np.random.default_rng(4); G.Q=FIN[niv]; hi=niv=='hi'; M,I,Si,Mv,Vo,F,Br,Fi=[Mesh() for _ in range(8)]
    def Bc(t): t=np.asarray(t,float); return .96*(1-(1-np.clip(t/.50,0,1))**2.1)**.92-.16*sm(.62,1.05,t)
    C=Coque(15.24,-7.62,Bc,[(0,1.74),(.2,1.66),(.5,1.56),(1,1.46)],[(0,.36),(.05,-.02),(.15,-.30),(.4,-.54),(.65,-.52),(.85,-.28),(1,-.04)],[(0,.78),(.12,.44),(.35,.22),(.7,.18),(1,.24)],[(0,.55),(.2,.74),(.5,.86),(1,.90)],[(0,.02),(.1,.10),(.5,.14),(1,.05)],lambda u:1-u**2.2,bev=(.04,.09),n=2.0,wl=.04)
    def Bf(t): t=np.asarray(t,float); return .385*(1-(1-np.clip(t/.40,0,1))**2.3)**.85-.09*sm(.60,1.05,t)
    Cf=Coque(15.0,-7.5,Bf,[(0,1.62),(.3,1.62),(.6,1.56),(1,1.40)],[(0,.66),(.06,.34),(.2,.06),(.45,-.12),(.7,-.06),(.9,.18),(1,.30)],[(0,.86),(.15,.44),(.4,.16),(.7,.14),(1,.42)],[(0,.62),(.25,.82),(1,.90)],[(0,.0),(.1,.05),(.6,.07),(1,.03)],lambda u:1-u**3,bev=(.07,.12),n=1.9,wl=.04)
    assert C.L<=15.24 and 2*(X+float(np.max(Bf(np.linspace(0,1,99)))))<=15.24 and Cf.volume()>=10
    # flotteur tribord, dans son repère (le jeu pose sa copie miroir à bâbord) ; arrière ouvert
    coque(F,Cf,ns=40,ferme=False,deck='uni'); o=A([p for q in Cf.pts(1.,6,5)[:3] for p in q]+[[Cf.xe(1.),float(Cf.ys(1.)),0]]); T=[[[q[0]*e,(q[1]-.86)*e+.86,Cf.z(1.)+dz] for q in o] for e,dz in((1,0),(.80,0),(.74,-.9))]
    F.grid('uni',T[:2],(0,0,1)); F.grid('Coach_White',T[1:],(-1,0,0)); F.poly('Coach_White',[[0,.4,Cf.z(1.)-.88]]+T[2],(0,0,1)); xs=np.linspace(0,1,5); F.grid('uni',[[[Cf.xe(1.)*x,Cf.yd(1.,Cf.xe(1.)*x),Cf.z(1.)] for x in xs],[[Cf.xe(1.)*x*.8,(Cf.yd(1.,Cf.xe(1.)*x)-.86)*.8+.86,Cf.z(1.)] for x in xs]],(0,0,1))
    def lamev(N,mat,ps):
        R=[]; P=[A(p[0],float) for p in ps]
        for i,(c,co,e) in enumerate(ps): t=P[min(i+1,len(P)-1)]-P[max(i-1,0)]; t/=np.linalg.norm(t); nn=np.cross(t,[0,0,1.]); nn/=np.linalg.norm(nn); R.append([A(c)+A([0,0,1.])*co*.5*np.cos(w)+nn*e*.5*np.sin(w)*(1-.4*np.cos(w)) for w in np.linspace(0,2*np.pi,nb(15,9))])
        N.grid(mat,R,None,False)
    lamev(F,'Coach_White',[([0,1.80,7.05],.10,.09),([0,1.47,7.05],.10,.09)]); lamev(F,'foil',[([0,.45-u*1.69,7.12],.34*(1-.3*u),.05) for u in np.linspace(0,1,6)]); lamev(M,'foil',[([0,1.0-u*2.9,7.74],.42*(1-.35*u),.06) for u in np.linspace(0,1,8)])
    # bras : ailes qui se fondent dans le pont, bras arrière très large à l'emplanture ; bâches derrière le bras avant ; filets
    by=lambda u:1.42+.10*u+.34*np.sin(np.pi*u)**.9; xr=lambda u:.80+(X-.90)*u; xa=lambda u:.55+(X-.65)*u; U=np.linspace(0,1,nb(26,12)); fz=lambda u:.55-2.15*u**1.1; fc=lambda u:1.25+1.25*np.exp(-u*6); az=lambda u:5.10+.45*u; ac=lambda u:1.35+2.55*np.exp(-u*5)
    lame(Br,'Coach_White',[([xa(u),by(u),fz(u)],fc(u),.34-.12*u) for u in U],0,0,k=nb(17,9)); lame(Br,'Coach_White',[([xr(u),by(u),az(u)],ac(u),.34-.12*u) for u in U],0,0,k=nb(17,9))
    Br.grid('Coach_White',[[[xa(u),by(u)+.02-.05*w,fz(u)+fc(u)*.42+w*.75] for w in(0,.5,1)] for u in np.linspace(.12,.97,nb(22,10))],(0,1,0)); nt=[]
    for u in np.linspace(.09,.94,nb(18,8)): a=fz(u)+fc(u)*.42+.75; b=az(u)-ac(u)*.46; nt.append([[xa(u),by(u)-.05-.09*np.sin(np.pi*w)*np.sin(np.pi*u),a+(b-a)*w] for w in np.linspace(0,1,nb(8,4))])
    Fi.grid('filet',nt,(0,1,0))
    # cockpit creusé, cabane fermée
    Z=C.z; tq=lambda z:(z-C.z0)/C.L; ti=tq(1.45); yi=.60; cw=.78; C.flf=lambda t: yi-.05*max(0,(t-.80)/.2); fl=coque(M,C,ti,cw,0); E=[]; W=[]; sb=lambda x: by((x-.80)/(X-.90))+.165
    st=[(.535,.42,.28,.02),(.560,.80,.62,.30),(.590,1.06,.82,.60),(.66,1.24,.96,.68),(.825,1.22,.94,.62)]; vh=[(.5415,.580,0,.90),(.612,.650,.10,.84)]; vf=[(.590,.650,.20,.86),(.660,.722,.20,.86),(.732,.806,.20,.86)]
    R=Rouf(C,st,.07,.10,44,[q for w in vh+vf for q in w[:2]]); R.peau(M,'Coach_White',R.haut,np.linspace(0,1,nb(8,5)),vh,(0,1,0)); R.peau(M,'Coach_White',R.flanc,np.linspace(0,1,nb(11,6)),vf,(1,.3,0)); R.avant(M,'Coach_White'); R.arche(M,'Rouge',.03)
    zb=Z(.825)-.02; cloison(M,R,.8243,zb,cw,yi,[(0,.33,yi+.02,1.98,'vide' if hi else 'noir'),(.46,.98,1.58,2.02,'vitre')]); M.tube('Tissu',[[-.38,2.03,zb+.05],[.38,2.03,zb+.05]],.045,10,False)
    # postes extérieurs sur les bras : siège, commande, winch de chariot ; rail d'écoute courbe
    ext=Mesh()
    for s in(1,-1):
        x=s*1.86; y=sb(1.86)+.12; M.box('Coach_White',[x,y-.03,5.72],[.44,.20,.40],False); baquet(M,x,y+.12,5.70,.86,.22,'Coach_White','Coach_White',liser='Rouge'); winch(M,s*1.36,sb(1.36)-.01,4.86,1.1,'Bout_blanc',False)
        M.tube('Carbon',[[s*1.58,sb(1.6),5.05],[s*1.58,sb(1.6)+.46,5.18]],.02,7,False); M.rev('Noir',[s*1.58,sb(1.6)+.46,5.18],[(0,.03),(.10,.036),(.12,.02),(.121,0)],10,False)
        if hi: ecran(I,E,x,sb(1.86)+.30,4.95,.22,.14,oeil(x,y+.12,5.70,.86,.22),'big:BSP')
        M.tube('Carbon',[[x,sb(1.86),5.0],[x,sb(1.86)+.26,4.96]],.014,6,False)
    M.tube('Steel_Dark',[[-2.3,by(.28)+.17,6.35],[-.8,1.62,6.55],[.8,1.62,6.55],[2.3,by(.28)+.17,6.35]],.035,7,both=False)
    y=C.yd(.17,0)+.02; M.box('Hatch_Grey',[0,y,Z(.17)],[.5,.04,.5],both=False); M.box('Window_Tint',[0,y+.006,Z(.17)],[.4,.04,.4],both=False); xb=.28; M.tube('Steel',[[xb,C.yd(.09,xb),Z(.10)],[xb,C.yd(.09,xb)+.6,Z(.095)],[.10,C.yd(.05,0)+.62,Z(.045)],[0,C.yd(.05,0)+.62,Z(.04)]],.015,7)
    tasBouts(M,.1,yi,5.9,['Bout_orange','Bout_bleu']); tasBouts(M,-.1,yi,6.7,['Bout_rouge'])
    cab=None
    if hi:
        z0=Z(ti)+.012; plancher(I,.56,1.55,7.3,yi-.002,8); I.box('Noir',[0,1.02,z0],[.62,.74,.02],False); I.tube('Carbon',[[-.31,.65,z0+.01],[-.31,1.39,z0+.01],[.31,1.39,z0+.01],[.31,.65,z0+.01],[-.31,.65,z0+.01]],.016,6,False)
        xs=[-.72,-.62,-.52,-.42,.42,.52,.62,.72]; I.box('Coach_White',[0,1.46,1.56],[1.52,.05,.22],False); piano(I,xs,1.485,1.58,.13)
        rbox(I,'Coach_White',-.30,.30,1.40,1.58,1.92,2.12,.04,False); I.tube('Carbon',[[0,1.42,1.60],[0,1.46,1.98]],.05,8,False)
        # volant (repère de son moyeu)
        c=A([0,1.50,2.32]); n=A([0,.45,.9]); n/=np.linalg.norm(n); a=A([1.,0,0]); b=np.cross(n,a); q=np.linspace(0,2*np.pi,33); Vo.tube('Noir',[.175*(np.cos(w)*a+np.sin(w)*b) for w in q],.017,8,False); I.tube('Carbon',[c-n*.20,c],.028,8,False)
        for w in(np.pi/2,np.pi*7/6,np.pi*11/6): Vo.tube('Carbon',[A([0,0,0]),.175*(np.cos(w)*a+np.sin(w)*b)],.012,6,False)
        Vo.tube('Rouge',[.176*(np.cos(w)*a+np.sin(w)*b) for w in np.linspace(np.pi/2-.12,np.pi/2+.12,5)],.019,8,False) # repère du point milieu
        y,z=1.20,3.02; rbox(I,'Carbon',-.21,.21,yi,.94,2.86,3.30,.04,False); I.tube('Rouge',[[.13,.94,3.0],[.13,1.17,3.08]],.030,10); baquet(Si,0,y,z,.96,.32,liser='Rouge'); o=oeil(0,y,z,.96,.32)
        cc=ecran(I,E,-.50,1.72,2.06,.46,.30,o,'nav'); I.tube('Carbon',[[-.50,1.49,1.64],cc],.018,7,False); cc=ecran(I,E,.50,1.72,2.06,.46,.30,o,'float'); I.tube('Carbon',[[.50,1.49,1.64],cc],.018,7,False); ecran(I,E,0,1.735,2.0,.40,.11,o,'strip')
        cc=ecran(I,E,-.86,1.72,2.50,.38,.245,o,'race'); I.tube('Carbon',[[-.92,1.50,2.46],cc],.016,7,False)
        rbox(I,'Coach_White',.46,1.12,yi,1.50,3.45,4.55,.07)
        for z_,b_ in((3.72,'Bout_orange'),(4.24,'Bout_bleu')): winch(I,.80,1.50,z_,1.05,b_); W+=[[.80,1.50,z_,1.05],[-.80,1.50,z_,1.05]]
        for i,x in enumerate(xs): s=np.sign(x); k=i%2; bout(I,BOUTS[i%6],[[x,1.52,1.50],[x,1.52,1.70],[s*(.98+.02*(i%4)),1.55,2.5],[s*.90,1.57,3.65 if k else 4.18]])
        piv=colonne(I,Mv,0,yi,3.98,.92)
        for i,(x,z_) in enumerate(((.62,4.60),(-.62,4.60),(-.88,4.60))): echeveau(I,x,1.40,z_,BOUTS[(i*2+1)%6],.36,.07)
        I.tube('Steel',[[.86,R.P(tq(q))[2]-.05,q] for q in(2.2,3.0,3.8,4.4)],.013,7)
        cab=dict(oeil=o,ecrans=E,winchs=W,colonne=piv,volant=dict(c=c.tolist(),n=n.tolist()),lampes=[[0,1.30,2.55,.42],[0,1.45,4.25,.35]],leds=[[1.4,.012,.014,0,1.43,1.68],[.012,.012,1.0,.455,.64,4.0],[.012,.012,1.0,-.455,.64,4.0]])
    garde=HI if hi else LO; P=pieces(M,garde)+pieces(F,garde+('Bottom_Teal',),grp='flot')+pieces(Br,garde,grp='bras')+pieces(Fi,('filet',),grp='filet')+pieces(I,(),grp='cabine')+pieces(Si,(),grp='siege')+pieces(Mv,(),grp='maniv')+pieces(Vo,(),grp='volant')
    meta=dict(keelPivot=[0,-.35,.7],bowY=1.55,deckY=1.5,flotX=X,masque=masque(C,1.05)); meta.update(cab=cab) if cab else None; ecrire(f'o50-{niv}',P,meta,MATS)
if __name__=='__main__':
    for niv in('hi','lo'): imoca(niv); o50(niv)
