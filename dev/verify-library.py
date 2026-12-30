"""Nine-category acceptance. Run through verify-assets.py on disposable data."""
import base64
import copy
import hashlib
import io
import json
import subprocess
import uuid
import zipfile


def check(test, label):
    if not test:
        raise AssertionError(label)


def key():
    return str(uuid.uuid4())


def samples():
    js = """
      import {types} from './frontend/src/studio/typed/catalog.ts'
      import {exampleContent,revisedExampleContent} from './frontend/src/studio/typed/examples.ts'
      console.log(JSON.stringify(types.map(t=>[t.id,t.name,exampleContent(t.id),revisedExampleContent(t.id)])))
    """
    values = json.loads(subprocess.check_output(["node", "--input-type=module", "-e", js]))
    check(len(values) == len(set(x[0] for x in values)) == 50, "expected 50 unique types")
    return values


def doc(t, name, value):
    path = 'SKILL.md' if t == '05.03' else 'index.md'
    content = dict(schema=1, entry=path, imports=[], files=[
        dict(kind="typed", path=path, source="", member="", body=value)])
    return dict(type=t, name=name, content=content, publish=True, reason='首次整理',description='',links=[])


def receive(client, name, raw):
    body = dict(path=name, origin="合成资料",content=base64.b64encode(raw).decode())
    k = key()
    receipt = client.call('library/sources',body,key=k)
    check(receipt['digest'] == hashlib.sha256(raw).hexdigest(), "source digest")
    check(client.call('library/sources',body,key=k)==receipt, 'same source command')
    return receipt['id']


