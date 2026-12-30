package cn.mayne.sunmao.asset;

import java.time.OffsetDateTime;
import java.util.List;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

/** Personal assets never derive authorization from a product membership. */
public interface LibraryMapper {
    record Personal(long id, String ref, String type, long seq) {}
    record Source(long id, String ref, String path, String origin, String sha, long size,
                  String volume, String digest, long count, OffsetDateTime received, String uploader) {
        AssetMapper.File file() { return new AssetMapper.File(ref,ref,digest,count,volume); }
    }
    record Point(long id, long key, Long version, String name, String description, String reason,
                 String ref, String volume, String digest, long size, OffsetDateTime saved, String author,
                 boolean replicated,String versionLabel) {
        AssetMapper.File file() { return new AssetMapper.File(ref,ref,digest,size,volume); }
    }
    record Relation(String asset, long version, String purpose, String name, String type, String versionLabel) {}
    record Summary(String id, String type, long seq, String name, String description, Long version,
                   boolean draft, boolean imported, OffsetDateTime saved, String versionLabel) {}

    @Select("""
        SELECT EXISTS(SELECT FROM library_asset WHERE org_id=#{org} AND owner_user_id=#{user})
            OR EXISTS(SELECT FROM library_source WHERE org_id=#{org} AND owner_user_id=#{user})
        """)
    boolean hasPersonalAssets(long org, long user);

    @Select("""
        SELECT a.public_id::text,a.type_code,a.lock_version,s.name,s.description,
             v.version_no,s.version_no IS NULL,s.source_count>0,s.created_at,v.version_label
        FROM library_asset a JOIN library_snapshot s ON (s.org_id,s.asset_id,s.revision_key)
            =(a.org_id,a.id,a.lock_version) AND s.frozen
        LEFT JOIN LATERAL (SELECT version_no,version_label FROM v_library_version
            WHERE org_id=a.org_id AND owner_user_id=a.owner_user_id AND asset_id=a.id
            ORDER BY version_no DESC LIMIT 1) v ON true
        WHERE a.org_id=#{org} AND a.owner_user_id=#{user} ORDER BY s.created_at DESC, a.id DESC
        """)
    List<Summary> personalAssets(long org,long user);

    @Select("""
        SELECT id,public_id::text,type_code,lock_version FROM library_asset
        WHERE org_id=#{org} AND owner_user_id=#{user} AND public_id=#{ref}::uuid FOR UPDATE
        """)
    Personal personal(long org,long user,String ref);

    @Insert("""
        INSERT INTO library_asset(org_id,owner_user_id,public_id,type_code,created_by,updated_by)
        VALUES(#{org},#{user},#{ref}::uuid,#{type},#{user},#{user})
        """)
    int createPersonal(long org,long user,String ref,String type);

    @Update("""
        UPDATE library_asset SET lock_version=lock_version+1,updated_by=#{user},updated_at=clock_timestamp()
        WHERE org_id=#{org} AND owner_user_id=#{user} AND id=#{asset.id} AND lock_version=#{asset.seq}
        """)
    int advancePersonal(long org,long user,Personal asset);

    String SOURCES="""
        SELECT s.id,s.public_id::text,s.file_path,s.source_name,s.raw_digest,s.raw_size,s.volume_ref::text,
          s.digest,s.byte_count,s.created_at,u.display_name FROM library_source s
        JOIN iam_account u ON (u.org_id,u.id)=(s.org_id,s.created_by)
        WHERE s.org_id=#{org} AND s.owner_user_id=#{user}
        """;
    @Select("""
        SELECT EXISTS (SELECT FROM library_origin l JOIN library_copy c
            ON c.org_id=l.org_id AND c.snapshot_id=l.snapshot_id
            WHERE l.org_id=#{org} AND l.owner_user_id=#{user} AND l.source_id=#{source}
                AND c.volume_ref=#{volume}::uuid)
        """)
    boolean sourceCopy(long org,long user,long source,String volume);
    @Select(SOURCES+" ORDER BY s.created_at DESC,s.id DESC")
    List<Source> personalSources(long org,long user);
    @Select(SOURCES+" AND s.public_id=#{ref}::uuid")
    Source personalSource(long org,long user,String ref);
    @Select(SOURCES+"""
        AND EXISTS (SELECT FROM library_origin l WHERE l.org_id=s.org_id AND l.snapshot_id=#{point}
          AND l.source_id=s.id) ORDER BY s.public_id
        """)
    List<Source> snapshotSources(long org,long user,long point);

