import argparse
import json
from pathlib import Path
import subprocess

parser=argparse.ArgumentParser()
parser.add_argument('--phase',choices=('rehearsal','production'),required=True)
args=parser.parse_args()
root=Path('/superset/upgrades/superset-6.1.0-20261112')
receipt=json.loads((Path('/data/backups/superset-upgrade-6.1.0-20261112')/(args.phase+'-receipt.json')).read_text())
target=receipt['target']
assert target==('superset_610_rehearsal_20261112' if args.phase=='rehearsal' else 'superset_610_20261112')
with Path(receipt['archive']).open('rb') as archive:
    exported=subprocess.run(['docker','exec','-i','superset-db-1','pg_restore','--file=-','--data-only'],stdin=archive,capture_output=True,check=True)
code=r'''
import io,json,re
from collections import Counter
from superset.app import create_app
app=create_app()
with app.app_context():
 from superset.extensions import db
 assert db.engine.url.database==TARGET
 baseline={}
 lines=iter(DUMP.splitlines())
 for line in lines:
  match=re.fullmatch(r'COPY public\.(\w+) \((.+)\) FROM stdin;',line)
  if not match:continue
  rows=[]
  for row in lines:
   if row==r'\.':break
   rows.append(row)
  baseline[match[1]]=(match[2],rows)
 assert len(baseline)>30
 conn=db.engine.raw_connection()
 result={'comparison_read_only':False,'metadata_exact':{},'difference_counts':{}}
 actual={}
 try:
  conn.set_session(readonly=True)
  cursor=conn.cursor();cursor.execute("SET TIME ZONE 'UTC'");cursor.execute('SET DateStyle TO ISO')
  cursor.execute('SHOW transaction_read_only');result['comparison_read_only']=cursor.fetchone()[0]=='on'
  assert result['comparison_read_only']
  for name,(columns,rows) in baseline.items():
   output=io.StringIO();cursor.copy_expert('COPY (SELECT '+columns+' FROM public."'+name+'") TO STDOUT',output)
   actual[name]=(columns,output.getvalue().splitlines())
  generated={'ab_permission','ab_permission_view','ab_permission_view_role','ab_view_menu'}
  for name in set(baseline)-generated:
   old=Counter(baseline[name][1]);new=Counter(actual[name][1]);delta=sum((old-new).values())+sum((new-old).values())
   result['metadata_exact'][name]=delta==0;result['difference_counts'][name]=delta
  def grants(data):
   def rows(name):
    columns,values=data[name];keys=[c.strip().strip('"') for c in columns.split(',')]
    return [dict(zip(keys,value.split('\t'))) for value in values]
   roles={r['id']:r['name'] for r in rows('ab_role')}
   permissions={r['id']:r['name'] for r in rows('ab_permission')}
   views={r['id']:r['name'] for r in rows('ab_view_menu')}
   definitions={r['id']:(permissions[r['permission_id']],views[r['view_menu_id']]) for r in rows('ab_permission_view')}
   return {(roles[r['role_id']],*definitions[r['permission_view_id']]) for r in rows('ab_permission_view_role')}
  result['original_grants_missing']=len(grants(baseline)-grants(actual))
  result['all_original_grants_preserved']=result['original_grants_missing']==0
  result['all_non_generated_metadata_exact']=all(result['metadata_exact'].values())
  result['compared_tables']=len(result['metadata_exact'])
 finally:
  conn.rollback();conn.close()
 print('ALL_METADATA_PARITY='+json.dumps(result),flush=True)
 assert result['all_original_grants_preserved'] and result['all_non_generated_metadata_exact']
'''
code='TARGET='+repr(target)+'\nDUMP='+repr(exported.stdout.decode())+'\n'+code
p=subprocess.run(['docker','exec','--env-file',str(root/'production-private/web.env'),'-e','DATABASE_DB='+target,'-e','REDIS_HOST=superset-upgrade-610-cache','-i','superset-upgrade610-web-1','python','-'],input=code,text=True,capture_output=True)
for line in p.stdout.splitlines():
    if line.startswith('ALL_METADATA_PARITY='):
        result=json.loads(line.split('=',1)[1]);(root/(args.phase+'-all-metadata-parity.json')).write_text(json.dumps(result,indent=2))
        print(json.dumps({'phase':args.phase,**result}),flush=True)
print('parity_exit',p.returncode,flush=True)
if p.returncode:
    import re
    print('failure_classes',[name for name in ['AssertionError','KeyError','OperationalError','UndefinedColumn'] if name in p.stderr])
    print('failure_lines',re.findall(r'File "<stdin>", line (\d+)',p.stderr))

raise SystemExit(p.returncode)
