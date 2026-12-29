package cn.mayne.sunmao.product;

import java.time.OffsetDateTime;
import java.util.List;
import org.apache.ibatis.annotations.Delete;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

interface ProductMapper extends cn.mayne.sunmao.asset.AssetMapper {
    record Intake(String id, String statement, long seq, OffsetDateTime createdAt, OffsetDateTime updatedAt) {}
    String INTAKE = """
        SELECT public_id::text,statement,lock_version,created_at,updated_at
        FROM product_intake WHERE org_id=#{org} AND created_by=#{user}
        """;
    @Select(INTAKE + " ORDER BY updated_at DESC,id DESC")
    List<Intake> notes(long org, long user);
    @Select(INTAKE + " AND public_id=#{ref}::uuid")
    Intake note(long org, long user, String ref);
    @Insert("""
        INSERT INTO product_intake(org_id,public_id,statement,created_by,updated_by)
        VALUES(#{org},#{ref}::uuid,#{statement},#{user},#{user})
        """)
    int start(long org, long user, String ref, String statement);
    @Update("""
        UPDATE product_intake SET statement=#{statement},updated_at=clock_timestamp(),lock_version=lock_version+1
        WHERE org_id=#{org} AND created_by=#{user} AND public_id=#{ref}::uuid AND lock_version=#{seq}
        """)
    int edit(long org, long user, String ref, long seq, String statement);

    record Product(long id, String ref, long seq, String name, String scope, String mode, String department,
                   String team, String lead, long ownerId, String ownerRef, String owner, String role, boolean held) {}
    String HOLDS = """
        FROM audit_hold h LEFT JOIN audit_resolution r ON (r.org_id,r.hold_ref)=(h.org_id,h.public_id)
        WHERE h.org_id=#{org} AND r.hold_ref IS NULL AND h.action IN ('handover','setMember','leaveProduct')
        """;
    record Access(String ref, String role, boolean held) {}
    @Select("""
        SELECT p.public_id::text,CASE WHEN p.owner_user_id=#{user} THEN 'owner' ELSE m.role_key END,
            EXISTS(SELECT 1
        """ + HOLDS + """
            AND split_part(h.resource_key,'/',1)=p.public_id::text)
        FROM product p LEFT JOIN product_member m ON (m.org_id,m.product_id)=(p.org_id,p.id)
            AND m.user_id=#{user} AND m.role_key<>'none'
        WHERE p.org_id=#{org} AND (p.owner_user_id=#{user} OR m.user_id IS NOT NULL)
        """)
    List<Access> access(long org, long user);
    String PRODUCTS = """
        SELECT p.id,p.public_id::text,p.lock_version,p.name,p.business_scope,p.mode,p.department,p.team,p.lead,
            a.id AS owner_id,a.public_id::text AS owner_ref,a.display_name,coalesce(m.role_key,'none'),EXISTS(SELECT 1
        """ + HOLDS + """
            AND split_part(h.resource_key,'/',1)=p.public_id::text)
        FROM product p JOIN iam_account a ON (a.org_id,a.id)=(p.org_id,p.owner_user_id)
        LEFT JOIN product_member m ON (m.org_id,m.product_id)=(p.org_id,p.id) AND m.user_id=#{user}
        WHERE p.org_id=#{org}
        """;
    @Select(PRODUCTS + " ORDER BY p.id")
    List<Product> products(long org, long user);
    @Select(PRODUCTS + " AND p.public_id=#{ref}::uuid")
    Product product(long org, long user, String ref);
    @Select("""
        SELECT EXISTS(SELECT 1 FROM product WHERE org_id=#{org} AND owner_user_id=#{user})
          OR EXISTS(SELECT 1 FROM iam_account a WHERE a.org_id=#{org} AND a.id=#{user} AND EXISTS(SELECT 1
        """ + HOLDS + " AND split_part(h.resource_key,'/',3)=a.public_id::text))")
    boolean outstanding(long org, long user);
    @Select("""
        SELECT EXISTS(SELECT 1 FROM product WHERE org_id=#{org} AND id<>#{except}
          AND lower(btrim(name))=lower(#{name}) AND md5(lower(btrim(business_scope)))=md5(lower(#{scope})))
        """)
    boolean overlaps(long org, long except, String name, String scope);
    record Profile(String name, String scope, String mode, String department, String team, String lead) {}
    @Insert("""
        INSERT INTO product(org_id,public_id,name,business_scope,mode,department,team,lead,owner_user_id,created_by,updated_by)
        VALUES(#{org},#{ref}::uuid,#{p.name},#{p.scope},#{p.mode},#{p.department},#{p.team},#{p.lead},#{user},#{user},#{user})
        ON CONFLICT DO NOTHING
        """)
    int create(long org, long user, String ref, Profile p);
    String TOUCH = "updated_at=clock_timestamp(),updated_by=#{user},lock_version=lock_version+1 ";
    String PRODUCT_VERSION = "WHERE org_id=#{org} AND id=#{p.id} AND lock_version=#{p.seq}";
    @Update("""
        UPDATE product SET name=#{v.name},business_scope=#{v.scope},mode=#{v.mode},
            department=#{v.department},team=#{v.team},lead=#{v.lead},
        """ + TOUCH + PRODUCT_VERSION)
    int profile(long org, long user, Product p, Profile v);
    @Update("UPDATE product SET " + TOUCH + PRODUCT_VERSION)
    int touch(long org, long user, Product p);
    @Update("UPDATE product SET owner_user_id=#{next}," + TOUCH + PRODUCT_VERSION + " AND owner_user_id=#{p.ownerId}")
    int transfer(long org, long user, Product p, long next);
    @Insert("""
        INSERT INTO product_handover(org_id,product_id,product_version,previous_user_id,next_user_id,basis,actor_id)
        VALUES(#{org},#{p.id},#{p.seq}+1,#{p.ownerId},#{next},#{basis},#{user})
        """)
    int recordTransfer(long org, long user, Product p, long next, String basis);
    @Select("""
        SELECT a.display_name||' → '||b.display_name||' · '||h.basis FROM product_handover h
        JOIN iam_account a ON (a.org_id,a.id)=(h.org_id,h.previous_user_id)
        JOIN iam_account b ON (b.org_id,b.id)=(h.org_id,h.next_user_id)
        WHERE h.org_id=#{org} AND h.product_id=#{product} ORDER BY h.product_version DESC
        """)
    List<String> transfers(long org, long product);
    record Member(long user, String role) {}
    @Select("SELECT user_id,role_key FROM product_member WHERE org_id=#{org} AND product_id=#{product} AND role_key<>'none'")
    List<Member> members(long org, long product);
    @Insert("""
        INSERT INTO product_member(org_id,product_id,user_id,role_key,created_by,updated_by)
        VALUES(#{org},#{product},#{target},#{role},#{user},#{user})
        ON CONFLICT (org_id,product_id,user_id) DO UPDATE SET role_key=excluded.role_key,
        updated_at=clock_timestamp(),updated_by=excluded.updated_by,lock_version=product_member.lock_version+1
        """)
    int assign(long org, long product, long target, String role, long user);

