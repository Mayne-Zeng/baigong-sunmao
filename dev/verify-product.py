"""M02. Only disposable PostgreSQL, synthetic accounts and loopback services."""
import concurrent.futures
import contextlib
import os
from pathlib import Path
import runpy
import subprocess
import tempfile

h = runpy.run_path(str(Path(__file__).with_name("verify-identity.py")))
Client, check, run, key, port, wait_for, java = (h[k] for k in
    ("Client", "check", "run", "random_key", "port", "wait_for", "JAVA"))
missing = (404, "NOT_FOUND")
stale = (412, "VERSION_CHANGED")
duplicate = (409, "DUPLICATE")
held = (503, "HOLD_REQUIRED")


def race(sql, first, second):
    sql("""CREATE SEQUENCE product_race;
        GRANT USAGE ON product_race TO sunmao_identity;
        CREATE FUNCTION wait_at_audit() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
          IF nextval('product_race')=1 THEN
            PERFORM pg_sleep(1.5);
            IF TG_ARGV[0]='rollback' THEN RAISE EXCEPTION 'rollback'; END IF;
          END IF;
          RETURN NEW;
        END $$;
        CREATE TRIGGER pause_product BEFORE INSERT ON audit_success FOR EACH ROW
        EXECUTE FUNCTION wait_at_audit('""" + ("rollback" if first[1] else "commit") + "');")
    try:
        with concurrent.futures.ThreadPoolExecutor(2) as pool:
            one = pool.submit(first[0])
            wait_for(lambda: sql("SELECT count(*) FROM pg_stat_activity WHERE wait_event='PgSleep'") == "1")
            two = pool.submit(second)
            wait_for(lambda: sql("""SELECT count(*) FROM pg_stat_activity a JOIN pg_stat_activity b
                ON b.pid=ANY(pg_blocking_pids(a.pid)) WHERE b.wait_event='PgSleep'
                AND a.wait_event_type='Lock'""") == "1")
            return one.result(), two.result()
    finally:
        sql("DROP TRIGGER pause_product ON audit_success; DROP FUNCTION wait_at_audit(); DROP SEQUENCE product_race;")


