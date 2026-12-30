package cn.mayne.sunmao.asset;

import java.time.OffsetDateTime;
import java.util.List;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

/** All asset references are resolved in the caller's organization. */
public interface AssetMapper extends LibraryMapper {
    record Asset(String ref, String product, long productId, String name, String category, String owner,
                 long seq, long latest, boolean listed) {}
    String ASSET = """
        SELECT a.public_id::text,p.public_id::text AS product_ref,p.id,a.name,a.category,u.public_id::text AS owner_ref,a.lock_version,
            (SELECT max(r.revision_key) FROM asset_revision r
             WHERE (r.org_id,r.product_id,r.asset_ref)=(a.org_id,a.product_id,a.public_id)),
            coalesce((SELECT l.listed FROM product_asset_listing l
             WHERE (l.org_id,l.product_id,l.asset_ref)=(a.org_id,a.product_id,a.public_id)
             ORDER BY l.product_version DESC LIMIT 1),false)
        FROM asset a JOIN product p ON (a.org_id,a.product_id)=(p.org_id,p.id)
        JOIN iam_account u ON (a.org_id,a.created_by)=(u.org_id,u.id)
        WHERE a.org_id=#{org}
        """;
    @Select(ASSET + " AND a.public_id=#{ref}::uuid")
    Asset asset(long org,String ref);

    /** One query per authorized product. Group by asset after resolving the latest sealed manifest. */
    record CatalogRow(String ref,String name,String category,String owner,long seq,long number,boolean listed,
                      boolean draft,boolean backup,String digest,String fileRef,String path,String fileDigest,
                      long bytes,String volume,String versionLabel) {
        File file() { return new File(fileRef,path,fileDigest,bytes,volume); }
    }
    @Select("""
        SELECT a.public_id::text,a.name,a.category,u.public_id::text AS owner_ref,a.lock_version,r.revision_key,
          coalesce((SELECT l.listed FROM product_asset_listing l
                    WHERE (l.org_id,l.product_id,l.asset_ref)=(a.org_id,a.product_id,a.public_id)
                    ORDER BY l.product_version DESC LIMIT 1),false) AS listed,
          EXISTS(SELECT 1 FROM asset_draft d WHERE (d.org_id,d.product_id,d.asset_ref)=(a.org_id,a.product_id,a.public_id)
                 AND d.status='editing') AS draft,
          EXISTS(SELECT 1 FROM asset_location l WHERE (l.org_id,l.product_id,l.asset_ref,l.revision_key)
                 =(a.org_id,a.product_id,a.public_id,r.revision_key) AND l.volume_ref=#{volume}::uuid) AS backup,
          m.digest,s.public_id::text AS file_ref,f.relative_path,s.digest AS file_digest,s.byte_count,s.volume_ref::text,v.version_label
        FROM asset a JOIN iam_account u ON (a.org_id,a.created_by)=(u.org_id,u.id)
        JOIN LATERAL (SELECT revision_key,asset_manifest_id FROM asset_revision
                      WHERE (org_id,product_id,asset_ref)=(a.org_id,a.product_id,a.public_id)
                      AND frozen ORDER BY revision_key DESC LIMIT 1) r ON true
        JOIN v_asset_version v ON (v.org_id,v.product_id,v.asset_ref,v.revision_key)
            =(a.org_id,a.product_id,a.public_id,r.revision_key)
        JOIN asset_manifest m ON (m.org_id,m.product_id,m.asset_ref,m.id)
            =(a.org_id,a.product_id,a.public_id,r.asset_manifest_id)
        JOIN asset_file f ON (f.org_id,f.product_id,f.asset_ref,f.asset_manifest_id)
            =(m.org_id,m.product_id,m.asset_ref,m.id)
        JOIN storage_object s ON (s.org_id,s.product_id,s.asset_ref,s.id)
            =(f.org_id,f.product_id,f.asset_ref,f.storage_object_id)
        WHERE a.org_id=#{org} AND a.product_id=#{product} ORDER BY a.id,f.relative_path COLLATE "C"
        """)
    List<CatalogRow> catalog(long org,long product,String volume);

