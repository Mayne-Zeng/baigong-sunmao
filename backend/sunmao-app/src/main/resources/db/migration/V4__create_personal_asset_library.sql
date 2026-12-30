SET LOCAL search_path = iam, pg_catalog;
CREATE TABLE library_asset (
    id bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
    org_id bigint NOT NULL,
    owner_user_id bigint NOT NULL,
    public_id uuid NOT NULL,
    type_code text NOT NULL,
    created_at timestamptz DEFAULT statement_timestamp() NOT NULL,
    created_by bigint NOT NULL,
    updated_at timestamptz DEFAULT statement_timestamp() NOT NULL,
    updated_by bigint NOT NULL,
    lock_version bigint DEFAULT 1 NOT NULL,
    CONSTRAINT pk_library_asset PRIMARY KEY (id),
    CONSTRAINT uk_library_asset_business UNIQUE (org_id, public_id),
    CONSTRAINT uk_library_asset_scope UNIQUE (org_id, owner_user_id, id),
    CONSTRAINT ck_library_asset_category CHECK (type_code ~ '^(01[.]0[1-4]|02[.]0[1-4]|03[.]0[1-7]|04[.]0[1-5]|05[.]0[1-9]|06[.]0[1-4]|07[.]0[1-6]|08[.]0[1-4]|09[.]0[1-7])$'),
    CONSTRAINT ck_library_asset_version CHECK (lock_version > 0),
    CONSTRAINT ck_library_asset_owner CHECK (owner_user_id=created_by AND owner_user_id=updated_by),
    CONSTRAINT fk_library_asset_actor FOREIGN KEY (org_id, created_by) REFERENCES iam_account (org_id, id),
    CONSTRAINT fk_library_asset_writer FOREIGN KEY (org_id, updated_by) REFERENCES iam_account (org_id, id),
    CONSTRAINT fk_library_asset_owner FOREIGN KEY (org_id, owner_user_id) REFERENCES iam_account (org_id, id)
);
COMMENT ON TABLE library_asset IS '每行一份独立的个人资产，终身绑定所有者与二级类型';
COMMENT ON COLUMN library_asset.id IS '数据库生成的内部行号';
COMMENT ON COLUMN library_asset.org_id IS '受信主体所属组织';
COMMENT ON COLUMN library_asset.owner_user_id IS '当前组织内拥有本件资料的账号内码';
COMMENT ON COLUMN library_asset.public_id IS '组织内公开定位号，使用时另核权限';
COMMENT ON COLUMN library_asset.type_code IS '九大类目录内的二级类型编号';
COMMENT ON COLUMN library_asset.created_at IS '首次记录时间';
COMMENT ON COLUMN library_asset.created_by IS '实际登记账号内码';
COMMENT ON COLUMN library_asset.updated_at IS '最近操作时间';
COMMENT ON COLUMN library_asset.updated_by IS '最近操作账号内码';
COMMENT ON COLUMN library_asset.lock_version IS '并发修改序号，从一开始';
GRANT SELECT, INSERT, UPDATE (updated_at, updated_by, lock_version) ON library_asset TO sunmao_identity;

