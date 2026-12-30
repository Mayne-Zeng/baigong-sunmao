"""M03: two dedicated APFS disk images, two nodes, a disposable PostgreSQL and synthetic identities."""
import contextlib
import hashlib
import os
from pathlib import Path
import runpy
import tempfile

product = runpy.run_path(str(Path(__file__).with_name("verify-product.py")))
h = product["h"]
Client, check, run, key, port, java, race = (product[k] for k in ("Client","check","run","key","port","java","race"))
missing, stale = product["missing"], product["stale"]
storage, location = (503,"STORAGE_UNAVAILABLE"), (503,"LOCATION_UNKNOWN")


@contextlib.contextmanager
def volume(root, name, env):
    image = root/(name+".sparseimage")
    mount = root/name
    run("hdiutil","create","-size","160m","-type","SPARSE","-fs","APFS","-volname","Sunmao"+name,image)
    def attach():
        run("hdiutil","attach",image,"-nobrowse","-mountpoint",mount)
        check(os.path.ismount(mount), "independent volume required")
    attach()
    try:
        uid = key()
        (mount/".sunmao-volume").write_text(uid)
        source = h["output"]("df",mount).splitlines()[-1].split()[0]
        env.update({"SUNMAO_"+name+"_DIR":str(mount),"SUNMAO_"+name+"_SOURCE":source,"SUNMAO_"+name+"_ID":uid})
        yield mount, attach
    finally:
        if os.path.ismount(mount):
            run("hdiutil","detach",mount)


def database_guards(sql):
    def runtime(statement,fail=False):
        return sql(statement,user="sunmao_identity",fail=fail)
    for table in ["storage_object","asset_manifest","asset_file","asset_revision","asset_dependency",
                  "asset_location","asset_recovery","product_asset_listing"]:
        runtime("DELETE FROM "+table,fail="permission denied")
        runtime("UPDATE "+table+" SET org_id=org_id",fail="permission denied")
    for table in ["asset_revision","asset_manifest"]:
        runtime("UPDATE "+table+" SET frozen=false",fail="immutable snapshot")
    runtime("""INSERT INTO asset_file SELECT org_id,product_id,asset_ref,asset_manifest_id,'other',
        storage_object_id,created_at,created_by FROM asset_file LIMIT 1""",fail="immutable snapshot")
    runtime("""INSERT INTO asset_dependency SELECT org_id,product_id,asset_ref,revision_key,12,target_asset_ref,
        target_revision_key,purpose,condition_ref,locator_ref,created_at,created_by FROM asset_dependency LIMIT 1""",
        fail="immutable snapshot")
    for bad in ["org_id+1,product_id,asset_ref","org_id,product_id+1000,asset_ref","org_id,product_id,gen_random_uuid()"]:
        runtime("""INSERT INTO asset_recovery(org_id,product_id,asset_ref,asset_draft_id,point_no,asset_manifest_id,created_by)
            SELECT """+bad+",asset_draft_id,99,asset_manifest_id,created_by FROM asset_recovery LIMIT 1",fail="foreign key")
    new="""INSERT INTO asset_manifest(org_id,product_id,asset_ref,public_id,digest,entry_path,created_by)
        SELECT org_id,product_id,asset_ref,gen_random_uuid(),digest,entry_path,created_by FROM asset_manifest ORDER BY id LIMIT 1;"""
    freeze="UPDATE asset_manifest SET frozen=true WHERE NOT frozen;"
    runtime(new,fail="incomplete manifest")
    runtime("BEGIN;"+new+freeze+"COMMIT;",fail="incomplete manifest")
    runtime("BEGIN;"+new+"""INSERT INTO asset_file(org_id,product_id,asset_ref,asset_manifest_id,
        relative_path,storage_object_id,created_by) SELECT m.org_id,m.product_id,m.asset_ref,m.id,'attachment',
        f.storage_object_id,m.created_by FROM asset_manifest m JOIN asset_file f ON f.asset_ref=m.asset_ref
        WHERE NOT m.frozen LIMIT 1;"""+freeze+"COMMIT;",fail="incomplete manifest")
    # The other session must never be able to append to a parent that is still invisible.
    import concurrent.futures
    with concurrent.futures.ThreadPoolExecutor(2) as pool:
        for end in ["ROLLBACK","COMMIT"]:
            for parent, child in [
                (new+"""INSERT INTO asset_file(org_id,product_id,asset_ref,asset_manifest_id,
                  relative_path,storage_object_id,created_by) SELECT m.org_id,m.product_id,m.asset_ref,m.id,'index.md',
                  f.storage_object_id,m.created_by FROM asset_manifest m JOIN asset_file f ON f.asset_ref=m.asset_ref
                  WHERE NOT m.frozen LIMIT 1;"""+freeze,
                 """INSERT INTO asset_file SELECT org_id,product_id,asset_ref,
                  (SELECT lastval.last_value FROM pg_sequences lastval WHERE schemaname='iam' AND sequencename='asset_manifest_id_seq'),'late',storage_object_id,created_at,created_by
                  FROM asset_file ORDER BY asset_manifest_id LIMIT 1"""),
                ("""INSERT INTO asset_revision(org_id,product_id,asset_ref,public_id,revision_key,asset_manifest_id,reason,created_by)
                  SELECT r.org_id,r.product_id,r.asset_ref,gen_random_uuid(),99,r.asset_manifest_id,'隔离核对',r.created_by
                  FROM asset_revision r JOIN asset_dependency d ON d.asset_ref=r.asset_ref LIMIT 1;
                  UPDATE asset_revision SET frozen=true WHERE revision_key=99;""",
                 """INSERT INTO asset_dependency SELECT org_id,product_id,asset_ref,99,12,target_asset_ref,
                  target_revision_key,purpose,condition_ref,locator_ref,created_at,created_by
                  FROM asset_dependency LIMIT 1""")]:
                future=pool.submit(runtime,"BEGIN;"+parent+"SELECT pg_sleep(1);"+end+";")
                product["wait_for"](lambda:sql("SELECT count(*) FROM pg_stat_activity WHERE wait_event='PgSleep'")=="1")
                runtime(child,fail="immutable snapshot")
                future.result()
                runtime(child,fail="immutable snapshot")
    print("V3: runtime grants, cross-scope constraints, incomplete and concurrent late inserts passed",flush=True)