    @Insert("""
        INSERT INTO asset(org_id,product_id,public_id,source_namespace,source_key,name,category,created_by,updated_by)
        VALUES(#{org},#{m.product},#{m.asset}::uuid,'local',#{m.ref}::uuid,#{name},#{category},#{actor},#{actor})
        ON CONFLICT DO NOTHING
        """)
    int register(long org,long actor,Manifest m,String name,String category);
    @Update("""
        UPDATE asset SET updated_at=clock_timestamp(),updated_by=#{actor},lock_version=lock_version+1
        WHERE org_id=#{org} AND product_id=#{a.productId} AND public_id=#{a.ref}::uuid AND lock_version=#{a.seq}
        """)
    int bumpAsset(long org,long actor,Asset a);
    record Stored(long id, String ref, String product, String asset, long actor, String volume, String digest, long size) {}
    @Select("""
        SELECT s.id,s.public_id::text,p.public_id::text AS product_ref,s.asset_ref::text,s.created_by,s.volume_ref::text,s.digest,s.byte_count
        FROM storage_object s JOIN product p ON (s.org_id,s.product_id)=(p.org_id,p.id)
        WHERE s.org_id=#{org} AND s.public_id=#{ref}::uuid
        """)
    Stored stored(long org,String ref);
    @Insert("""
        INSERT INTO storage_object(org_id,product_id,public_id,asset_ref,created_by,volume_ref,digest,byte_count)
        VALUES(#{org},#{product},#{s.ref}::uuid,#{s.asset}::uuid,#{s.actor},#{s.volume}::uuid,#{s.digest},#{s.size})
        """)
    int storeFile(long org,long product,Stored s);
    @Select("""
        SELECT EXISTS (SELECT 1 FROM asset_file f WHERE f.org_id=#{org} AND f.product_id=#{product} AND f.asset_ref=#{asset}::uuid AND f.storage_object_id=#{id}
          AND (EXISTS (SELECT 1 FROM asset_revision r WHERE r.org_id=f.org_id AND r.product_id=f.product_id
                  AND r.asset_ref=f.asset_ref AND r.asset_manifest_id=f.asset_manifest_id)
            OR EXISTS (SELECT 1 FROM asset_draft d WHERE d.org_id=f.org_id AND d.product_id=f.product_id
                  AND d.asset_ref=f.asset_ref AND d.asset_manifest_id=f.asset_manifest_id
                  AND d.status='editing')))
        """)
    boolean usedFile(long org,long product,String asset,long id);
    record Manifest(long id,String ref,long product,String productRef,String asset,long actor,String digest) {}
    String MANIFEST = """
        SELECT m.id,m.public_id::text,p.id AS product_id,p.public_id::text AS product_ref,m.asset_ref::text,m.created_by,m.digest
        FROM asset_manifest m JOIN product p ON (m.org_id,m.product_id)=(p.org_id,p.id)
        WHERE m.org_id=#{org}
        """;
    @Select(MANIFEST+" AND m.public_id=#{ref}::uuid")
    Manifest manifestByRef(long org,String ref);
    @Insert("""
        INSERT INTO asset_manifest(org_id,product_id,public_id,asset_ref,digest,entry_path,created_by)
        VALUES(#{org},#{product},#{ref}::uuid,#{asset}::uuid,#{digest},'index.md',#{actor})
        """)
    int createManifest(long org,long actor,long product,String asset,String ref,String digest);
    record File(String ref,String path,String digest,long size,String volume) {}
    @Select("""
        SELECT s.public_id::text,f.relative_path,s.digest,s.byte_count,s.volume_ref::text FROM asset_file f
        JOIN storage_object s ON (f.org_id,f.product_id,f.asset_ref,f.storage_object_id)
                               =(s.org_id,s.product_id,s.asset_ref,s.id)
        WHERE f.org_id=#{org} AND f.product_id=#{product} AND f.asset_ref=#{asset}::uuid AND f.asset_manifest_id=#{id} ORDER BY f.relative_path COLLATE "C"
        """)
    List<File> files(long org,long product,String asset,long id);
    @Insert("""
        INSERT INTO asset_file(org_id,product_id,asset_ref,asset_manifest_id,relative_path,storage_object_id,created_by)
        SELECT #{org},#{m.product},#{m.asset}::uuid,#{m.id},#{f.path},s.id,#{actor}
        FROM storage_object s WHERE s.org_id=#{org} AND s.public_id=#{f.ref}::uuid
        """)
    int addFile(long org,long actor,Manifest m,File f);
    @Update("UPDATE asset_manifest SET frozen=true WHERE org_id=#{org} AND id=#{id} AND NOT frozen")
    int freezeManifest(long org,long id);