def exercise(a, b, sql, admin, secret):
    def person(name, title, owner=False):
        initial = key()
        created = admin.call("people", dict(loginName=name, displayName=title, kind="personal",
                                           ownerRef="new", initialPassword=initial))
        if owner:
            admin.call("people/"+created["id"]+"/roles", dict(systemRole="member", businessRoles=["product"],
                       confirmed=True, reason="产品维护"), seq=created["seq"], key=key())
        actor = Client(a)
        actor.login(name, initial)
        actor.ref = actor.call("session/password", dict(newPassword=secret))["personId"]
        return actor

    lead = person("producer", "周澄", True)
    peer = person("successor", "陈秋", True)
    member = person("helper", "苏禾")
    other = person("reader", "袁立")
    person("second-owner", "陈秋", True)
    original = dict(statement="    群组成员最多四人 private-note  \n\n**原文**  \n")
    k = key()
    lookup = dict(operationId="startIntake", scope="collection.startIntake", key=k)
    check(member.call("commands/lookup", lookup)["state"] == "unknown", "pre-submit")
    note = member.call("intakes", original, key=k)
    check(member.call("intakes", original, key=k, node=b) == note, "first command replay")
    check(member.call("commands/lookup", lookup, node=b)["result"] == note, "personal receipt")
    check(other.call("commands/lookup", lookup)["state"] == "unknown", "receipt isolation")
    member.call("intakes", dict(statement="new"), key=k, error=(409,"KEY_CONFLICT"))
    path = "intakes/"+note["id"]
    read = member.call(path,node=b)
    check(read["statement"] == original["statement"] and "群主" in read["question"] and read["state"]=="个人稿", "note")
    from datetime import datetime
    def instant(note, field):
        at = datetime.fromisoformat(note[field].replace("Z","+00:00"))
        check(at.utcoffset() is not None, "zoned memo timestamp")
        return at
    check(instant(read,"createdAt")==instant(read,"updatedAt") and member.call("intakes")["items"]==[read],
          "creation time on both reads")
    for outsider in [other, admin, lead]:
        outsider.call(path, error=missing)
        outsider.call(path, original, key=key(), seq=1, error=missing)
        check(not outsider.call("intakes")["items"], "no other notes")
    member.call(path,original,key=key(),error=(428,"IF_MATCH_REQUIRED"))
    race(sql, (lambda: member.call(path,dict(statement="first"),key=key(),seq=1),False),
         lambda: member.call(path,dict(statement="late"),key=key(),seq=1,node=b,error=stale))
    latest = member.call(path)
    check(latest["statement"]=="first", "stale retained")
    check(latest["createdAt"]==read["createdAt"] and instant(latest,"updatedAt")>instant(read,"updatedAt"),
          "editing preserves original calendar day")
    race(sql, (lambda: member.call(path,dict(statement="lost"),key=key(),seq=2,node=b,
                                    error=(503,"AUDIT_UNAVAILABLE")),True),
         lambda: member.call(path,dict(statement="second"),key=key(),seq=2))
    check(member.call(path,node=b)["seq"]==3 and member.call(path)["statement"]=="second", "rollback")
    check(sql("SELECT count(*) FROM audit_command WHERE response_body::text LIKE '%private-note%'")=="0", "no body in receipt")
    print("R01a: private notes, CAS, observed commit and rollback lock waits, replay passed", flush=True)

    def create(name, scope):
        body = dict(productId=key(), name=name, scope=scope)
        return lead.call("products",body,key=key())["id"]

    p = create("群组管理", "成员维护")
    url = "products/"+p
    admin.call("products",dict(productId=key(),name="测试",scope="申请"),key=key(),error=(403,"ACCESS_DENIED"))
    lead.call("products",dict(productId=key(),name=" 群组管理 ",scope="成员维护"),key=key(),error=(409,"OVERLAP"))
    alt = create("群组管理","外部成员")
    draft = lead.call(url)["drafts"][0]["id"]
    d = "editions/"+draft
    for viewer in [member,peer,admin,other]:
        view = viewer.call(url)
        check(view["scope"]=="成员维护" and not view["drafts"] and not view["canEdit"],"basic only")
        viewer.call(d,error=missing)
        viewer.call(url+"/members",error=missing)
        viewer.call(url,dict(name="拒绝",scope="拒绝"),key=key(),seq=1,error=missing)
    def change(client, path, body, **kwargs):
        return client.call(url+path,body,key=key(),seq=client.call(url)["seq"],**kwargs)

    assign = dict(person=member.ref,role="member")
    withhold = key()
    before = member.call("identity/context")["actor"]["accessStamp"]
    lead.call(url+"/members",assign,seq=1,key=withhold)
    check(before!=member.call("identity/context",node=b)["actor"]["accessStamp"],"access change signal")
    check(lead.call("commands/lookup",dict(operationId="setMember",scope=p,key=withhold),node=b)["state"]=="committed",
          "manager receipt")
    lead.call(url+"/members",dict(assign,role="editor"),key=withhold,seq=1,error=(409,"KEY_CONFLICT"))
    member.call(d,error=missing)
    change(lead,"/members",dict(assign,role="editor"))
    member.call(d,node=b)
    member.call(url+"/members",assign,key=key(),seq=3,error=missing)
    member.call(url+"/handover",{},key=key(),seq=3,error=missing)
    member.call("products/"+alt+"/members",error=missing)
    profile = dict(name="群组管理",scope="成员维护",mode="core",team="产品组")
    change(member,"",profile,error=(409,"BASIS_CHANGED"))
    edit = dict(profile,confirmMode=True)
    update_key = key()
    member.call(url,edit,seq=3,key=update_key)
    check(member.call("commands/lookup",dict(operationId="editProduct",scope=p,key=update_key))["state"]=="committed",
          "collaborator receipt")
    lead.call(url,edit,seq=3,key=key(),error=stale)
    check(lead.call(url)["mode"]=="core","profile saved")
    change(lead,"/editions",dict(version="V1.1"),error=duplicate)
    change(lead,"/editions",dict(version="V1.1",parent=lead.call("products/"+alt)["drafts"][0]["id"]),
           error=(409,"PARENT_INVALID"))

    def save(client, action, error=None):
        body = dict(productId=p,productSeq=client.call(url)["seq"],**action)
        return client.call(d+"/capabilities",body,key=key(),seq=client.call(d)["seq"],error=error)

    batch = dict(action="import",rows=[dict(statement="群组成员最多四人")])
    first_key = key()
    first_batch = dict(productId=p,productSeq=member.call(url)["seq"],**batch)
    check_edit = dict(operationId="maintainProduct",scope=draft,key=first_key)
    check(member.call("commands/lookup",check_edit)["state"]=="unknown","before capability command")
    saved = member.call(d+"/capabilities",first_batch,key=first_key,seq=1)
    check(member.call(d+"/capabilities",first_batch,key=first_key,seq=1,node=b)==saved,"capability replay")
    check(member.call("commands/lookup",check_edit,node=b)["result"]==saved,"capability lookup")
    other.call(d+"/capabilities",first_batch,key=key(),seq=2,error=missing)
    save(member,batch,duplicate)
    save(member,dict(action="import",rows=[dict(statement="不应保留"),dict(statement="")]),(400,"INVALID_INPUT"))
    items = lead.call(d)["definitions"]
    check(len(items)==1 and "群主" in items[0]["question"],"single definition")
    cap = items[0]["capabilityId"]
    save(lead,dict(action="define",cap=cap,domain="成员",name="人数限制",statement="含群主最多四人",
                   requirement="全体计数",variation="上限可调"))
    member.call(d+"/capabilities",dict(productId=alt,productSeq=1,**batch),seq=3,key=key(),error=missing)
    people = lead.call(url+"/members")["items"]
    check({x["name"] for x in people if x["eligible"]} >= {"陈秋 (successor)", "陈秋 (second-owner)"}, "unique labels")
    prefix = "相同"*18
    save(member,dict(action="import",rows=[dict(statement=prefix+"甲"),dict(statement=prefix+"乙")]),duplicate)
    source = dict(intakeId=note["id"],intakeSeq=3,statement="确认计数口径",target=cap)
    save(lead,dict(action="import",rows=[source]),missing)
    save(member,dict(action="import",rows=[dict(source,intakeSeq=2)]),(409,"BASIS_CHANGED"))
    save(member,dict(action="import",rows=[source]))
    link = dict(productId=p,editionId=draft,capabilityId=cap,name="人数限制",intakeSeq=3,editing=True)
    check(member.call(path,node=b)["links"]==[link], "private draft link")
    lead.call(path,error=missing)
    item = lead.call(d)["definitions"][0]
    check(item["sources"]==["手动录入","个人想法"] and note["id"] not in str(item) and "second" not in str(item),
          "origin without the private note")
    save(lead,dict(action="define",cap=cap,domain="成员",name="人数限制已改名",statement="含群主最多四人"))
    save(member,dict(action="import",rows=[dict(source,target="",name="试图再次带入")]),duplicate)
    check(len(lead.call(d)["definitions"])==1, "rename did not duplicate")
    check(member.call(path)["links"]==[dict(link,name="人数限制已改名")], "linked definition follows rename")
    save(lead,dict(action="define",cap=cap,domain="成员",name="人数限制",statement="含群主最多四人",
                   requirement="全体计数",variation="上限可调"))
    # Edit wins first. The stale removal must wait for it, then recheck the product version.
    seq = lead.call(url)["seq"]
    race(sql,(lambda: member.call(url,edit,seq=seq,key=key()),False),
         lambda: lead.call(url+"/members",dict(assign,role="none",confirmed=True),seq=seq,key=key(),node=b,error=stale))
    check(member.call(url)["canEdit"] and lead.call(url)["seq"]==seq+1, "reverse ordering")
    leave = key()
    member.call(url+"/leave",dict(confirmed=True),seq=member.call(url)["seq"],key=leave)
    member.call(d,error=missing,node=b)
    check(not member.call(path,node=b).get("links"), "withdrawn draft hidden from note author")
    member.call("commands/lookup",check_edit,error=missing,node=b)
    member.call(d+"/capabilities",first_batch,key=first_key,seq=1,node=b,error=missing)
    member.call("commands/lookup",dict(operationId="editProduct",scope=p,key=update_key),error=missing)
    check(member.call("commands/lookup",dict(operationId="leaveProduct",scope=p,key=leave))["state"]=="committed","exit receipt")

    def seal(ref, state):
        # Published history is a prerequisite fixture. No publication endpoint in M02.
        sql("""UPDATE product_edition e SET status='history', accepting=false
             WHERE e.product_id=(SELECT id FROM product WHERE public_id='"""+p+"""') AND status='current';
             UPDATE product_edition e SET status='current', accepting="""+state+""", profile_snapshot=jsonb_build_object(
             'name',p.name,'scope',p.business_scope,'mode',p.mode,'owner',a.display_name)
             FROM product p JOIN iam_account a ON (p.org_id,p.owner_user_id)=(a.org_id,a.id)
             WHERE e.product_id=p.id AND e.public_id='"""+ref+"'")
    seal(draft,"false")
    change(lead,"/editions",dict(parent=draft,version="V2.0"),error=(409,"PARENT_INVALID"))
    sql("UPDATE product_edition SET accepting=true WHERE public_id='"+draft+"'")
    change(lead,"",dict(edit,mode="whole"),error=(409,"BASIS_CHANGED"))
    for op in ["UPDATE capability_definition SET statement='change'", "DELETE FROM capability_definition",
               """INSERT INTO capability_definition(org_id,public_id,product_id,edition_id,identity_key,domain_name,
                name,statement,requirement,variation,source_label,created_by,updated_by)
                SELECT org_id,gen_random_uuid(),product_id,edition_id,identity_key,domain_name,'new',statement,
                requirement,variation,source_label,created_by,updated_by FROM capability_definition LIMIT 1"""]:
        sql(op,user="sunmao_identity",fail="edition closed")
    for field in ["lock_version=lock_version+1","updated_at=clock_timestamp()","updated_by=created_by"]:
        sql("UPDATE product_edition SET "+field+" WHERE status='current'",user="sunmao_identity",fail="edition closed")
    sql("""INSERT INTO capability_intake(org_id,product_id,edition_id,identity_key,intake_id,intake_version,created_by)
        SELECT org_id,product_id,edition_id,identity_key,intake_id,intake_version,created_by FROM capability_intake""",
        user="sunmao_identity",fail="edition closed")
    epoch = lead.call("releases/"+draft)["supportEpoch"]
    sql("UPDATE product_edition SET status='editing'",user="sunmao_identity",fail="permission denied")
    sql("""INSERT INTO product_member(org_id,product_id,user_id,role_key,created_by,updated_by)
        SELECT 92,id,owner_user_id,'member',created_by,updated_by FROM product LIMIT 1""",fail="foreign key")
    sql("""INSERT INTO product_edition(org_id,product_id,public_id,version_label,parent_edition_id,created_by,updated_by)
        SELECT org_id,product_id,gen_random_uuid(),'V8.0',(SELECT id FROM product_edition WHERE public_id='"""+draft+"""'),
        created_by,updated_by FROM product_edition WHERE product_id<>(SELECT id FROM product WHERE public_id='"""+p+"') LIMIT 1",
        fail="foreign key")
    second = change(lead,"/editions",dict(parent=draft,version="V2.0"))["id"]
    for same in ("V2.0.0","V02.00.0"):
        change(lead,"/editions",dict(parent=draft,version=same),error=duplicate)
    check(lead.call("editions/"+second)["definitions"][0]["capabilityId"]==cap,"inherited identity")
    check(lead.call("editions/"+second)["definitions"][0]["sources"]==["手动录入","个人想法"],
          "inherited both sources")
    seal(second,"true")
    check(lead.call("releases/"+draft)["supportEpoch"]==epoch+1, "separate support epoch")
    change(lead,"/editions",dict(parent=draft,version="V3.0"),error=(409,"PARENT_INVALID"))
    target = change(lead,"/editions",dict(parent=second,version="V3.0"))["id"]
    def count_sources(version):
        return sql("""SELECT count(*) FROM capability_intake c JOIN product_edition e
            ON (c.org_id,c.product_id,c.edition_id)=(e.org_id,e.product_id,e.id)
            WHERE e.public_id='"""+version+"'")
    check(count_sources(target)=="1","source linked in editable draft")
    lead.call("editions/"+target+"/capabilities",
              dict(productId=p,productSeq=lead.call(url)["seq"],action="retire",cap=cap,confirmed=True),
              seq=1,key=key())
    check(count_sources(target)=="0" and count_sources(second)=="1" and count_sources(draft)=="1",
          "retire only clears draft source")
    check(member.call(path)["statement"]=="second","private original retained")
    released = member.call(path)["links"]
    check({l["editionId"] for l in released}=={draft,second} and all(not l["editing"] for l in released),
          "visible history and inherited release only")
    split = dict(intakeId=note["id"],intakeSeq=3)
    change(lead,"/members",dict(assign,role="editor"))
    def revise_target(action, error=None):
        return member.call("editions/"+target+"/capabilities",
              dict(productId=p,productSeq=member.call(url)["seq"],**action),
              seq=member.call("editions/"+target)["seq"],key=key(),error=error)
    revise_target(dict(action="import",rows=[dict(split,statement="拆分一"),dict(split,statement="拆分二")]))
    split_rows = lead.call("editions/"+target)["definitions"]
    check(count_sources(target)=="2" and len(split_rows)==2 and all("个人想法" in r["sources"] for r in split_rows),
          "split rows retain the same source")
    linked = member.call(path,node=b)["links"]
    check({l["capabilityId"] for l in linked if l["editionId"]==target}=={r["capabilityId"] for r in split_rows},
          "each saved split links to its exact definition")
    revise_target(dict(action="define",cap=split_rows[0]["capabilityId"],domain="组",name="更名后",statement="保留来源"))
    revise_target(dict(action="import",rows=[dict(split,statement="重复带入")]),duplicate)
    change(lead,"/members",dict(assign,role="none",confirmed=True))
    check(member.call(path,node=b)["links"]==released,"revoke hides all draft links, keeps history")
    for viewer in [member,other,peer,admin]:
        check(viewer.call("releases/"+draft+"/manifest")["definitions"][0]["name"]=="人数限制","frozen")
        viewer.call("releases/"+second)
        viewer.call("editions/"+target,error=missing)
    hand = dict(person=peer.ref,basis="核对 V3 在途稿",confirmed=True)
    change(lead,"/handover",dict(hand,confirmed=False),error=(409,"BASIS_CHANGED"))
    k = key()
    seq = lead.call(url)["seq"]
    race(sql,(lambda: lead.call(url+"/handover",hand,key=k,seq=seq),False),
         lambda: lead.call(url,edit,key=key(),seq=seq,node=b,error=missing))
    check(peer.call(url)["releases"][0]["info"]["owner"]=="周澄" and peer.call(url)["owner"]=="陈秋",
          "current responsibility separate from release snapshot")
    check(lead.call("commands/lookup",dict(operationId="handover",scope=p,key=k))["state"]=="committed","handover receipt")
    check(peer.call(url)["canManage"] and "V3" in peer.call(url+"/members")["transfers"][0],"handover")
    lead.call("editions/"+target,node=b,error=missing)
    lead.call(url+"/handover",hand,key=k,seq=seq,error=missing)
    peer.call("editions/"+target)
    # A legacy entry with no version. Visiting it must not write anything.
    sql("""INSERT INTO product(org_id,public_id,owner_user_id,name,business_scope,mode,team,department,lead,created_by,updated_by)
        SELECT org_id,gen_random_uuid(),id,'旧产品','补首稿','whole','','','',id,id FROM iam_account WHERE login_name='producer'""")
    print("R01b/c: object permissions, handover race, draft/parent, frozen history, constraints passed",flush=True)
    outgoing = person("outgoing", "原维护人", True)
    retiring = "people/"+outgoing.ref
    assigned = outgoing.call("products",dict(productId=key(),name="交接检查",scope="验证注销前责任"),key=key())["id"]
    outgoing_id = "products/"+assigned
    # Disable first on one node while the account is trying to hand off on the other.
    version = admin.call(retiring)["seq"]
    disable = dict(action="disable",approvalRef=admin.decide(outgoing.ref,"disable",version))
    race(sql,(lambda: admin.call(retiring+"/actions",disable,seq=version),False),
         lambda: outgoing.call(outgoing_id+"/handover",hand,seq=1,node=b,key=key(),error=(401,"SESSION_REQUIRED")))
    version = admin.call(retiring)["seq"]
    admin.call(retiring+"/roles",dict(systemRole="member",businessRoles=[],reason="离任",confirmed=True),
               seq=version,key=key())
    version = admin.call(retiring)["seq"]
    admin.call(retiring+"/remove",dict(confirmed=True,approvalRef=admin.decide(outgoing.ref,"remove",version)),
               seq=version,error=(409,"ACCOUNT_REMOVAL_BLOCKED"))
    check(admin.call(outgoing_id)["ownerRef"]==outgoing.ref, "ownership retained")
    sql("UPDATE iam_account SET deleted_at=now(),deleted_by=id WHERE login_name='outgoing'",
        user="sunmao_identity", fail="responsibility outstanding")
    print("Account restriction race and outstanding ownership retirement protection passed",flush=True)
    return lead, peer, member, alt, p, second, draft