def exercise(owner, stranger, admin, b=None):
    missing = (404, "NOT_FOUND")
    invalid = (422, "FILE_REJECTED")
    stale = (412, "VERSION_CHANGED")
    first = None
    for t, name, example, revised in samples():
        body = doc(t,name,example)
        command = key()
        registered = owner.call('library',body,key=command)
        ident = registered['id']
        url = 'library/'+ident
        check(owner.call('library',body,key=command,node=b)==registered,'first replay')
        owner.call('library',{**body,'name':'同键异文'},key=command,error=(409,'KEY_CONFLICT'))
        entry = owner.call(url+'/points/1')
        check(entry['content']==body['content'] and entry['version']==1 and entry['versionLabel']=='V1.0.0', t+' first read')
        stranger.call(url,error=missing)
        admin.call(url+'/points/1',error=missing)
        check(revised!=example,t+' revised content')
        newer = doc(t,name+'（二版）',revised)
        newer.update(description="二版说明",publish=False,reason='')
        draft=owner.call(url+'/points',newer,key=key(),seq=1,node=b)
        check(draft['seq']==2 and owner.call(url+'/points/2')['version'] is None,t+' draft')
        newer.update(publish=True,reason="补充说明")
        owner.call(url+'/points',newer,key=key(),seq=1,error=stale)
        stranger.call(url+'/points',newer,key=key(),seq=2,error=missing)
        k=key()
        receipt=owner.call(url+'/points',newer,key=k,seq=2)
        q=dict(operationId='savePersonal',scope=ident,key=k)
        check(owner.call("commands/lookup",q,node=b)['result']==receipt,'lost response')
        stranger.call('commands/lookup',q,error=missing)
        check(owner.call(url+'/points',newer,key=k,seq=2,node=b)==receipt,'version replay')
        check([x['version'] for x in owner.call(url)['points']]==[2,None,1],t+' version numbers')
        check(owner.call(url+'/points/1')==entry and owner.call(url+'/points/3')['content']==newer['content'],
              t+' immutable version and comparison')
        if first is None:
            first=ident
        print('PASS', t, name, 'create/read/draft/conflict/v2/compare', flush=True)
    check(not any(item['id']==first for item in stranger.call('library')['items']), 'foreign list')
    simple=doc('01.01','个人文档','# 权限')
    independent=stranger.call('library',simple,key=key())['id']
    owner.call('library/'+independent,error=missing)
    owner.call('library',doc('02.01','空表','[]'),key=key(),error=invalid)
    owner.call('library',doc('05.01','空规则','[{}]'),key=key(),error=invalid)
    owner.call('library',doc('10.01','错误类型','xx'),key=key(),error=(400,'INVALID_INPUT'))
    ref=dict(asset=first,version=1,purpose='runtime')
    dependent=owner.call('library',{**simple,'links':[ref]},key=key())['id']
    pinned=owner.call('library/'+dependent+'/points/1')['links'][0]
    check(pinned['version']==1 and pinned['versionLabel']=='V1.0.0','fixed target')
    fp='library/'+dependent+'/points'
    for i,(level,label) in enumerate([('feature','V1.1.0'),('patch','V1.1.1'),('major','V2.0.0')],1):
        change=dict(simple,description=level,changeKind=level,reason='')
        token=key()
        saved=owner.call(fp,change,seq=i,key=token)
        owner.call(fp,dict(change,changeKind='major' if level!='major' else 'feature'),seq=i,key=token,
                   node=b,error=(409,'KEY_CONFLICT'))
        check(owner.call(fp,change,seq=i,node=b,key=token)==saved,'same release replay')
        point=owner.call(fp+'/'+str(i+1),node=b)
        check(point['versionLabel']==label and point['reason'],'version and fallback reason')
        check(next(x for x in owner.call('library')['items'] if x['id']==dependent)['versionLabel']==label,'directory label')
    print('PASS release increments, scope fingerprint, labels, fixed links and reason',flush=True)
    owner.call('library',{**simple,'links':[{**ref,'version':3}]},key=key(),error=(409,'DEPENDENCY_CONFLICT'))
    owner.call('library',{**simple,'links':[{**ref,'asset':independent}]},key=key(),error=missing)
    raw=b'\x00\xff\x02\x03'
    first_source=receive(owner,'资料/二进制.bin',raw)
    other=receive(owner,'资料/二进制.bin',raw+b'2')
    stranger.call('library/sources/'+first_source,error=missing)
    content=copy.deepcopy(simple['content'])
    content['files'].append(dict(path='资料/二进制.bin',kind='binary',body='',source=first_source,member=''))
    binary={**simple,'content':content}
    stranger.call('library',binary,key=key(),error=missing)
    saved=owner.call('library',binary,key=key())
    url='library/'+saved['id']
    content['files'][1]['body']='forged'
    owner.call(url+'/points',binary,key=key(),seq=1,error=invalid)
    content['files'][1].update(body='',source=other)
    content['imports'].append(dict(source=first_source,mapping='此前导入的说明'))
    owner.call(url+'/points',binary,key=key(),seq=1)
    check(owner.call(url+'/points/1')['content']['files'][1]['source']==first_source,'old binary retained')
    for _ in range(2):
        owner.call(url+'/copies',dict(key='2'),key=key())
    check(owner.call(url+'/points/2')['replicated'],'same-name copies')
    check(base64.b64decode(owner.call('library/sources/'+first_source)['content'])==raw,'byte exact')
    for name,valid in [('folder/index.md',True),('../escape.md',False)]:
        archive=io.BytesIO()
        with zipfile.ZipFile(archive,'w',zipfile.ZIP_DEFLATED) as z:
            z.writestr(name,'hello')
        source=receive(owner,'原始资料.zip',archive.getvalue())
        path='library/sources/'+source
        if valid:
            check(owner.call(path+'?unpack=true')['entries'][0]['path']==name,'zip member')
            content['files']=[dict(path=name,body='hello',kind='text',source=source,member=name)]
            content['entry']=name
            owner.call('library',binary,key=key())
        else:
            owner.call(path+'?unpack=true',error=invalid)
        check(base64.b64decode(owner.call(path)['content'])==archive.getvalue(),'retained archive')
    print("PASS personal assets, owner isolation, links, immutable sources, ZIP, binary and replica",flush=True)