def interrupted_write(sql,root,attempt):
    import concurrent.futures
    marker=root/".sunmao-volume"
    original=marker.read_text()
    sql("""CREATE FUNCTION delay_storage() RETURNS trigger LANGUAGE plpgsql AS $$
       BEGIN PERFORM pg_sleep(1); RETURN NEW; END $$;
       CREATE TRIGGER delay_storage BEFORE INSERT ON audit_success FOR EACH ROW EXECUTE FUNCTION delay_storage();""")
    try:
        with concurrent.futures.ThreadPoolExecutor(1) as pool:
            answer=pool.submit(attempt)
            product["wait_for"](lambda: sql("SELECT count(*) FROM pg_stat_activity WHERE wait_event='PgSleep'")=="1")
            marker.write_text(key())
            answer.result()
    finally:
        marker.write_text(original)
        sql("DROP TRIGGER delay_storage ON audit_success; DROP FUNCTION delay_storage();")


def exercise(a,b,sql,admin,secret,primary,secondary):
    def person(login,name,owner=False):
        initial=key()
        info=admin.call("people",dict(loginName=login,displayName=name,kind="personal",ownerRef="new",initialPassword=initial))
        if owner:
            admin.call("people/"+info["id"]+"/roles",dict(systemRole="member",businessRoles=["product"],
                       reason="产品维护",confirmed=True),key=key(),seq=info["seq"])
        c=Client(a)
        c.login(login,initial)
        c.ref=c.call("session/password",dict(newPassword=secret))["personId"]
        return c
    lead=person("producer","陈晴",True)
    peer=person("helper","王华")
    member=person("member","苏宁")
    def create(name):
        return lead.call("products",dict(name=name,scope="产品原件",productId=key()),key=key())["id"]
    p=create("群组管理")
    other=create("异地办理")
    url="products/"+p
    def assign(user,role):
        lead.call(url+"/members",dict(person=user.ref,role=role,confirmed=True),seq=lead.call(url)["seq"],key=key())
    assign(peer,"editor")
    assign(member,"member")
    def file(c,x,body,**kwargs):
        return c.call("files?productId="+p+"&assetId="+x,body.encode(),key=kwargs.pop("key",key()),**kwargs)
    def plan(c,x,text,more=(),**kwargs):
        f=file(c,x,text)
        files=[dict(fileRef=f["id"],digest=f["digest"],relativeName="index.md"),*more]
        body=dict(productId=p,assetId=x,entry="index.md",files=files)
        return c.call("asset-manifests",body,key=key(),**kwargs),files
    def register(c,category,name,text,edges=(),extra=None):
        x=key()
        more=[]
        if extra:
            f=file(c,x,extra)
            more.append(dict(relativeName="SKILL.md",fileRef=f["id"],digest=f["digest"]))
        m,files=plan(c,x,text,more)
        body=dict(productId=p,name=name,category=category,sourceNamespace="local",sourceKey=m["id"],dependencies=edges)
        k=key()
        result=c.call("assets",body,key=k)
        check(c.call("assets",body,key=k,node=b)==result and result["id"]==x,"first revision replay")
        c.call("assets",body,key=key(),error=(409,"SOURCE_CONFLICT"))
        return x,files

    ref=key()
    admin.call("files?productId="+p+"&assetId="+ref,b"not allowed",key=key(),error=missing)
    file(lead,ref,"\0",error=(422,"FILE_REJECTED"))
    k=key()
    interrupted_write(sql,primary[0],lambda:file(lead,ref,"one",key=k,error=storage))
    unknown=dict(operationId="stageFile",scope="collection.stageFile",key=k)
    check(lead.call("commands/lookup",unknown,node=b)["state"]=="unknown","interrupted registration")
    check(sql("SELECT count(*) FROM storage_object")=="0","no phantom file")
    token=file(lead,ref,"one",key=k)
    check(file(lead,ref,"one",key=k,node=b)==token,"stage replay")
    file(lead,ref,"two",key=k,error=(409,"KEY_CONFLICT"))
    bad=dict(fileRef=token["id"],relativeName="../x",digest=token["digest"])
    plan(lead,ref,"another",[bad],error=(422,"FILE_REJECTED"))
    plan(lead,ref,"another",[dict(bad,relativeName="x",digest="bad")],error=(422,"FILE_REJECTED"))
    plan(lead,key(),"another",[dict(bad,relativeName="x")],error=missing)
    data="    群组人数上限\n"+"成员定义  "*12000+"\n  "
    x,files=register(member,"knowledge","成员字典",data)
    target="assets/"+x
    r=target+"/revisions/1"
    file_path="files/"+files[0]["fileRef"]
    context="?assetId="+x+"&revision=1"
    for path in [target,r,r+"/original",file_path+context,file_path+"/content"+context]:
        admin.call(path,error=missing)
    check(not admin.call("assets")["items"],"no discovery")
    check(peer.call(file_path+context)["digest"]==hashlib.sha256(data.encode()).hexdigest(),"exact bytes")
    raw=""
    while True:
        page=member.call(file_path+"/content"+context+"&offset="+str(len(raw)))
        raw+=page["text"]
        if not page.get("nextOffset"): break
    check(raw==data,"long original")
    for category in ("model","spec","rule","test","agent","tool"):
        register(lead,category,"成员字典",category+" 正文")
    edges=[dict(assetId=x,revision="1",purpose=t,conditionRef="always",locatorRef="row-1")
           for t in ("runtime","verification","history")]
    skill,entries=register(lead,"skill","成员检查","使用说明",edges,"# 原生入口")
    path="assets/"+skill
    check(len(peer.call("assets?filterRef="+p)["items"])==8,"eight categories")
    check(not lead.call("assets?filterRef="+other)["items"],"product scope")
    check(member.call("assets/search",dict(term="人数上限",scopeRef=p))["items"][0]["id"]==x,"search body")
    check(len(peer.call("assets/search",dict(term="知识",scopeRef=p))["items"])==1,"authorized category")
    check(peer.call(path+"/revisions/1")["dependencies"]==[dict(e,versionLabel="V1.0.0") for e in edges],"three dependency types")
    member.call(path+"/drafts",dict(baseRev="1"),seq=1,key=key(),error=missing)
    print("R02a: eight categories, UTF-8, product and file scope, search and fixed dependencies passed",flush=True)

    m,changed=plan(peer,skill,"新的说明",entries[1:])
    start=dict(contentRef=m["id"],baseRev="1")
    assign(peer,"member")
    peer.call(path+"/drafts",start,key=key(),seq=1,error=missing)
    assign(peer,"editor")
    d=peer.call(path+"/drafts",start,key=key(),seq=1)["id"]
    draft="asset-drafts/"+d
    check(lead.call(draft)["points"][0]["id"]=="1","initial recovery point")
    member.call(draft,error=missing)
    m2,_=plan(lead,skill,"再次保存",entries[1:])
    edit=dict(action="save",reason="manual",contentRef=m2["id"])
    def update(seq,**kwargs):
        return lead.call(draft,edit,seq=seq,key=key(),**kwargs)
    race(sql,(lambda:update(1),False),lambda:update(1,node=b,error=stale))
    race(sql,(lambda:update(2,error=(503,"AUDIT_UNAVAILABLE")),True),lambda:update(2,node=b))
    recovered=peer.call(draft,dict(action="restore",pointId="2"),seq=3,key=key())
    check(recovered["seq"]==4 and lead.call(draft)["contentRef"]==m["id"],"recovery")
    seal=dict(changeKind="patch",draftId=d,draftSeq=4,manifestRef=m["id"],reason="更新说明",dependencies=edges)
    lead.call(path+"/revisions",dict(seal,draftSeq=2),seq=2,key=key(),error=stale)
    lead.call(path+"/revisions",dict(seal,draftSeq=3,manifestRef=m2["id"]),seq=2,key=key(),error=stale)
    k=key()
    result=peer.call(path+"/revisions",seal,key=k,seq=2)
    check(result["revision"]=="2" and peer.call(path+"/revisions",seal,key=k,seq=2,node=b)==result,"seal replay")
    check(peer.call("commands/lookup",dict(key=k,operationId="revise",scope=skill))["result"]==result,"fixed receipt")
    check(lead.call(path+"/revisions/1/original")["content"]["index.md"]=="使用说明","unchanged history")
    check(lead.call(path+"/revisions/2/original")["content"]["index.md"]=="新的说明","new version")
    check(lead.call(path+"/revisions/2")["files"][0]["fileId"]==entries[1]["fileRef"],"unchanged attachment")
    rework,restored_files=plan(lead,skill,"使用说明",entries[1:])
    restored=lead.call(path+"/drafts",dict(baseRev="1",contentRef=rework["id"]),key=key(),seq=3)
    check(lead.call("asset-drafts/"+restored["id"])["baseRev"]=="1","historic base")
    latest=lead.call(path+"/revisions",dict(seal,changeKind="major",draftId=restored["id"],draftSeq=1,manifestRef=rework["id"]),
        key=key(),seq=4)
    check(latest["revision"]=="3" and lead.call(path+"/revisions/3")["dependencies"]==[dict(e,versionLabel="V1.0.0") for e in edges],"historic edges")
    check([v["versionLabel"] for v in lead.call(path)["revisions"]]==["V1.0.0","V1.0.1","V2.0.0"],"product release labels")
    check(peer.call("commands/lookup",dict(key=k,operationId="revise",scope=skill))["result"]==result,"fixed replay with new head")
    check(lead.call(path+"/revisions/2/original")["content"]["index.md"]=="新的说明","fixed v2")
    print("Historical editing, inherited edges and fixed seal receipt after next revision passed")
    print("R02b: two actual lock waits, rollback, recovery, immutable revisions and reuse passed",flush=True)

    public=url+"/public-assets"
    member.call(public,dict(assetId=x,listed=True),seq=lead.call(url)["seq"],key=key(),error=missing)
    for decision in (True,False,True):
        peer.call(public,dict(assetId=x,listed=decision),key=key(),seq=lead.call(url)["seq"])
        check(member.call(target)["shared"]==decision,"public visibility")
    check(len(lead.call(target)["listings"])==3,"listing history")
    at=dict(revision="1",provider="local",digest=lead.call(r)["digest"])
    verify=dict(assetId=x,revision="1")
    primary_dir,attach=primary
    backup,_=secondary
    obj=files[0]["fileRef"]
    (backup/obj).write_text("同号异文")
    lead.call(target+"/locations",at,key=key(),seq=1,error=location)
    check((backup/obj).read_text()=="同号异文" and not lead.call(r)["backup"],"reject without overwrite")
    (backup/obj).unlink()
    lead.call(target+"/locations",at,key=key(),seq=1)
    check(peer.call("external-assets/resolve",verify)["available"],"local secondary")
    check((backup/obj).read_text()==data,"verified replica bytes")
    (backup/obj).write_text("损坏")
    lead.call("external-assets/resolve",verify,error=location)
    check(member.call(r+"/original")["content"]["index.md"]==data,"primary remains usable")
    (backup/obj).write_text(data)
    (primary_dir/".sunmao-volume").write_text(key())
    file(lead,key(),"拒绝错卷",error=storage)
    peer.call(path+"/revisions/1",error=storage)
    hidden=peer.call("assets/search",dict(term="技能",scopeRef=p))
    check(hidden["unavailable"] and not hidden["items"],"no missing files through category search")
    check(lead.call(r+"/original")["content"]["index.md"]==data,"registered replacement")
    assign(member,"none")
    member.call(r+"/original",error=missing)
    member.call("external-assets/resolve",verify,error=missing)
    assign(member,"member")
    (primary_dir/".sunmao-volume").write_text(entries_volume:=sql("SELECT volume_ref FROM storage_object LIMIT 1"))
    check(peer.call(path+"/revisions/1")["sealed"],"return to service")
    expected_source=h["output"]("df",primary_dir).splitlines()[-1].split()[0]
    run("hdiutil","detach",primary_dir)
    primary_dir.mkdir(exist_ok=True)
    (primary_dir/".sunmao-volume").write_text(entries_volume)
    file(lead,key(),"拒绝未挂载目录",error=storage)
    check(len(list(primary_dir.iterdir()))==1,"no substitution of host directory")
    (primary_dir/".sunmao-volume").unlink()
    attach()
    check(h["output"]("df",primary_dir).splitlines()[-1].split()[0]==expected_source,
          "device changed on remount; confirm the original volume and repeat without concurrent mount operations")
    check(len(lead.call("assets")["items"])==8,"reopen after remount")
    check(sql("SELECT count(*) FROM audit_command WHERE response_body::text LIKE '%成员定义%'")=="0","redacted")
    print("R02c: listing history, local matching replica, conflict, missing volume, revocation and remount passed",flush=True)
    return p