CREATE TABLE library_source (
    id bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
    org_id bigint NOT NULL,
    owner_user_id bigint NOT NULL,
    public_id uuid NOT NULL,
    file_path text NOT NULL,
    source_name text NOT NULL,
    raw_digest text NOT NULL,
    raw_size bigint NOT NULL,
    volume_ref uuid NOT NULL,
    digest text NOT NULL,
    byte_count bigint NOT NULL,
    created_at timestamptz DEFAULT statement_timestamp() NOT NULL,
    created_by bigint NOT NULL,
    CONSTRAINT pk_library_source PRIMARY KEY (id),
    CONSTRAINT uk_library_source_business UNIQUE (org_id, public_id),
    CONSTRAINT uk_library_source_scope UNIQUE (org_id, owner_user_id, id),
    CONSTRAINT ck_library_source_file CHECK (btrim(file_path)<>'' AND btrim(source_name)<>'' AND raw_digest ~ '^[a-f0-9]{64}$' AND raw_size BETWEEN 0 AND 12582912),
    CONSTRAINT ck_library_source_object CHECK (digest ~ '^[a-f0-9]{64}$' AND byte_count BETWEEN 1 AND 16777216),
    CONSTRAINT ck_library_source_owner CHECK (owner_user_id=created_by),
    CONSTRAINT fk_library_source_actor FOREIGN KEY (org_id, created_by) REFERENCES iam_account (org_id, id),
    CONSTRAINT fk_library_source_owner FOREIGN KEY (org_id, owner_user_id) REFERENCES iam_account (org_id, id)
);
COMMENT ON TABLE library_source IS '每行一次独立接收的只读原件，解析失败或尚未创建资产也留存';
COMMENT ON COLUMN library_source.id IS '数据库生成的内部行号';
COMMENT ON COLUMN library_source.org_id IS '受信主体所属组织';
COMMENT ON COLUMN library_source.owner_user_id IS '当前组织内拥有本件资料的账号内码';
COMMENT ON COLUMN library_source.public_id IS '组织内公开定位号，使用时另核权限';
COMMENT ON COLUMN library_source.file_path IS '接收时的相对路径，不能作为本机物理路径';
COMMENT ON COLUMN library_source.source_name IS '上传时注明的来源';
COMMENT ON COLUMN library_source.raw_digest IS '原件字节的 SHA-256 摘要';
COMMENT ON COLUMN library_source.raw_size IS '原件字节数';
COMMENT ON COLUMN library_source.volume_ref IS '主存储卷的固定标识';
COMMENT ON COLUMN library_source.digest IS '卷内不可变对象的 SHA-256 摘要';
COMMENT ON COLUMN library_source.byte_count IS '卷内对象的 UTF8 字节数';
COMMENT ON COLUMN library_source.created_at IS '首次记录时间';
COMMENT ON COLUMN library_source.created_by IS '实际登记账号内码';
GRANT SELECT, INSERT ON library_source TO sunmao_identity;

CREATE TABLE library_snapshot (
    id bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
    org_id bigint NOT NULL,
    owner_user_id bigint NOT NULL,
    asset_id bigint NOT NULL,
    revision_key bigint NOT NULL,
    version_no bigint,
    name text NOT NULL,
    description text NOT NULL,
    reason text NOT NULL,
    body_ref uuid NOT NULL,
    volume_ref uuid NOT NULL,
    digest text NOT NULL,
    byte_count bigint NOT NULL,
    source_count integer NOT NULL,
    dependency_count integer NOT NULL,
    frozen boolean DEFAULT false NOT NULL,
    created_at timestamptz DEFAULT statement_timestamp() NOT NULL,
    created_by bigint NOT NULL,
    CONSTRAINT pk_library_snapshot PRIMARY KEY (id),
    CONSTRAINT uk_library_snapshot_business UNIQUE (org_id, asset_id, revision_key),
    CONSTRAINT uk_library_snapshot_scope UNIQUE (org_id, owner_user_id, id),
    CONSTRAINT uk_library_snapshot_body UNIQUE (org_id, body_ref),
    CONSTRAINT uk_library_snapshot_version UNIQUE (org_id, asset_id, version_no),
    CONSTRAINT ck_library_snapshot_object CHECK (digest ~ '^[a-f0-9]{64}$' AND byte_count BETWEEN 1 AND 16777216),
    CONSTRAINT ck_library_snapshot_revision CHECK (revision_key>0 AND btrim(name)<>'' AND (version_no IS NULL OR version_no>0 AND btrim(reason)<>'')),
    CONSTRAINT ck_library_snapshot_counts CHECK (source_count BETWEEN 0 AND 100 AND dependency_count BETWEEN 0 AND 100),
    CONSTRAINT ck_library_snapshot_owner CHECK (owner_user_id=created_by),
    CONSTRAINT fk_library_snapshot_asset FOREIGN KEY (org_id, owner_user_id, asset_id) REFERENCES library_asset (org_id, owner_user_id, id),
    CONSTRAINT fk_library_snapshot_actor FOREIGN KEY (org_id, created_by) REFERENCES iam_account (org_id, id),
    CONSTRAINT fk_library_snapshot_owner FOREIGN KEY (org_id, owner_user_id) REFERENCES iam_account (org_id, id)
);
COMMENT ON TABLE library_snapshot IS '每行一次不可变保存，草稿恢复点和正式版分别展示';
COMMENT ON COLUMN library_snapshot.id IS '数据库生成的内部行号';
COMMENT ON COLUMN library_snapshot.org_id IS '受信主体所属组织';
COMMENT ON COLUMN library_snapshot.owner_user_id IS '当前组织内拥有本件资料的账号内码';
COMMENT ON COLUMN library_snapshot.asset_id IS '所属独立资产内码';
COMMENT ON COLUMN library_snapshot.revision_key IS '资产内的实际保存次序';
COMMENT ON COLUMN library_snapshot.version_no IS '同一资产内的正式版号，草稿为空';
COMMENT ON COLUMN library_snapshot.name IS '该次保存的资产名称';
COMMENT ON COLUMN library_snapshot.description IS '该次保存的用途说明';
COMMENT ON COLUMN library_snapshot.reason IS '正式版本的变更说明';
COMMENT ON COLUMN library_snapshot.body_ref IS '整份内容在受控卷内的固定对象标识';
COMMENT ON COLUMN library_snapshot.volume_ref IS '主存储卷的固定标识';
COMMENT ON COLUMN library_snapshot.digest IS '卷内不可变对象的 SHA-256 摘要';
COMMENT ON COLUMN library_snapshot.byte_count IS '卷内对象的 UTF8 字节数';
COMMENT ON COLUMN library_snapshot.source_count IS '应冻结的不同来源件数';
COMMENT ON COLUMN library_snapshot.dependency_count IS '应冻结的用途引用条数';
COMMENT ON COLUMN library_snapshot.frozen IS '事务内组装完成后置真，未冻结不得提交';
COMMENT ON COLUMN library_snapshot.created_at IS '首次记录时间';
COMMENT ON COLUMN library_snapshot.created_by IS '实际登记账号内码';
GRANT SELECT, INSERT (org_id, owner_user_id, asset_id, revision_key, version_no, name, description, reason, body_ref, volume_ref, digest, byte_count, source_count, dependency_count, created_by), UPDATE (frozen) ON library_snapshot TO sunmao_identity;

