import json, uuid, datetime, urllib.request
from pathlib import Path
n=0
def node(t, text='', **kw):
 global n
 n+=1
 return dict(id=f'round2-{n}',type=t,children=[{'text':text}],**kw)
def p(text,**kw): return node('p',text,**kw)
content=[node('h1','Second editor audit'),p('Formatting probe: select this sentence.'),node('h4','Heading four'),node('h5','Heading five'),node('h6','Heading six')]
content += [dict(id='round2-dates',type='p',children=[{'text':'Dates: '},node('date',date='2026-10-02'),{'text':' | '},node('date',rawDate='someday'),{'text':' | '},node('date'),{'text':' end.'}]),dict(id='round2-link',type='p',children=[{'text':'Link: '},node('a','Visit audit',url='https://example.com/audit'),{'text':' after.'}])]
content += [node('toggle','Toggle title'),p('Toggle child',indent=1),p('After toggle'),node('video',url='http://localhost:5174/tmp/browser-audit/fixtures/file.txt',width=240,caption=[{'text':'Video caption'}]),node('audio',url='http://localhost:5174/tmp/browser-audit/fixtures/file.txt',caption=[{'text':'Audio caption'}]),node('file',name='audit.txt',url='http://localhost:5174/tmp/browser-audit/fixtures/file.txt',caption=[{'text':'File caption'}]),node('media_embed',url='https://example.com/audit',width=240,caption=[{'text':'Unsupported embed caption'}])]
content += [node('barchart',title='Value labels and radius',labels=['First','Second'],datasets=[{'label':'Data','data':[4,-2]}],showValues=True,barRadius=14,caption='Chart caption'),node('barchart',title='Extreme chart',labels=['Max','Min'],datasets=[{'label':'Big','data':[1.7e308,-1.7e308]}],showValues=True)]
content += [dict(id='round2-code',type='code_block',lang='js',children=[dict(id='round2-code-line',type='code_line',children=[dict(id='round2-syntax',type='code_syntax',tokenType='keyword',children=[{'text':'const'}]),{'text':' sample = 42;'}])]),p('Preserved   spaces\tand tab'),p('Centered paragraph',align='center',lineHeight=1.5),p('Font probe',fontSize='24px',fontFamily='caveat'),p('Indent probe',indent=2),node('h2','End of audit'),p('Final paragraph')]
doc=dict(version=2,schemaRevision=2,id=str(uuid.uuid4()),title='Second editor audit',content=content,variables=[],publishing={},createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),updatedAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),mutationId=str(uuid.uuid4()))
Path('tmp/browser-audit/round-2/fixture.json').write_text(json.dumps(doc,indent=2))
req=urllib.request.Request('http://localhost:8789/api/drafts/'+doc['id'],data=json.dumps(doc).encode(),headers={'Content-Type':'application/json','Cookie':'__session=browser-audit-local-session'},method='PUT')
print(urllib.request.urlopen(req).read().decode());print('http://localhost:5174/new?draft='+doc['id'])