def upgrade(previous, personal=False):
    library=runpy.run_path(str(Path(__file__).with_name("verify-library.py")))
    home=Path.cwd()/".local"
    home.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=home) as tmp,h["database"]() as (query,mapped,owner,runtime),contextlib.ExitStack() as stack:
        root=Path(tmp)
        deploy=key()
        (root/"permit").write_text(deploy)
        env={**os.environ,"SUNMAO_IDENTITY_PORT":mapped,"SUNMAO_IDENTITY_DB":"postgres","SUNMAO_ORG":"17",
             "SUNMAO_IDENTITY_PASSWORD":runtime,"SUNMAO_DEPLOYMENT":deploy,"SUNMAO_LOOPBACK_HTTP":"true","SUNMAO_IDENTITY_DIR":tmp}
        primary=stack.enter_context(volume(root,"ASSET",env))
        backup=stack.enter_context(volume(root,"REPLICA",env))
        migrate={**env,"SUNMAO_MIGRATOR":"postgres","SUNMAO_MIGRATOR_PASSWORD":owner}
        base=["java","-jar",previous]
        run(*base,"identity-migrate",env=migrate)
        password=key()
        run(*base,"identity-init",env={**env,"SUNMAO_OPERATOR":"verification","SUNMAO_INITIAL_LOGIN":"lead",
            "SUNMAO_INITIAL_NAME":"验收管理","SUNMAO_INITIAL_PASSWORD":password})
        def sql(statement,**kwargs):
            return query("SET search_path=iam,pg_catalog; "+statement,**kwargs)
        def node(name,jar=java):
            p=port()
            url="http://127.0.0.1:"+p
            stack.enter_context(h["server"]([*jar,"--spring.profiles.active=identity","--server.port="+p],
                                             env,root/name,url+"/api/v1/session"))
            return url
        old=node("v3",base)
        admin=Client(old)
        admin.login("lead",password)
        secret=key()
        admin.call("session/password",dict(newPassword=secret))
        initial=key()
        person=admin.call("people",dict(loginName="keeper",displayName="升级前负责人",kind="personal",ownerRef="new",initialPassword=initial))
        admin.call("people/"+person["id"]+"/roles",dict(systemRole="member",businessRoles=["product"],
            reason="原有资产",confirmed=True),key=key(),seq=person["seq"])
        c=Client(old)
        c.login("keeper",initial)
        c.call("session/password",dict(newPassword=secret))
        product=c.call("products",dict(name="原产品",scope="独立升级验证",productId=key()),key=key())["id"]
        ref=key()
        path="assets/"+ref
        def manifest(text,url):
            file=c.call("files?productId="+product+"&assetId="+ref,text.encode(),key=key(),node=url)
            files=[dict(fileRef=file["id"],digest=file["digest"],relativeName="index.md")]
            return c.call("asset-manifests",dict(productId=product,assetId=ref,entry="index.md",files=files),
                          key=key(),node=url)["id"]
        m=manifest("原产品第一版",old)
        c.call("assets",dict(productId=product,name="原有手册",category="knowledge",sourceNamespace="local",
                             sourceKey=m,dependencies=[]),key=key())
        r1=path+"/revisions/1"
        c.call(path+"/locations",dict(provider="local",revision="1",digest=c.call(r1)["digest"]),key=key(),seq=1)
        newer=manifest("原产品第二版",old)
        draft=c.call(path+"/drafts",dict(contentRef=newer,baseRev="1"),key=key(),seq=c.call(path)["seq"])
        c.call(path+"/revisions",dict(draftId=draft["id"],draftSeq=1,manifestRef=newer,
               reason="升级前修订",dependencies=[]),key=key(),seq=c.call(path)["seq"])
        pending=c.call(path+"/drafts",dict(contentRef=manifest("保留中的草稿",old),baseRev="2"),key=key(),seq=c.call(path)["seq"])
        def read(url):
            admin.call(path,error=missing,node=url)
            return [c.call(endpoint,node=url) for endpoint in
                (path,r1,r1+"/original",path+"/revisions/2/original","asset-drafts/"+pending["id"])]
        if personal:
            body=library['doc']('01.01','迁移样本','首版原文')
            token=key()
            receipt=c.call("library",body,key=token)
            asset="library/"+receipt["id"]
            old_point=c.call(asset+"/points/1")
        before=read(old)
        check(before[1]["backup"] and before[2]["content"]["index.md"]=="原产品第一版","V3 fixed source")
        run(*java,"identity-migrate",env=migrate)
        run(*java,"identity-validate",env=migrate)
        current=node("v4")
        def compatible():
            result=read(current)
            check(result[0].pop("versionLabel")=="V1.1.0","existing product label")
            check([item.pop("versionLabel") for item in result[0]["revisions"]]==["V1.0.0","V1.1.0"],"prior revisions")
            return result
        check(compatible()==before and read(old)==before,"full history and owner unchanged")
        if personal:
            new_point=c.call(asset+"/points/1",node=current)
            check(new_point.pop("versionLabel")=="V1.0.0" and new_point==old_point,"frozen initial content")
            check(c.call("library",body,key=token,node=current)==receipt,"same prior creation receipt")
            new=dict(body,changeKind="major",reason="",description="结构调整")
            c.call(asset+"/points",new,key=key(),seq=1,node=current)
            check(c.call(asset+"/points/2",node=old)["version"]==2,"legacy read after major")
            c.call(asset+"/points",dict(body,description="旧应用追加"),key=key(),seq=2,node=old)
            check(c.call(asset,node=current)["points"][0]["versionLabel"]=="V2.1.0","legacy increment after major")
            print("PASS V4 to V5 immutable history and replay, mixed writers after major",flush=True)
        else:
            check(not c.call("library",node=current)["items"],"no reassignment to personal assets")
        replacement=manifest("旧应用回退后仍能写稿",old)
        updated=c.call("asset-drafts/"+pending["id"],dict(action="save",reason="manual",contentRef=replacement),
                       key=key(),seq=pending["seq"],node=old)
        check(updated["seq"]==2 and c.call("asset-drafts/"+pending["id"],node=current)["contentRef"]==replacement,
              "V3 writer and V4 reader")
        check(compatible()[:4]==before[:4],"no published changes on draft save")
        print("PASS legacy to V5 existing owner, draft, revisions, backup, denied admin and old writer",flush=True)