CREATE TABLE library_origin (
    org_id bigint NOT NULL,
    owner_user_id bigint NOT NULL,
    snapshot_id bigint NOT NULL,
    source_id bigint NOT NULL,
    created_at timestamptz DEFAULT statement_timestamp() NOT NULL,
    created_by bigint NOT NULL,
    CONSTRAINT pk_library_origin PRIMARY KEY (org_id, snapshot_id, source_id),
    CONSTRAINT ck_library_origin_owner CHECK (owner_user_id=created_by),
    CONSTRAINT fk_library_origin_snapshot FOREIGN KEY (org_id, owner_user_id, snapshot_id) REFERENCES library_snapshot (org_id, owner_user_id, id),
    CONSTRAINT fk_library_origin_source FOREIGN KEY (org_id, owner_user_id, source_id) REFERENCES library_source (org_id, owner_user_id, id),
    CONSTRAINT fk_library_origin_actor FOREIGN KEY (org_id, created_by) REFERENCES iam_account (org_id, id),
    CONSTRAINT fk_library_origin_owner FOREIGN KEY (org_id, owner_user_id) REFERENCES iam_account (org_id, id)
);
COMMENT ON TABLE library_origin IS '每行一份快照引用的一次原件接收，来源可被多份资产复用';
COMMENT ON COLUMN library_origin.org_id IS '受信主体所属组织';
COMMENT ON COLUMN library_origin.owner_user_id IS '当前组织内拥有本件资料的账号内码';
COMMENT ON COLUMN library_origin.snapshot_id IS '来源归属的保存点';
COMMENT ON COLUMN library_origin.source_id IS '原始接收记录';
COMMENT ON COLUMN library_origin.created_at IS '首次记录时间';
COMMENT ON COLUMN library_origin.created_by IS '实际登记账号内码';
GRANT SELECT, INSERT ON library_origin TO sunmao_identity;