    record Edition(long id, String ref, long product, String productRef, String label, String status,
                   long seq, String parent, boolean accepting, long supportEpoch, String snapshot) {}
    String EDITIONS = """
        SELECT e.id,e.public_id::text,e.product_id,p.public_id::text AS product_ref,e.version_label,e.status,e.lock_version,
               b.public_id::text AS parent_ref,e.accepting,e.support_epoch,e.profile_snapshot::text
        FROM product_edition e JOIN product p ON (p.org_id,p.id)=(e.org_id,e.product_id)
        LEFT JOIN product_edition b ON (b.org_id,b.product_id,b.id)=(e.org_id,e.product_id,e.parent_edition_id)
        WHERE e.org_id=#{org}
        """;
    @Select(EDITIONS + " AND e.product_id=#{product} AND (#{editor} OR e.status<>'editing') ORDER BY (e.status='current') DESC,e.id DESC")
    List<Edition> versions(long org, long product, boolean editor);
    @Select(EDITIONS + " AND e.public_id=#{ref}::uuid")
    Edition edition(long org, String ref);
    @Select(value="""
        INSERT INTO product_edition(org_id,product_id,public_id,version_label,parent_edition_id,created_by,updated_by)
        VALUES(#{org},#{product},#{ref}::uuid,#{label},#{parent},#{user},#{user}) ON CONFLICT DO NOTHING RETURNING id
        """,affectData=true)
    Long addEdition(long org, long product, String ref, String label, Long parent, long user);
    @Update("UPDATE product_edition SET " + TOUCH +
        "WHERE org_id=#{org} AND product_id=#{e.product} AND id=#{e.id} AND lock_version=#{e.seq} AND status='editing'")
    int touchEdition(long org, long user, Edition e);