    record Revision(String id,long number,long manifest,String digest,String reason,String author,
                    OffsetDateTime created,boolean backup,String versionLabel) {}
    @Select("""
        SELECT r.public_id::text,r.revision_key,m.id,m.digest,r.reason,u.display_name,r.created_at,
            EXISTS(SELECT 1 FROM asset_location l WHERE (l.org_id,l.product_id,l.asset_ref,l.revision_key)
                =(r.org_id,r.product_id,r.asset_ref,r.revision_key) AND l.volume_ref=#{volume}::uuid),v.version_label
        FROM asset_revision r JOIN asset_manifest m ON (m.org_id,m.id)=(r.org_id,r.asset_manifest_id)
        JOIN iam_account u ON (u.org_id,u.id)=(r.org_id,r.created_by)
        JOIN v_asset_version v ON (v.org_id,v.product_id,v.asset_ref,v.id)=(r.org_id,r.product_id,r.asset_ref,r.id)
        WHERE r.org_id=#{org} AND r.product_id=#{a.productId} AND r.asset_ref=#{a.ref}::uuid AND r.frozen
        ORDER BY r.revision_key
        """)
    List<Revision> revisions(long org,Asset a,String volume);
    @Insert("""
        INSERT INTO asset_revision(org_id,product_id,asset_ref,public_id,revision_key,asset_manifest_id,reason,change_kind,created_by)
        VALUES(#{org},#{m.product},#{m.asset}::uuid,#{ref}::uuid,#{number},#{m.id},#{reason},#{level},#{actor})
        """)
    int addRevision(long org,long actor,Manifest m,String ref,long number,String reason,String level);
    @Select("""
        SELECT version_label FROM v_asset_version WHERE org_id=#{org} AND product_id=#{product}
        AND asset_ref=#{ref}::uuid AND revision_key=#{number}
        """)
    String versionLabel(long org,long product,String ref,long number);
    record Edge(String assetId,String revision,String purpose,String conditionRef,String locatorRef) {}
    @Select("""
        SELECT target_asset_ref::text,target_revision_key::text,purpose,condition_ref,locator_ref
        FROM asset_dependency WHERE org_id=#{org} AND product_id=#{a.productId} AND asset_ref=#{a.ref}::uuid
        AND revision_key=#{number} ORDER BY edge_key
        """)
    List<Edge> edges(long org,Asset a,long number);
    @Insert("""
        INSERT INTO asset_dependency(org_id,product_id,asset_ref,revision_key,edge_key,target_asset_ref,
            target_revision_key,purpose,condition_ref,locator_ref,created_by)
        VALUES(#{org},#{m.product},#{m.asset}::uuid,#{number},#{index},#{e.assetId}::uuid,
            #{e.revision}::bigint,#{e.purpose},#{e.conditionRef},#{e.locatorRef},#{actor})
        """)
    int addEdge(long org,long actor,Manifest m,long number,long index,Edge e);
    @Update("UPDATE asset_revision SET frozen=true WHERE org_id=#{org} AND public_id=#{ref}::uuid AND NOT frozen")
    int freezeRevision(long org,String ref);

