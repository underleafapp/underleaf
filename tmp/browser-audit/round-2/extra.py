import json,uuid,datetime,urllib.request
from pathlib import Path
base=json.load(open('tmp/browser-audit/round-2/fixture.json'))
n=0
def nd(t,text='',**kw):
 global n;n+=1
 return dict(id=f'extra-{n}',type=t,children=[{'text':text}],**kw)
img='http://localhost:5174/tmp/browser-audit/fixtures/landscape.png'
rows=[dict(id='x-row',type='tr',children=[dict(id=f'x-c{i}',type='td',children=[nd('p',f'Cell {i}')]) for i in range(4)])]
content=[nd('h1','More export edge cases'),nd('p','Family slug probe',fontFamily='source-serif-4'),nd('p','Spaced   words\tand tabs\nsoft break'),nd('p','Custom line height',lineHeight=2),nd('img',url=img,width=220,align='right',caption=[{'text':'Bold caption','bold':True}]),nd('img',url=img,width=2000,alt='Oversized image'),nd('img',url='http://localhost:5174/tmp/browser-audit/fixtures/broken.png',alt='Broken fixture'),nd('hr',variant='dashed'),nd('hr',variant='spacer'),nd('table',colSizes=[400,400,400,400],caption=[{'text':'Wide table'}]),nd('p','End edge cases')]
content[-2]['children']=rows
for tag,value in [('extras',content),('paste',[nd('p','Paste destination')])]:
 doc=dict(base,id=str(uuid.uuid4()),title='Second audit '+tag,content=value,mutationId=str(uuid.uuid4()))
 Path('tmp/browser-audit/round-2/'+tag+'.json').write_text(json.dumps(doc,indent=2))
 req=urllib.request.Request('http://localhost:8789/api/drafts/'+doc['id'],data=json.dumps(doc).encode(),headers={'Content-Type':'application/json','Cookie':'__session=browser-audit-local-session'},method='PUT')
 print(tag,urllib.request.urlopen(req).read().decode());print('http://localhost:5174/new?draft='+doc['id'])