CREATE TABLE library_dependency (
    org_id bigint NOT NULL,
    owner_user_id bigint NOT NULL,
    snapshot_id bigint NOT NULL,
    target_snapshot_id bigint NOT NULL,
    purpose text NOT NULL,
    created_at timestamptz DEFAULT statement_timestamp() NOT NULL,
    created_by bigint NOT NULL,
    CONSTRAINT pk_library_dependency PRIMARY KEY (org_id, snapshot_id, target_snapshot_id, purpose),
    CONSTRAINT ck_library_dependency_purpose CHECK (purpose IN ('runtime','verification','history') AND snapshot_id<>target_snapshot_id),
    CONSTRAINT ck_library_dependency_owner CHECK (owner_user_id=created_by),
    CONSTRAINT fk_library_dependency_snapshot FOREIGN KEY (org_id, owner_user_id, snapshot_id) REFERENCES library_snapshot (org_id, owner_user_id, id),
    CONSTRAINT fk_library_dependency_target FOREIGN KEY (org_id, owner_user_id, target_snapshot_id) REFERENCES library_snapshot (org_id, owner_user_id, id),
    CONSTRAINT fk_library_dependency_actor FOREIGN KEY (org_id, created_by) REFERENCES iam_account (org_id, id),
    CONSTRAINT fk_library_dependency_owner FOREIGN KEY (org_id, owner_user_id) REFERENCES iam_account (org_id, id)
);
COMMENT ON TABLE library_dependency IS '每行一份快照对另一份资产整版的特定用途引用';
COMMENT ON COLUMN library_dependency.org_id IS '受信主体所属组织';
COMMENT ON COLUMN library_dependency.owner_user_id IS '当前组织内拥有本件资料的账号内码';
COMMENT ON COLUMN library_dependency.snapshot_id IS '本次保存点';
COMMENT ON COLUMN library_dependency.target_snapshot_id IS '目标资产的正式版本内码';
COMMENT ON COLUMN library_dependency.purpose IS '依赖用途，内部条目不单独作引用';
COMMENT ON COLUMN library_dependency.created_at IS '首次记录时间';
COMMENT ON COLUMN library_dependency.created_by IS '实际登记账号内码';
GRANT SELECT, INSERT ON library_dependency TO sunmao_identity;

CREATE TABLE library_copy (
    org_id bigint NOT NULL,
    owner_user_id bigint NOT NULL,
    snapshot_id bigint NOT NULL,
    volume_ref uuid NOT NULL,
    created_at timestamptz DEFAULT statement_timestamp() NOT NULL,
    created_by bigint NOT NULL,
    CONSTRAINT pk_library_copy PRIMARY KEY (org_id, snapshot_id, volume_ref),
    CONSTRAINT ck_library_copy_owner CHECK (owner_user_id=created_by),
    CONSTRAINT fk_library_copy_snapshot FOREIGN KEY (org_id, owner_user_id, snapshot_id) REFERENCES library_snapshot (org_id, owner_user_id, id),
    CONSTRAINT fk_library_copy_actor FOREIGN KEY (org_id, created_by) REFERENCES iam_account (org_id, id),
    CONSTRAINT fk_library_copy_owner FOREIGN KEY (org_id, owner_user_id) REFERENCES iam_account (org_id, id)
);
COMMENT ON TABLE library_copy IS '每行一次已核对完成的整版内容及来源副本';
COMMENT ON COLUMN library_copy.org_id IS '受信主体所属组织';
COMMENT ON COLUMN library_copy.owner_user_id IS '当前组织内拥有本件资料的账号内码';
COMMENT ON COLUMN library_copy.snapshot_id IS '复制对象的保存点';
COMMENT ON COLUMN library_copy.volume_ref IS '已验证的本地第二卷标识';
COMMENT ON COLUMN library_copy.created_at IS '首次记录时间';
COMMENT ON COLUMN library_copy.created_by IS '实际登记账号内码';
GRANT SELECT, INSERT ON library_copy TO sunmao_identity;