def guards(owner, other, sql, b, race, primary, backup):
    def run(statement, error=False):
        return sql(statement,user="sunmao_identity",fail=error)
    for table in ['library_source','library_asset','library_snapshot','library_copy','library_origin','library_dependency']:
        run('DELETE FROM '+table, 'permission denied')
    run("UPDATE library_snapshot SET change_kind='major'",'permission denied')
    run("UPDATE asset_revision SET change_kind='major'",'permission denied')
    run('UPDATE library_source SET raw_size=0', 'permission denied')
    run('UPDATE library_snapshot SET frozen=false', 'incomplete or frozen')
    run("""INSERT INTO library_origin(org_id,owner_user_id,snapshot_id,source_id,created_by)
           SELECT org_id,owner_user_id,snapshot_id,source_id,created_by FROM library_origin LIMIT 1""",'frozen')
    run("UPDATE iam_account SET enabled=false,deleted_at=now(),deleted_by=id WHERE login_name='librarian'",'library owner')
    run("""INSERT INTO library_origin(org_id,owner_user_id,snapshot_id,source_id,created_by)
        SELECT org_id+1,owner_user_id,snapshot_id,source_id,created_by FROM library_origin LIMIT 1""",'query returned no rows')
    bad = doc('01.01','并发核验','初始值')
    ref=owner.call('library',bad,key=key())['id']
    path='library/'+ref
    def receipt_count():
        return sql("SELECT count(*) FROM audit_command WHERE action IN ('savePersonal','createPersonal')")
    receipts=receipt_count()
    objects=set(primary.iterdir())
    points=owner.call(path)['points']
    invalid=(400,'INVALID_INPUT')
    owner.call('library',dict(bad,changeKind='feature'),key=key(),error=invalid)
    owner.call(path+'/points',dict(bad,changeKind='patch',publish=False),key=key(),seq=1,error=invalid)
    owner.call(path+'/points',dict(bad,changeKind='typo'),key=key(),seq=1,error=invalid)
    check(set(primary.iterdir())==objects and owner.call(path)['points']==points and receipt_count()==receipts,
          'invalid change kind must not stage bytes or allocate versions')
    print('PASS invalid release levels leave volume and snapshots unchanged', flush=True)
    stale=(412,'VERSION_CHANGED')
    failed=(503,'AUDIT_UNAVAILABLE')
    def save(seq, publish, **kwargs):
        return owner.call(path+'/points',{**bad,'publish':publish,'description':key()},seq=seq,key=key(),**kwargs)
    race(sql,(lambda:save(1,False),False),lambda:save(1,True,error=stale,node=b))
    race(sql,(lambda:save(2,False,error=failed),True),lambda:save(2,True,node=b))
    race(sql,(lambda:save(3,True),False),lambda:save(3,False,error=stale,node=b))
    check([p['version'] for p in owner.call(path)['points']]==[3,2,None,1],'competing saves')
    check(sql(f"SELECT count(*) FROM audit_command WHERE resource_key='{ref}' AND action='savePersonal'")=='3',
          'rolled back or rejected saves do not acquire receipts')
    check(sql("SELECT count(*) FROM audit_command WHERE response_body::text LIKE '%家庭群组%'")=='0','no original in receipt')
    copy=sql("""SELECT a.public_id||' '||s.revision_key||' '||s.body_ref FROM library_snapshot s
        JOIN library_asset a ON s.org_id=a.org_id AND a.id=s.asset_id
        JOIN library_copy c ON c.org_id=s.org_id AND c.snapshot_id=s.id LIMIT 1""").split()
    snap='library/'+copy[0]+'/points/'+copy[1]
    before=owner.call(snap)
    original=(primary/copy[2]).read_bytes()
    (primary/copy[2]).write_text("损坏")
    check(owner.call(snap)==before,'recover from actual replica')
    (backup/copy[2]).write_text("另一个无效副本")
    owner.call(snap,error=(503,'LOCATION_UNKNOWN'))
    (primary/copy[2]).write_bytes(original)
    (backup/copy[2]).write_bytes(original)
    check(owner.call(snap)==before,'primary restored')
    print("PASS library database grants, frozen snapshots, concurrent commit/rollback and replica loss",flush=True)


def owner_races(sql, person, wait_for):
    """Exercise the legacy client's SQL and V4 receipt competing for the same owner."""
    from concurrent.futures import ThreadPoolExecutor

    for n, (deleting, rollback) in enumerate([(False, False), (False, True), (True, False), (True, True)]):
        login = 'retire' + str(n)
        person(login)
        uid = int(sql(f"SELECT id FROM iam_account WHERE login_name='{login}'"))
        delete = f"UPDATE iam_account SET enabled=false,deleted_at=now(),deleted_by=id WHERE id={uid};"
        add = f"""INSERT INTO library_source(org_id,owner_user_id,public_id,file_path,source_name,
                    raw_digest,raw_size,volume_ref,digest,byte_count,created_by)
                  VALUES(17,{uid},gen_random_uuid(),'entry.txt','test',repeat('a',64),1,
                         gen_random_uuid(),repeat('b',64),4,{uid});"""
        first,second=(delete,add) if deleting else (add,delete)
        rejection=False if rollback else 'inactive owner' if deleting else 'library owner'
        with ThreadPoolExecutor(2) as pool:
            one=pool.submit(sql, "BEGIN;"+first+" SELECT pg_sleep(1.8);"+("ROLLBACK;" if rollback else "COMMIT;"))
            wait_for(lambda:sql("SELECT count(*) FROM pg_stat_activity WHERE wait_event='PgSleep'")=="1")
            two=pool.submit(sql,second,fail=rejection)
            wait_for(lambda:sql("""SELECT count(*) FROM pg_stat_activity a JOIN pg_stat_activity b
                 ON b.pid=ANY(pg_blocking_pids(a.pid)) WHERE b.wait_event='PgSleep'
                 AND a.wait_event_type='Lock'""")=="1")
            one.result()
            two.result()
        removed=deleting!=rollback
        check(sql(f"""SELECT (deleted_at IS NOT NULL)::int,(SELECT count(*) FROM library_source
                       WHERE owner_user_id={uid}) FROM iam_account WHERE id={uid}""")==
              ("1|0" if removed else "0|1"), "retirement and receipt must be mutually exclusive")
    print('PASS four receipt and retirement lock waits on source-only accounts', flush=True)


