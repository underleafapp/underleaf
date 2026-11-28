import json,sys
for l in open(sys.argv[1]):
  try: e=json.loads(l)
  except: continue
  if e.get('type')=='assistant':
    for c in e['message']['content']:
      if c['type']=='text': print('TEXT',c['text'][:300])
      if c['type']=='tool_use': print('TOOL',c['name'],json.dumps(c['input'])[:int(sys.argv[2]) if len(sys.argv)>2 else 300])
  if e.get('type')=='user':
    for c in e['message']['content'] if isinstance(e['message']['content'],list) else []:
      if c.get('type')=='tool_result': print('  ->', ('ERR ' if c.get('is_error') else '')+json.dumps(c.get('content'))[:400])
  if e.get('type')=='result': print('RESULT', e.get('num_turns'), e.get('total_cost_usd'))