    record Draft(long id,String ref,String asset,long base,String content,long seq,String status) {}
    String DRAFT = """
        SELECT d.id,d.public_id::text,d.asset_ref::text,d.base_revision_key,m.public_id::text AS content_ref,d.lock_version,d.status
        FROM asset_draft d JOIN asset_manifest m ON (m.org_id,m.id)=(d.org_id,d.asset_manifest_id)
        WHERE d.org_id=#{org}
        """;
    @Select(DRAFT+" AND d.asset_ref=#{asset}::uuid AND d.status='editing'")
    Draft openDraft(long org,String asset);
    @Select(DRAFT+" AND d.public_id=#{ref}::uuid")
    Draft assetDraft(long org,String ref);
    @Insert("""
        INSERT INTO asset_draft(org_id,product_id,asset_ref,public_id,base_revision_key,asset_manifest_id,status,created_by,updated_by)
        VALUES(#{org},#{m.product},#{m.asset}::uuid,#{ref}::uuid,#{base},#{m.id},'editing',#{actor},#{actor})
        """)
    int startDraft(long org,long actor,Manifest m,String ref,long base);
    @Update("""
        UPDATE asset_draft SET asset_manifest_id=#{m.id},status=#{state},updated_at=clock_timestamp(),
          updated_by=#{actor},lock_version=lock_version+1
        WHERE org_id=#{org} AND id=#{d.id} AND asset_ref=#{m.asset}::uuid AND status='editing' AND lock_version=#{d.seq}
        """)
    int updateDraft(long org,long actor,Draft d,Manifest m,String state);
    @Insert("""
        INSERT INTO asset_recovery(org_id,product_id,asset_ref,asset_draft_id,point_no,asset_manifest_id,created_by)
        VALUES(#{org},#{a.productId},#{a.ref}::uuid,#{d.id},#{point},#{manifest},#{actor})
        """)
    int savePoint(long org,long actor,Asset a,Draft d,long manifest,long point);
    record Point(String id,String content) {}
    @Select("""
        SELECT r.point_no::text,m.public_id::text FROM asset_recovery r
        JOIN asset_manifest m ON (m.org_id,m.id)=(r.org_id,r.asset_manifest_id)
        WHERE r.org_id=#{org} AND r.product_id=#{product} AND r.asset_ref=#{asset}::uuid AND r.asset_draft_id=#{draft} ORDER BY r.point_no DESC
        """)
    List<Point> points(long org,long product,String asset,long draft);
    @Insert("""
        INSERT INTO asset_location(org_id,product_id,asset_ref,revision_key,volume_ref,created_by)
        VALUES(#{org},#{a.productId},#{a.ref}::uuid,#{number},#{volume}::uuid,#{actor})
        """)
    int locate(long org,long actor,Asset a,long number,String volume);
    @Insert("""
        INSERT INTO product_asset_listing(org_id,product_id,asset_ref,product_version,listed,decision_ref,actor_id)
        VALUES(#{org},#{a.productId},#{a.ref}::uuid,#{version},#{listed},#{trace}::uuid,#{actor})
        """)
    int listing(long org,long actor,Asset a,long version,boolean listed,String trace);
    record Listing(long seq,boolean listed,String actor,OffsetDateTime time) {}
    @Select("""
        SELECT l.product_version,l.listed,u.display_name,l.occurred_at FROM product_asset_listing l
        JOIN iam_account u ON (u.org_id,u.id)=(l.org_id,l.actor_id)
        WHERE l.org_id=#{org} AND l.product_id=#{a.productId} AND l.asset_ref=#{a.ref}::uuid ORDER BY l.product_version DESC
        """)
    List<Listing> listings(long org,Asset a);
}