    record Definition(String id, String capabilityId, String domain, String name, String statement,
                      String requirement, String variation, String source, long seq) {}
    @Select("""
        SELECT public_id::text,identity_key::text,domain_name,name,statement,requirement,variation,source_label,lock_version
        FROM capability_definition WHERE org_id=#{org} AND product_id=#{e.product} AND edition_id=#{e.id} ORDER BY id
        """)
    List<Definition> definitions(long org, Edition e);
    @Insert("""
        INSERT INTO product_capability(org_id,product_id,identity_key,created_by)
        VALUES(#{org},#{product},#{cap}::uuid,#{user})
        """)
    int allocate(long org, long product, String cap, long user);
    @Insert("""
        INSERT INTO capability_definition(org_id,public_id,product_id,edition_id,identity_key,domain_name,name,
            statement,requirement,variation,source_label,created_by,updated_by)
        VALUES(#{org},#{d.id}::uuid,#{product},#{edition},#{d.capabilityId}::uuid,#{d.domain},#{d.name},
            #{d.statement},#{d.requirement},#{d.variation},#{d.source},#{user},#{user}) ON CONFLICT DO NOTHING
        """)
    int define(long org, long product, long edition, Definition d, long user);
    String DEFINITION = "WHERE org_id=#{org} AND product_id=#{e.product} AND edition_id=#{e.id} " +
            "AND identity_key=#{d.capabilityId}::uuid AND lock_version=#{d.seq}";
    @Update("""
        UPDATE capability_definition SET name=#{d.name},domain_name=#{d.domain},statement=#{d.statement},
            requirement=#{d.requirement},variation=#{d.variation},source_label=#{d.source},
        """ + TOUCH + DEFINITION)
    int revise(long org, Edition e, Definition d, long user);
    @Delete("DELETE FROM capability_definition " + DEFINITION)
    int remove(long org, Edition e, Definition d);

    record IntakeLink(String productId, String editionId, String capabilityId, String name,
                      long intakeSeq, boolean editing) {}
    @Select("""
        SELECT p.public_id::text AS product_ref,e.public_id::text AS edition_ref,c.identity_key::text,
               d.name,c.intake_version,e.status='editing' AS editing
        FROM product_intake i
        JOIN capability_intake c ON (c.org_id,c.intake_id)=(i.org_id,i.id)
        JOIN product p ON (p.org_id,p.id)=(c.org_id,c.product_id)
        JOIN product_edition e ON (e.org_id,e.product_id,e.id)=(c.org_id,c.product_id,c.edition_id)
        JOIN capability_definition d ON (d.org_id,d.product_id,d.edition_id,d.identity_key)
                                      =(c.org_id,c.product_id,c.edition_id,c.identity_key)
        WHERE i.org_id=#{org} AND i.created_by=#{user} AND i.public_id=#{ref}::uuid
        ORDER BY e.id DESC,d.id
        """)
    List<IntakeLink> intakeLinks(long org, long user, String ref);

    @Insert("""
        INSERT INTO capability_intake(org_id,product_id,edition_id,identity_key,intake_id,intake_version,created_by)
        SELECT org_id,#{e.product},#{e.id},#{cap}::uuid,id,lock_version,#{user} FROM product_intake
        WHERE org_id=#{org} AND public_id=#{ref}::uuid AND created_by=#{user} AND lock_version=#{seq}
          AND (#{sameBatch} OR NOT EXISTS (SELECT 1 FROM capability_intake rel
            WHERE rel.org_id=#{org} AND rel.product_id=#{e.product} AND rel.edition_id=#{e.id}
              AND rel.intake_id=product_intake.id))
        ON CONFLICT DO NOTHING
        """)
    int useIntake(long org, long user, Edition e, String cap, String ref, long seq, boolean sameBatch);
    @Insert("""
        INSERT INTO capability_intake(org_id,product_id,edition_id,identity_key,intake_id,intake_version,created_by)
        SELECT org_id,product_id,#{target},identity_key,intake_id,intake_version,#{user} FROM capability_intake
        WHERE org_id=#{org} AND product_id=#{e.product} AND edition_id=#{e.id}
        """)
    int inheritSources(long org, long user, Edition e, long target);
    @Select("""
        SELECT identity_key::text FROM capability_intake
        WHERE org_id=#{org} AND product_id=#{e.product} AND edition_id=#{e.id}
        """)
    List<String> sources(long org, Edition e);
}