def invalid_inputs(owner):
    invalid=(422,"FILE_REJECTED")
    bad={
        '01.02':'[{"标准名":"A","定义":"甲"},{"标准名":"A","定义":"乙"}]',
        '01.03':'[{"对象":"A","定义":"甲","关系":"从属","目标对象":"缺失"}]',
        '02.01':'[{"表名":"a","字段名":"id"},{"表名":"a","字段名":"id"}]',
        '02.02':'[{"代码":"1","名称":"甲"},{"代码":"1","名称":"乙"}]',
        '03.02':'flowchart LR',
        '03.03':'[{"规则编号":"a","条件":"真","动作":"通过","优先级":"-2"}]',
        '03.05':'openapi: 3.0.3\npaths: {}',
        '05.03':'---\nname: example\ndescription: [1,2]\n---\n\n说明',
        '08.01':'[{"仓库":"release","完整提交号":"main"}]',
        '08.03':'[{"制品":"release","版本":"1","摘要":"unknown"}]',
    }
    for category,raw in bad.items():
        owner.call('library',doc(category,'不合格数据',raw),key=key(),error=invalid)
    missing='---\nname: example\ndescription: 来源检查\n---\n\n[使用说明](docs/manual.md)'
    owner.call('library',doc('05.03','缺少相对引用',missing),key=key(),error=invalid)
    source=receive(owner,'branch.txt',b'main')
    branch=doc('08.01','未固定的分支','main')
    branch['content']['files'][0].update(kind='text',source=source,path='branch.txt')
    branch['content']['entry']='branch.txt'
    owner.call('library',branch,key=key(),error=invalid)
    owner.call('library',{**branch,'publish':False},key=key())
    for example in ['# 请求说明\n\n[使用文档](guide.md)', '# 接口说明\n\n```json\n{"ok":true}\n```']:
        owner.call('library',doc('03.05','带示例的说明',example),key=key())
    for t,path,original,invalidated in [
        ('03.02','flow.mmd','flowchart LR\nA --> B','flowchart LR'),
        ('03.05','api.yaml','openapi: 3.0.3\npaths:\n  /a:\n    get: {}','openapi: 3.0.3\npaths: {}')]:
        source=receive(owner,path,original.encode())
        form=doc(t,'可编辑的原生文本',original)
        form['content']['files'][0].update(kind='text',path=path,source=source)
        form['content']['entry']=path
        ident=owner.call('library',form,key=key())['id']
        form['content']['files'][0]['body']=invalidated
        owner.call('library/'+ident+'/points',form,seq=1,key=key(),error=invalid)
        check(owner.call('library/'+ident+'/points/1')['content']['files'][0]['body']==original,'invalid edit retained')
    # Two individually acceptable archives must also satisfy the combined expansion budget.
    zipped=doc('01.01','目录总量','# 目录')
    for i in (1,2):
        stream=io.BytesIO()
        with zipfile.ZipFile(stream,'w',zipfile.ZIP_DEFLATED) as z:
            z.writestr(str(i)+'.bin',bytes(6300000))
        source=receive(owner,'batch.zip',stream.getvalue())
        zipped['content']['files'].append(dict(path=str(i)+'.bin',source=source,
                                                kind='binary',member=str(i)+'.bin',body=''))
    owner.call('library',zipped,key=key(),error=invalid)
    print('PASS server rejects invalid structures, missing skill file, floating repository and excessive ZIP set',flush=True)