def main():
    home=Path.cwd()/".local"
    home.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=home) as tmp,h["database"]() as (query,mapped,owner,runtime),contextlib.ExitStack() as stack:
        root=Path(tmp)
        deploy=key()
        (root/"permit").write_text(deploy)
        env={**os.environ,"SUNMAO_IDENTITY_PORT":mapped,"SUNMAO_IDENTITY_DB":"postgres","SUNMAO_ORG":"17",
             "SUNMAO_IDENTITY_PASSWORD":runtime,"SUNMAO_DEPLOYMENT":deploy,"SUNMAO_LOOPBACK_HTTP":"true","SUNMAO_IDENTITY_DIR":tmp}
        primary=stack.enter_context(volume(root,"ASSET",env))
        backup=stack.enter_context(volume(root,"REPLICA",env))
        migrate={**env,"SUNMAO_MIGRATOR":"postgres","SUNMAO_MIGRATOR_PASSWORD":owner}
        previous=os.environ.get("SUNMAO_V2_JAR")
        base=["java","-jar",previous] if previous else java
        run(*base,"identity-migrate",env=migrate)
        password=key()
        run(*base,"identity-init",env={**env,"SUNMAO_OPERATOR":"verification","SUNMAO_INITIAL_LOGIN":"lead",
            "SUNMAO_INITIAL_NAME":"验收管理","SUNMAO_INITIAL_PASSWORD":password})
        run(*java,"identity-migrate",env=migrate)
        run(*java,"identity-validate",env=migrate)
        def sql(statement,**kwargs):
            return query("SET search_path=iam,pg_catalog; "+statement,**kwargs)
        def node(name,jar=java):
            p=port()
            url="http://127.0.0.1:"+p
            stack.enter_context(h["server"]([*jar,"--spring.profiles.active=identity","--server.port="+p],
                                             env,root/name,url+"/api/v1/session"))
            return url
        if previous:
            check(Client(node("old",base)).login("lead",password)["state"]=="change_only","previous app read")
        a,b=node("a"),node("b")
        admin=Client(a)
        admin.login("lead",password)
        current,secret=key(),key()
        admin.call("session/password",dict(newPassword=current))
        p=exercise(a,b,sql,admin,secret,primary,backup)
        library=runpy.run_path(str(Path(__file__).with_name('verify-library.py')))
        def independent(login):
            initial=key()
            admin.call("people",dict(loginName=login,displayName=login,kind="personal",ownerRef="new",initialPassword=initial))
            person=Client(a)
            person.login(login,initial)
            person.ref=person.call("session/password",dict(newPassword=secret))["personId"]
            return person
        owner, other=independent('librarian'),independent('colleague')
        library['exercise'](owner,other,admin,b)
        library["invalid_inputs"](owner)
        library["owner_races"](sql,independent,h["wait_for"])
        library['guards'](owner,other,sql,b,race,primary[0],backup[0])
        if os.environ.get("SUNMAO_ASSET_UI")=="1":
            ui_port=port()
            ui="http://127.0.0.1:"+ui_port
            vite=["node","frontend/node_modules/vite/bin/vite.js"]
            if os.environ.get("SUNMAO_PRODUCT_DEV")=="1":
                vite+=["frontend"]
            else:
                vite+=["preview","frontend","--outDir","dist-identity"]
            stack.enter_context(h["server"]([*vite,"--mode","identity","--port",ui_port],
                {**os.environ,"SUNMAO_BACKEND_PORT":a.rsplit(":",1)[1]},root/"vite",ui))
            run("node","frontend/identity/assets.mjs",env={**os.environ,"SUNMAO_UI":ui,
                "SUNMAO_TEST_PASSWORD":secret,"SUNMAO_TEST_PRODUCT":p})

            run("node","frontend/identity/library.mjs",env={**os.environ,"SUNMAO_UI":ui,
                "SUNMAO_TEST_PASSWORD":secret})
        database_guards(sql)


if __name__=="__main__":
    if os.environ.get("SUNMAO_V4_JAR"):
        upgrade(os.environ["SUNMAO_V4_JAR"],True)
    if os.environ.get("SUNMAO_V3_JAR"):
        upgrade(os.environ["SUNMAO_V3_JAR"])
    main()