    @Insert("""
        INSERT INTO library_source(org_id,owner_user_id,public_id,file_path,source_name,raw_digest,raw_size,
            volume_ref,digest,byte_count,created_by)
        VALUES(#{org},#{user},#{file.ref}::uuid,#{path},#{origin},#{sha},#{size},
            #{file.volume}::uuid,#{file.digest},#{file.size},#{user})
        """)
    int receiveSource(long org,long user,AssetMapper.File file,String path,String origin,String sha,long size);

    @Select("""
        SELECT coalesce(max(version_no),0) FROM library_snapshot
        WHERE org_id=#{org} AND owner_user_id=#{user} AND asset_id=#{asset} AND frozen
        """)
    long lastVersion(long org,long user,long asset);

    @Select("""
        SELECT s.id,s.revision_key,s.version_no,s.name,s.description,s.reason,s.body_ref::text,s.volume_ref::text,
            s.digest,s.byte_count,s.created_at,u.display_name,EXISTS(
                SELECT FROM library_copy c WHERE c.org_id=s.org_id AND c.snapshot_id=s.id
                   AND c.volume_ref=#{volume}::uuid), v.version_label
        FROM library_snapshot s JOIN iam_account u ON (u.org_id,u.id)=(s.org_id,s.created_by)
        LEFT JOIN v_library_version v ON (v.org_id,v.owner_user_id,v.asset_id,v.id)=(s.org_id,s.owner_user_id,s.asset_id,s.id)
        WHERE s.org_id=#{org} AND s.owner_user_id=#{user} AND s.asset_id=#{asset} AND s.frozen
        ORDER BY s.revision_key DESC
        """)
    List<Point> personalHistory(long org,long user,long asset,String volume);

    @Select("""
        SELECT a.public_id::text,s.version_no,d.purpose,s.name,a.type_code,v.version_label FROM library_dependency d
        JOIN library_snapshot s ON (s.org_id,s.id)=(d.org_id,d.target_snapshot_id)
        JOIN library_asset a ON (a.org_id,a.id)=(s.org_id,s.asset_id)
        JOIN v_library_version v ON (v.org_id,v.owner_user_id,v.asset_id,v.id)=(s.org_id,s.owner_user_id,s.asset_id,s.id)
        WHERE d.org_id=#{org} AND d.owner_user_id=#{user} AND d.snapshot_id=#{point}
            AND s.frozen AND s.version_no IS NOT NULL ORDER BY a.public_id,d.purpose
        """)
    List<Relation> personalLinks(long org,long user,long point);

    @Select(value="""
        INSERT INTO library_snapshot(org_id,owner_user_id,asset_id,revision_key,version_no,name,description,
            reason,change_kind,body_ref,volume_ref,digest,byte_count,source_count,dependency_count,created_by)
        VALUES(#{org},#{user},#{asset},#{seq},#{version},#{name},#{description},#{reason},#{level},
            #{file.ref}::uuid,#{file.volume}::uuid,#{file.digest},#{file.size},#{sources},#{links},#{user})
        RETURNING id
        """,affectData=true)
    long addPersonalPoint(long org,long user,long asset,long seq,Long version,String name,String description,
                          String reason,String level,AssetMapper.File file,int sources,int links);

    @Insert("""
        INSERT INTO library_origin(org_id,owner_user_id,snapshot_id,source_id,created_by)
        VALUES(#{org},#{user},#{point},#{source},#{user})
        """)
    int personalOrigin(long org,long user,long point,long source);
    @Insert("""
        INSERT INTO library_dependency(org_id,owner_user_id,snapshot_id,target_snapshot_id,purpose,created_by)
        VALUES(#{org},#{user},#{point},#{target},#{purpose},#{user})
        """)
    int personalDependency(long org,long user,long point,long target,String purpose);
    @Update("""
        UPDATE library_snapshot SET frozen=true WHERE org_id=#{org} AND owner_user_id=#{user} AND id=#{point} AND NOT frozen
        """)
    int freezePersonal(long org,long user,long point);
    @Insert("""
        INSERT INTO library_copy(org_id,owner_user_id,snapshot_id,volume_ref,created_by)
        VALUES(#{org},#{user},#{point},#{volume}::uuid,#{user})
        ON CONFLICT (org_id,snapshot_id,volume_ref) DO NOTHING
        """)
    int copyPersonal(long org,long user,long point,String volume);
}