-- The owner row serializes receipt and old clients' account deletion.
CREATE FUNCTION require_library_owner() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,iam AS $$
BEGIN
    PERFORM 1 FROM iam_account WHERE org_id=NEW.org_id AND id=NEW.owner_user_id
        AND enabled AND deleted_at IS NULL FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'inactive owner' USING ERRCODE='23514'; END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER trg_library_source_owner BEFORE INSERT ON library_source FOR EACH ROW EXECUTE FUNCTION require_library_owner();
CREATE TRIGGER trg_library_asset_owner BEFORE INSERT ON library_asset FOR EACH ROW EXECUTE FUNCTION require_library_owner();

CREATE FUNCTION protect_library_owner() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,iam AS $$
BEGIN
    IF NEW.deleted_at IS NOT NULL AND OLD.deleted_at IS NULL AND (
        EXISTS(SELECT FROM library_asset WHERE org_id=OLD.org_id AND owner_user_id=OLD.id)
        OR EXISTS(SELECT FROM library_source WHERE org_id=OLD.org_id AND owner_user_id=OLD.id))
    THEN RAISE EXCEPTION 'library owner' USING ERRCODE='23514'; END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER trg_iam_account_library BEFORE UPDATE OF deleted_at ON iam_account FOR EACH ROW EXECUTE FUNCTION protect_library_owner();

CREATE FUNCTION guard_library_snapshot() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,iam AS $$
DECLARE parent library_snapshot%ROWTYPE;
BEGIN
    IF TG_TABLE_NAME='library_snapshot' THEN
        IF OLD.frozen OR NOT NEW.frozen OR to_jsonb(OLD)-'frozen'<>to_jsonb(NEW)-'frozen'
            OR NEW.source_count<>(SELECT count(*) FROM library_origin WHERE org_id=OLD.org_id AND snapshot_id=OLD.id)
            OR NEW.dependency_count<>(SELECT count(*) FROM library_dependency WHERE org_id=OLD.org_id AND snapshot_id=OLD.id)
        THEN RAISE EXCEPTION 'incomplete or frozen' USING ERRCODE='23514'; END IF;
        RETURN NEW;
    END IF;
    SELECT * INTO STRICT parent FROM library_snapshot WHERE org_id=NEW.org_id
        AND owner_user_id=NEW.owner_user_id AND id=NEW.snapshot_id FOR UPDATE;
    IF TG_TABLE_NAME='library_copy' THEN
        IF NOT parent.frozen OR parent.version_no IS NULL OR NEW.volume_ref=parent.volume_ref
        THEN RAISE EXCEPTION 'invalid copy' USING ERRCODE='23514'; END IF;
        RETURN NEW;
    END IF;
    IF parent.frozen THEN RAISE EXCEPTION 'frozen' USING ERRCODE='23514'; END IF;
    IF TG_TABLE_NAME='library_dependency' THEN
        IF NOT EXISTS(SELECT FROM library_snapshot WHERE org_id=NEW.org_id AND id=NEW.target_snapshot_id
            AND owner_user_id=NEW.owner_user_id AND version_no IS NOT NULL AND frozen AND asset_id<>parent.asset_id)
        THEN RAISE EXCEPTION 'invalid dependency' USING ERRCODE='23514'; END IF;
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER trg_library_snapshot_freeze BEFORE UPDATE ON library_snapshot FOR EACH ROW EXECUTE FUNCTION guard_library_snapshot();
CREATE TRIGGER trg_library_origin_attach BEFORE INSERT ON library_origin FOR EACH ROW EXECUTE FUNCTION guard_library_snapshot();
CREATE TRIGGER trg_library_dependency_attach BEFORE INSERT ON library_dependency FOR EACH ROW EXECUTE FUNCTION guard_library_snapshot();
CREATE TRIGGER trg_library_copy_attach BEFORE INSERT ON library_copy FOR EACH ROW EXECUTE FUNCTION guard_library_snapshot();

CREATE FUNCTION require_library_freeze() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,iam AS $$
BEGIN
    IF NOT EXISTS(SELECT FROM library_snapshot WHERE org_id=NEW.org_id AND id=NEW.id AND frozen)
    THEN RAISE EXCEPTION 'unfinished snapshot' USING ERRCODE='23514'; END IF;
    RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER trg_library_snapshot_commit AFTER INSERT ON library_snapshot
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION require_library_freeze();
