import json, uuid, urllib.request, datetime
from pathlib import Path
root=Path('tmp/browser-audit/round-2')
main=json.loads((root/'fixture.json').read_text())
extra=json.loads((root/'extras.json').read_text())
now=datetime.datetime.now(datetime.timezone.utc).isoformat()
def save(title,content,filename):
 id=str(uuid.uuid4())
 doc={'version':2,'schemaRevision':2,'id':id,'title':title,'content':content,'variables':[],'publishing':{},'createdAt':now,'updatedAt':now,'mutationId':str(uuid.uuid4())}
 (root/filename).write_text(json.dumps(doc,indent=2))
 req=urllib.request.Request('http://localhost:5174/api/drafts/'+id,data=json.dumps(doc).encode(),headers={'Content-Type':'application/json','Cookie':'__session=browser-audit-local-session'},method='PUT')
 with urllib.request.urlopen(req) as r: print(title,id,r.status)
 return id
content=main['content']+extra['content']
content.append({'id':'verify-picker','type':'placeholder','mediaType':'img','children':[{'text':''}]})
a=save('Editor audit round 2 repairs',content,'verification.json')
b=save('Repaired HTML paste', [{'id':'paste-start','type':'p','children':[{'text':'Paste here'}]}],'verification-paste.json')
Path('docs/editor-browser-audit/round-2/evidence/fixtures.json').write_text(json.dumps({'main':main,'extras':extra},indent=2))
