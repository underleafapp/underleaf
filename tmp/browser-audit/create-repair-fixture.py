import urllib.request,json,uuid
from pathlib import Path
p=lambda text: {'type':'p','children':[{'text':text}]}
void=lambda kind,**props: {'type':kind,'children':[{'text':''}],**props}
content=[{'type':'h1','children':[{'text':'Editor repair verification'}]},
void('img',url='http://localhost:5174/tmp/browser-audit/fixtures/landscape.png',width=300,alt='Landscape sizing fixture',caption=[{'text':'First caption line\nSecond caption line'}]),
void('img',url='http://localhost:5174/tmp/browser-audit/fixtures/portrait.png',alt='Tall portrait fixture'),
void('equation',texExpression=r'\begin{aligned}x&=1\\y&=2\end{aligned}\tag{QA}'),
void('barchart',title='Negative values',labels=['Negative','Positive'],datasets=[{'label':'Series','data':[-5,10]}]),
{'type':'column_group','children':[{'type':'column','width':'50%','children':[p('Left column')]},{'type':'column','width':'50%','children':[p('Right column')]}]},
{'type':'callout','children':[p('Callout retains its card layout.')]},
{'type':'p','listStyleType':'todo','checked':True,'indent':1,'children':[{'text':'Completed task'}]},
{'type':'p','children':[{'type':'footnoteReference','identifier':'1','children':[{'text':''}]},{'text':' and again '},{'type':'footnoteReference','identifier':'1','children':[{'text':''}]}]},
{'type':'footnoteDefinition','identifier':'1','children':[p('Shared footnote content.')]},
{'type':'table','colSizes':[120,120,474],'children':[{'type':'tr','size':195,'children':[{'type':'td','colspan':2,'rowspan':2,'background':'rgba(0,128,255,0.5)','borders':{'top':{'size':3,'color':'red'}},'children':[p('Merged')]},{'type':'td','children':[p('Third')]}]},{'type':'tr','children':[{'type':'td','children':[p('Last')]}]}]},
void('drawing',strokes=[]),p('End of verification fixtures.')]
count=0
def ids(nodes):
 global count
 for node in nodes:
  if 'type' in node:
   count+=1; node['id']=f'repair-node-{count}';ids(node['children'])
ids(content)
id=str(uuid.uuid4()); now='2026-10-02T13:30:00.000Z'
doc={'version':2,'schemaRevision':2,'id':id,'title':'Editor repair verification','content':content,'variables':[],'publishing':{'fontFamily':'caveat'},'createdAt':now,'updatedAt':now,'mutationId':str(uuid.uuid4())}
request=urllib.request.Request(f'http://127.0.0.1:8789/api/drafts/{id}',data=json.dumps(doc).encode(),method='PUT',headers={'Content-Type':'application/json','Cookie':'__session=browser-audit-local-session'})
try:
 with urllib.request.urlopen(request) as r: print(r.status, r.read().decode())
 Path('tmp/browser-audit/repair-fixture.json').write_text(json.dumps(doc,indent=2));print(f'http://localhost:5174/new?draft={id}')
except urllib.error.HTTPError as e: print(e.code,e.read().decode())
