import json,sys,urllib.request,urllib.parse,time,os
def wfs(t,bb,out,props=None,flt=None,page=5000):
    if os.path.exists(out): return json.load(open(out))
    F=[]; i=0
    while True:
        q=dict(SERVICE='WFS',VERSION='2.0.0',REQUEST='GetFeature',OUTPUTFORMAT='application/json',SRSNAME='EPSG:4326',TYPENAMES=t,COUNT=page,STARTINDEX=i,SORTBY='cleabs')
        c=f"BBOX(geometrie,{bb[1]},{bb[0]},{bb[3]},{bb[2]},'EPSG:4326')"
        q['CQL_FILTER']=c+(' AND '+flt if flt else '')
        if props: q['PROPERTYNAME']=props
        for k in range(5):
            try: d=json.loads(urllib.request.urlopen('https://data.geopf.fr/wfs/ows?'+urllib.parse.urlencode(q),timeout=120).read()); break
            except Exception as e: print('essai',k,e,flush=True); time.sleep(3*(k+1))
        else: raise SystemExit('échec')
        F+=d['features']; i+=page
        if len(d['features'])<page: break
    json.dump(F,open(out,'w')); return F