def main():
    with tempfile.TemporaryDirectory() as tmp, h["database"]() as (query, mapped, owner, runtime):
        root = Path(tmp)
        deploy = key()
        (root/"permit").write_text(deploy)
        env = {**os.environ, "SUNMAO_IDENTITY_PORT":mapped,"SUNMAO_IDENTITY_DB":"postgres",
               "SUNMAO_ORG":"17","SUNMAO_IDENTITY_PASSWORD":runtime,"SUNMAO_DEPLOYMENT":deploy,
               "SUNMAO_LOOPBACK_HTTP":"true","SUNMAO_IDENTITY_DIR":tmp}
        migrate = {**env,"SUNMAO_MIGRATOR":"postgres","SUNMAO_MIGRATOR_PASSWORD":owner}
        previous = os.environ.get("SUNMAO_V1_JAR")
        base = ["java","-jar",previous] if previous else java
        run(*base,"identity-migrate",env=migrate)
        password = key()
        run(*base,"identity-init",env={**env,"SUNMAO_OPERATOR":"verification","SUNMAO_INITIAL_LOGIN":"lead",
            "SUNMAO_INITIAL_NAME":"验收管理","SUNMAO_INITIAL_PASSWORD":password})
        run(*java,"identity-migrate",env=migrate)
        run(*java,"identity-validate",env=migrate)

        def sql(statement, **kwargs):
            return query("SET search_path=iam,pg_catalog; "+statement, **kwargs)

        def node(stack,name,jar=java):
            p = port()
            url = "http://127.0.0.1:"+p
            stack.enter_context(h["server"]([*jar,"--spring.profiles.active=identity","--server.port="+p],
                                             env,root/name,url+"/api/v1/session"))
            return url

        if previous:
            with contextlib.ExitStack() as old:
                check(Client(node(old,"old",base)).login("lead",password)["state"]=="change_only","previous app read")
        with contextlib.ExitStack() as stack:
            a,b = node(stack,"a"),node(stack,"b")
            admin = Client(a)
            admin.login("lead",password)
            current, secret = key(),key()
            admin.call("session/password",dict(newPassword=current))
            lead,peer,member,alt,product,latest,history = exercise(a,b,sql,admin,secret)
            ui_port = port()
            ui = "http://127.0.0.1:"+ui_port
            vite = ["node","frontend/node_modules/vite/bin/vite.js"]
            if os.environ.get("SUNMAO_PRODUCT_DEV") == "1":
                vite += ["frontend"]
            else:
                vite += ["preview","frontend","--outDir","dist-identity"]
            stack.enter_context(h["server"]([*vite,"--mode","identity","--port",ui_port],
                {**os.environ,"SUNMAO_BACKEND_PORT":a.rsplit(":",1)[1]},root/"vite",ui))
            prefix = "/products/"+product+"/releases/"
            run("node","frontend/identity/product.mjs",env={**os.environ,"SUNMAO_UI":ui,
                "SUNMAO_TEST_PASSWORD":secret,"SUNMAO_HISTORY":prefix+history,"SUNMAO_CURRENT":prefix+latest})
            url = "products/"+alt
            draft = "editions/"+lead.call(url)["drafts"][0]["id"]
            restrictions = []
            for operation in ["members","leave"]:
                obj = lead.call("products",dict(name="限制验证",scope=operation),key=key())["id"]
                resource = "products/"+obj
                lead.call(resource+"/members",dict(person=member.ref,role="editor"),seq=1,key=key())
                private = "editions/"+member.call(resource)["drafts"][0]["id"]
                restrictions.append((resource,private,operation))
            original_position = sql("SELECT generation_key FROM iam_checkpoint WHERE org_id=17")
            sql("REVOKE INSERT ON audit_success FROM sunmao_identity")
            try:
                lead.call(url+"/handover",dict(person=peer.ref,confirmed=True,basis="限制失败"),
                          key=key(),seq=1,error=held)
                for resource,private,operation in restrictions:
                    if operation=="leave":
                        member.call(resource+"/leave",dict(confirmed=True),seq=2,key=key(),error=held)
                    else:
                        lead.call(resource+"/members",dict(person=member.ref,role="member",confirmed=True),
                                  seq=2,key=key(),error=held)
            finally:
                sql("GRANT INSERT ON audit_success TO sunmao_identity")
            for service in [a,b]:
                lead.call(draft,node=service,error=held)
                check(not lead.call(url,node=service)["drafts"],"held hidden")
                for resource,private,_ in restrictions:
                    member.call(private,node=service,error=held)
            holds = sql("SELECT public_id FROM audit_hold WHERE action in ('handover','leaveProduct','setMember')").splitlines()
            check(len(holds)==3,"three distinct restrictions")
            # Simulate an earlier checkpoint on this disposable database only.
            exact_position = sql("SELECT generation_key FROM iam_checkpoint WHERE org_id=17")
            check(exact_position!=original_position,"advanced recovery point")
            sql("UPDATE iam_checkpoint SET generation_key='"+original_position+"' WHERE org_id=17")
            try:
                for service in [a,b]:
                    lead.call(url,node=service,error=held)
            finally:
                sql("UPDATE iam_checkpoint SET generation_key='"+exact_position+"' WHERE org_id=17")
        for hold in holds:
            review = {**migrate,"SUNMAO_REVIEW_LOGIN":"lead","SUNMAO_REVIEW_PASSWORD":current,
                      "SUNMAO_REVIEW_REF":key(),"SUNMAO_HOLD_REF":hold}
            run(*java,"identity-resolve",env=review)
            check(subprocess.run([*java,"identity-resolve"],env=review,capture_output=True).returncode,"one resolution")
        with contextlib.ExitStack() as stack:
            base = node(stack,"restored")
            lead.call(draft,node=base,error=missing)
            peer.call(draft,node=base)
            check(peer.call(url,node=base)["canManage"],"offline handover")
            for resource,private,operation in restrictions:
                member.call(private,node=base,error=missing)
                lead.call(private,node=base)
                check(member.call(resource,node=base)["membership"]==("none" if operation=="leave" else "member"),
                      "resolved role")
        print("M02 held on both nodes, resolved once, restart and fresh permissions passed")


if __name__ == "__main__":
    main()
