SET LOCAL search_path = iam, pg_catalog;
CREATE TABLE storage_object (
    id bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
    org_id bigint NOT NULL,
    product_id bigint NOT NULL,
    public_id uuid NOT NULL,
    asset_ref uuid NOT NULL,
    digest text NOT NULL,
    byte_count bigint NOT NULL,
    volume_ref uuid NOT NULL,
    created_at timestamptz DEFAULT statement_timestamp() NOT NULL,
    created_by bigint NOT NULL,
    CONSTRAINT pk_storage_object PRIMARY KEY (id),
    CONSTRAINT uk_storage_object_business UNIQUE (org_id, public_id),
    CONSTRAINT uk_storage_object_scope UNIQUE (org_id, product_id, asset_ref, id),
    CONSTRAINT ck_storage_object_digest CHECK (digest ~ '^[0-9a-f]{64}$'),
    CONSTRAINT ck_storage_object_size CHECK (byte_count BETWEEN 1 AND 4194304),
    CONSTRAINT fk_storage_object_product FOREIGN KEY (org_id, product_id) REFERENCES product (org_id, id),
    CONSTRAINT fk_storage_object_actor FOREIGN KEY (org_id, created_by) REFERENCES iam_account (org_id, id)
);
COMMENT ON TABLE storage_object IS '一行一个产品原件范围内预置的不可变文件，卷内按公开定位号解析';
COMMENT ON COLUMN storage_object.id IS '数据库生成的内部行号';
COMMENT ON COLUMN storage_object.org_id IS '受信主体所属组织';
COMMENT ON COLUMN storage_object.product_id IS '原件所属产品内码';
COMMENT ON COLUMN storage_object.public_id IS '组织内公开定位号，使用时另核权限';
COMMENT ON COLUMN storage_object.asset_ref IS '登记前预分配、登记后由同产品原件公开标识约束的文件范围';
COMMENT ON COLUMN storage_object.digest IS '按原始字节计算的 SHA-256 十六进制摘要';
COMMENT ON COLUMN storage_object.byte_count IS '文件实际字节数';
COMMENT ON COLUMN storage_object.volume_ref IS '受信配置的主卷标识';
COMMENT ON COLUMN storage_object.created_at IS '首次记录时间';
COMMENT ON COLUMN storage_object.created_by IS '实际登记账号内码';
GRANT SELECT, INSERT ON storage_object TO sunmao_identity;

CREATE TABLE asset_manifest (
    id bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
    org_id bigint NOT NULL,
    product_id bigint NOT NULL,
    public_id uuid NOT NULL,
    asset_ref uuid NOT NULL,
    digest text NOT NULL,
    entry_path text NOT NULL,
    frozen boolean DEFAULT false NOT NULL,
    created_at timestamptz DEFAULT statement_timestamp() NOT NULL,
    created_by bigint NOT NULL,
    CONSTRAINT pk_asset_manifest PRIMARY KEY (id),
    CONSTRAINT uk_asset_manifest_business UNIQUE (org_id, public_id),
    CONSTRAINT uk_asset_manifest_scope UNIQUE (org_id, product_id, asset_ref, id),
    CONSTRAINT uk_asset_manifest_origin UNIQUE (org_id, product_id, asset_ref, public_id),
    CONSTRAINT ck_asset_manifest_digest CHECK (digest ~ '^[0-9a-f]{64}$'),
    CONSTRAINT ck_asset_manifest_entry CHECK (entry_path='index.md'),
    CONSTRAINT fk_asset_manifest_product FOREIGN KEY (org_id, product_id) REFERENCES product (org_id, id),
    CONSTRAINT fk_asset_manifest_actor FOREIGN KEY (org_id, created_by) REFERENCES iam_account (org_id, id)
);
COMMENT ON TABLE asset_manifest IS '一行一份同原件的完整清单，可由恢复点和修订重复引用';
COMMENT ON COLUMN asset_manifest.id IS '数据库生成的内部行号';
COMMENT ON COLUMN asset_manifest.org_id IS '受信主体所属组织';
COMMENT ON COLUMN asset_manifest.product_id IS '原件所属产品内码';
COMMENT ON COLUMN asset_manifest.public_id IS '组织内公开定位号，使用时另核权限';
COMMENT ON COLUMN asset_manifest.asset_ref IS '登记前预分配、登记后由同产品原件公开标识约束的文件范围';
COMMENT ON COLUMN asset_manifest.digest IS '入口、路径及文件摘要的有序清单指纹';
COMMENT ON COLUMN asset_manifest.entry_path IS '清单中主正文的相对路径';
COMMENT ON COLUMN asset_manifest.frozen IS '事务内组装完成后置真，未冻结不得提交';
COMMENT ON COLUMN asset_manifest.created_at IS '首次记录时间';
COMMENT ON COLUMN asset_manifest.created_by IS '实际登记账号内码';
GRANT SELECT, INSERT (org_id, product_id, public_id, asset_ref, digest, entry_path, created_by), UPDATE (frozen) ON asset_manifest TO sunmao_identity;

CREATE TABLE asset_file (
    org_id bigint NOT NULL,
    product_id bigint NOT NULL,
    asset_ref uuid NOT NULL,
    asset_manifest_id bigint NOT NULL,
    relative_path varchar(180) NOT NULL,
    storage_object_id bigint NOT NULL,
    created_at timestamptz DEFAULT statement_timestamp() NOT NULL,
    created_by bigint NOT NULL,
    CONSTRAINT pk_asset_file PRIMARY KEY (org_id, product_id, asset_ref, asset_manifest_id, relative_path),
    CONSTRAINT ck_asset_file_path CHECK (btrim(relative_path)<>''),
    CONSTRAINT fk_asset_file_manifest FOREIGN KEY (org_id, product_id, asset_ref, asset_manifest_id) REFERENCES asset_manifest (org_id, product_id, asset_ref, id),
    CONSTRAINT fk_asset_file_object FOREIGN KEY (org_id, product_id, asset_ref, storage_object_id) REFERENCES storage_object (org_id, product_id, asset_ref, id),
    CONSTRAINT fk_asset_file_actor FOREIGN KEY (org_id, created_by) REFERENCES iam_account (org_id, id)
);
COMMENT ON TABLE asset_file IS '一行将一个清单内的逻辑路径关联到同源的不可变内容';
COMMENT ON COLUMN asset_file.org_id IS '受信主体所属组织';
COMMENT ON COLUMN asset_file.product_id IS '原件所属产品内码';
COMMENT ON COLUMN asset_file.asset_ref IS '登记前预分配、登记后由同产品原件公开标识约束的文件范围';
COMMENT ON COLUMN asset_file.asset_manifest_id IS '同一原件的完整不可变清单内码';
COMMENT ON COLUMN asset_file.relative_path IS '规范化相对路径，仅用于清单展示';
COMMENT ON COLUMN asset_file.storage_object_id IS '同组织、产品及原件下已核实的文件';
COMMENT ON COLUMN asset_file.created_at IS '首次记录时间';
COMMENT ON COLUMN asset_file.created_by IS '实际登记账号内码';
GRANT SELECT, INSERT ON asset_file TO sunmao_identity;

CREATE TABLE asset (
    id bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
    org_id bigint NOT NULL,
    product_id bigint NOT NULL,
    public_id uuid NOT NULL,
    source_namespace text NOT NULL,
    source_key uuid NOT NULL,
    name varchar(180) NOT NULL,
    category text NOT NULL,
    created_at timestamptz DEFAULT statement_timestamp() NOT NULL,
    created_by bigint NOT NULL,
    updated_at timestamptz DEFAULT statement_timestamp() NOT NULL,
    updated_by bigint NOT NULL,
    lock_version bigint DEFAULT 1 NOT NULL,
    CONSTRAINT pk_asset PRIMARY KEY (id),
    CONSTRAINT uk_asset_business UNIQUE (org_id, source_namespace, source_key),
    CONSTRAINT uk_asset_scope UNIQUE (org_id, product_id, public_id),
    CONSTRAINT uk_asset_public UNIQUE (org_id, public_id),
    CONSTRAINT ck_asset_origin CHECK (source_namespace='local'),
    CONSTRAINT ck_asset_name CHECK (btrim(name)<>''),
    CONSTRAINT ck_asset_category CHECK (category IN ('knowledge','model','spec','rule','skill','test','agent','tool')),
    CONSTRAINT ck_asset_version CHECK (lock_version > 0),
    CONSTRAINT fk_asset_product FOREIGN KEY (org_id, product_id) REFERENCES product (org_id, id),
    CONSTRAINT fk_asset_origin FOREIGN KEY (org_id, product_id, public_id, source_key) REFERENCES asset_manifest (org_id, product_id, asset_ref, public_id),
    CONSTRAINT fk_asset_actor FOREIGN KEY (org_id, created_by) REFERENCES iam_account (org_id, id),
    CONSTRAINT fk_asset_writer FOREIGN KEY (org_id, updated_by) REFERENCES iam_account (org_id, id)
);
COMMENT ON TABLE asset IS '一行一个稳定原件，权属为产品，创建者为原贡献人，名称不作身份';
COMMENT ON COLUMN asset.id IS '数据库生成的内部行号';
COMMENT ON COLUMN asset.org_id IS '受信主体所属组织';
COMMENT ON COLUMN asset.product_id IS '原件所属产品内码';
COMMENT ON COLUMN asset.public_id IS '组织内公开定位号，使用时另核权限';
COMMENT ON COLUMN asset.source_namespace IS '本次登记来自本地，独立于存放位置';
COMMENT ON COLUMN asset.source_key IS '首次登记的完整清单公开号';
COMMENT ON COLUMN asset.name IS '原件显示名，允许不同来源同名';
COMMENT ON COLUMN asset.category IS '产品八类用途之一';
COMMENT ON COLUMN asset.created_at IS '首次记录时间';
COMMENT ON COLUMN asset.created_by IS '实际登记账号内码';
COMMENT ON COLUMN asset.updated_at IS '最近操作时间';
COMMENT ON COLUMN asset.updated_by IS '最近操作账号内码';
COMMENT ON COLUMN asset.lock_version IS '并发修改序号，从一开始';
GRANT SELECT, INSERT, UPDATE (updated_at, updated_by, lock_version) ON asset TO sunmao_identity;

CREATE TABLE asset_revision (
    id bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
    org_id bigint NOT NULL,
    product_id bigint NOT NULL,
    public_id uuid NOT NULL,
    asset_ref uuid NOT NULL,
    revision_key bigint NOT NULL,
    asset_manifest_id bigint NOT NULL,
    reason varchar(500) NOT NULL,
    frozen boolean DEFAULT false NOT NULL,
    created_at timestamptz DEFAULT statement_timestamp() NOT NULL,
    created_by bigint NOT NULL,
    CONSTRAINT pk_asset_revision PRIMARY KEY (id),
    CONSTRAINT uk_asset_revision_business UNIQUE (org_id, product_id, asset_ref, revision_key),
    CONSTRAINT uk_asset_revision_public UNIQUE (org_id, public_id),
    CONSTRAINT ck_asset_revision_number CHECK (revision_key > 0),
    CONSTRAINT ck_asset_revision_reason CHECK (btrim(reason)<>''),
    CONSTRAINT fk_asset_revision_asset FOREIGN KEY (org_id, product_id, asset_ref) REFERENCES asset (org_id, product_id, public_id),
    CONSTRAINT fk_asset_revision_manifest FOREIGN KEY (org_id, product_id, asset_ref, asset_manifest_id) REFERENCES asset_manifest (org_id, product_id, asset_ref, id),
    CONSTRAINT fk_asset_revision_actor FOREIGN KEY (org_id, created_by) REFERENCES iam_account (org_id, id)
);
COMMENT ON TABLE asset_revision IS '一行一次正式封存，不随当前工作稿改变';
COMMENT ON COLUMN asset_revision.id IS '数据库生成的内部行号';
COMMENT ON COLUMN asset_revision.org_id IS '受信主体所属组织';
COMMENT ON COLUMN asset_revision.product_id IS '原件所属产品内码';
COMMENT ON COLUMN asset_revision.public_id IS '组织内公开定位号，使用时另核权限';
COMMENT ON COLUMN asset_revision.asset_ref IS '登记前预分配、登记后由同产品原件公开标识约束的文件范围';
COMMENT ON COLUMN asset_revision.revision_key IS '本原件内从一连续递增的正式修订号';
COMMENT ON COLUMN asset_revision.asset_manifest_id IS '同一原件的完整不可变清单内码';
COMMENT ON COLUMN asset_revision.reason IS '本次封存的原因';
COMMENT ON COLUMN asset_revision.frozen IS '事务内组装完成后置真，未冻结不得提交';
COMMENT ON COLUMN asset_revision.created_at IS '首次记录时间';
COMMENT ON COLUMN asset_revision.created_by IS '实际登记账号内码';
GRANT SELECT, INSERT (org_id, product_id, public_id, asset_ref, revision_key, asset_manifest_id, reason, created_by), UPDATE (frozen) ON asset_revision TO sunmao_identity;

CREATE TABLE asset_dependency (
    org_id bigint NOT NULL,
    product_id bigint NOT NULL,
    asset_ref uuid NOT NULL,
    revision_key bigint NOT NULL,
    edge_key bigint NOT NULL,
    target_asset_ref uuid NOT NULL,
    target_revision_key bigint NOT NULL,
    purpose text NOT NULL,
    condition_ref text NOT NULL,
    locator_ref text NOT NULL,
    created_at timestamptz DEFAULT statement_timestamp() NOT NULL,
    created_by bigint NOT NULL,
    CONSTRAINT pk_asset_dependency PRIMARY KEY (org_id, product_id, asset_ref, revision_key, edge_key),
    CONSTRAINT ck_asset_dependency_edge CHECK (edge_key>0 AND target_asset_ref<>asset_ref),
    CONSTRAINT ck_asset_dependency_purpose CHECK (purpose IN ('runtime','verification','history')),
    CONSTRAINT ck_asset_dependency_basis CHECK (btrim(condition_ref)<>'' AND btrim(locator_ref)<>''),
    CONSTRAINT fk_asset_dependency_revision FOREIGN KEY (org_id, product_id, asset_ref, revision_key) REFERENCES asset_revision (org_id, product_id, asset_ref, revision_key),
    CONSTRAINT fk_asset_dependency_target FOREIGN KEY (org_id, product_id, target_asset_ref, target_revision_key) REFERENCES asset_revision (org_id, product_id, asset_ref, revision_key),
    CONSTRAINT fk_asset_dependency_actor FOREIGN KEY (org_id, created_by) REFERENCES iam_account (org_id, id)
);
COMMENT ON TABLE asset_dependency IS '一行一条固定依赖，可按条件和原文位置分别追溯';
COMMENT ON COLUMN asset_dependency.org_id IS '受信主体所属组织';
COMMENT ON COLUMN asset_dependency.product_id IS '原件所属产品内码';
COMMENT ON COLUMN asset_dependency.asset_ref IS '登记前预分配、登记后由同产品原件公开标识约束的文件范围';
COMMENT ON COLUMN asset_dependency.revision_key IS '本原件内从一连续递增的正式修订号';
COMMENT ON COLUMN asset_dependency.edge_key IS '修订内的依赖顺序键';
COMMENT ON COLUMN asset_dependency.target_asset_ref IS '依赖目标的原件公开号';
COMMENT ON COLUMN asset_dependency.target_revision_key IS '依赖的固定正式修订号';
COMMENT ON COLUMN asset_dependency.purpose IS '运行必需、验证必需或说明引用';
COMMENT ON COLUMN asset_dependency.condition_ref IS '适用条件定位';
COMMENT ON COLUMN asset_dependency.locator_ref IS '依赖依据在原件内的定位';
COMMENT ON COLUMN asset_dependency.created_at IS '首次记录时间';
COMMENT ON COLUMN asset_dependency.created_by IS '实际登记账号内码';
GRANT SELECT, INSERT ON asset_dependency TO sunmao_identity;

CREATE TABLE asset_draft (
    id bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
    org_id bigint NOT NULL,
    product_id bigint NOT NULL,
    public_id uuid NOT NULL,
    asset_ref uuid NOT NULL,
    base_revision_key bigint NOT NULL,
    asset_manifest_id bigint NOT NULL,
    status text NOT NULL,
    created_at timestamptz DEFAULT statement_timestamp() NOT NULL,
    created_by bigint NOT NULL,
    updated_at timestamptz DEFAULT statement_timestamp() NOT NULL,
    updated_by bigint NOT NULL,
    lock_version bigint DEFAULT 1 NOT NULL,
    CONSTRAINT pk_asset_draft PRIMARY KEY (id),
    CONSTRAINT uk_asset_draft_business UNIQUE (org_id, public_id),
    CONSTRAINT uk_asset_draft_scope UNIQUE (org_id, product_id, asset_ref, id),
    CONSTRAINT ck_asset_draft_state CHECK (status IN ('editing','closed')),
    CONSTRAINT ck_asset_draft_version CHECK (lock_version > 0),
    CONSTRAINT fk_asset_draft_manifest FOREIGN KEY (org_id, product_id, asset_ref, asset_manifest_id) REFERENCES asset_manifest (org_id, product_id, asset_ref, id),
    CONSTRAINT fk_asset_draft_base FOREIGN KEY (org_id, product_id, asset_ref, base_revision_key) REFERENCES asset_revision (org_id, product_id, asset_ref, revision_key),
    CONSTRAINT fk_asset_draft_actor FOREIGN KEY (org_id, created_by) REFERENCES iam_account (org_id, id),
    CONSTRAINT fk_asset_draft_writer FOREIGN KEY (org_id, updated_by) REFERENCES iam_account (org_id, id)
);
COMMENT ON TABLE asset_draft IS '一行一份原件工作稿，至多一份在编，封存后关闭';
COMMENT ON COLUMN asset_draft.id IS '数据库生成的内部行号';
COMMENT ON COLUMN asset_draft.org_id IS '受信主体所属组织';
COMMENT ON COLUMN asset_draft.product_id IS '原件所属产品内码';
COMMENT ON COLUMN asset_draft.public_id IS '组织内公开定位号，使用时另核权限';
COMMENT ON COLUMN asset_draft.asset_ref IS '登记前预分配、登记后由同产品原件公开标识约束的文件范围';
COMMENT ON COLUMN asset_draft.base_revision_key IS '本次起稿采用的同原件历史修订号';
COMMENT ON COLUMN asset_draft.asset_manifest_id IS '同一原件的完整不可变清单内码';
COMMENT ON COLUMN asset_draft.status IS '在编或已封存关闭';
COMMENT ON COLUMN asset_draft.created_at IS '首次记录时间';
COMMENT ON COLUMN asset_draft.created_by IS '实际登记账号内码';
COMMENT ON COLUMN asset_draft.updated_at IS '最近操作时间';
COMMENT ON COLUMN asset_draft.updated_by IS '最近操作账号内码';
COMMENT ON COLUMN asset_draft.lock_version IS '并发修改序号，从一开始';
GRANT SELECT, INSERT, UPDATE (asset_manifest_id, status, updated_at, updated_by, lock_version) ON asset_draft TO sunmao_identity;

CREATE TABLE asset_recovery (
    org_id bigint NOT NULL,
    product_id bigint NOT NULL,
    asset_ref uuid NOT NULL,
    asset_draft_id bigint NOT NULL,
    point_no bigint NOT NULL,
    asset_manifest_id bigint NOT NULL,
    created_at timestamptz DEFAULT statement_timestamp() NOT NULL,
    created_by bigint NOT NULL,
    CONSTRAINT pk_asset_recovery PRIMARY KEY (org_id, product_id, asset_ref, asset_draft_id, point_no),
    CONSTRAINT ck_asset_recovery_point CHECK (point_no>0),
    CONSTRAINT fk_asset_recovery_manifest FOREIGN KEY (org_id, product_id, asset_ref, asset_manifest_id) REFERENCES asset_manifest (org_id, product_id, asset_ref, id),
    CONSTRAINT fk_asset_recovery_draft FOREIGN KEY (org_id, product_id, asset_ref, asset_draft_id) REFERENCES asset_draft (org_id, product_id, asset_ref, id),
    CONSTRAINT fk_asset_recovery_actor FOREIGN KEY (org_id, created_by) REFERENCES iam_account (org_id, id)
);
COMMENT ON TABLE asset_recovery IS '一行一个稿件保存前的恢复点，追加且不占正式修订号';
COMMENT ON COLUMN asset_recovery.org_id IS '受信主体所属组织';
COMMENT ON COLUMN asset_recovery.product_id IS '原件所属产品内码';
COMMENT ON COLUMN asset_recovery.asset_ref IS '登记前预分配、登记后由同产品原件公开标识约束的文件范围';
COMMENT ON COLUMN asset_recovery.asset_draft_id IS '所属原件工作稿内码';
COMMENT ON COLUMN asset_recovery.point_no IS '工作稿内从一开始的恢复点顺序';
COMMENT ON COLUMN asset_recovery.asset_manifest_id IS '同一原件的完整不可变清单内码';
COMMENT ON COLUMN asset_recovery.created_at IS '首次记录时间';
COMMENT ON COLUMN asset_recovery.created_by IS '实际登记账号内码';
GRANT SELECT, INSERT ON asset_recovery TO sunmao_identity;

CREATE TABLE asset_location (
    org_id bigint NOT NULL,
    product_id bigint NOT NULL,
    asset_ref uuid NOT NULL,
    revision_key bigint NOT NULL,
    volume_ref uuid NOT NULL,
    created_at timestamptz DEFAULT statement_timestamp() NOT NULL,
    created_by bigint NOT NULL,
    CONSTRAINT pk_asset_location PRIMARY KEY (org_id, product_id, asset_ref, revision_key, volume_ref),
    CONSTRAINT fk_asset_location_revision FOREIGN KEY (org_id, product_id, asset_ref, revision_key) REFERENCES asset_revision (org_id, product_id, asset_ref, revision_key),
    CONSTRAINT fk_asset_location_actor FOREIGN KEY (org_id, created_by) REFERENCES iam_account (org_id, id)
);
COMMENT ON TABLE asset_location IS '一行一个固定原件已核实的第二存放卷，不改变权属';
COMMENT ON COLUMN asset_location.org_id IS '受信主体所属组织';
COMMENT ON COLUMN asset_location.product_id IS '原件所属产品内码';
COMMENT ON COLUMN asset_location.asset_ref IS '登记前预分配、登记后由同产品原件公开标识约束的文件范围';
COMMENT ON COLUMN asset_location.revision_key IS '本原件内从一连续递增的正式修订号';
COMMENT ON COLUMN asset_location.volume_ref IS '已核实完整清单的第二卷标识';
COMMENT ON COLUMN asset_location.created_at IS '首次记录时间';
COMMENT ON COLUMN asset_location.created_by IS '实际登记账号内码';
GRANT SELECT, INSERT ON asset_location TO sunmao_identity;

CREATE TABLE product_asset_listing (
    org_id bigint NOT NULL,
    product_id bigint NOT NULL,
    asset_ref uuid NOT NULL,
    product_version bigint NOT NULL,
    listed boolean NOT NULL,
    decision_ref uuid NOT NULL,
    occurred_at timestamptz DEFAULT statement_timestamp() NOT NULL,
    recorded_at timestamptz DEFAULT clock_timestamp() NOT NULL,
    actor_id bigint NOT NULL,
    CONSTRAINT pk_product_asset_listing PRIMARY KEY (org_id, product_id, asset_ref, product_version),
    CONSTRAINT ck_product_asset_listing_version CHECK (product_version>0),
    CONSTRAINT fk_product_asset_listing_asset FOREIGN KEY (org_id, product_id, asset_ref) REFERENCES asset (org_id, product_id, public_id),
    CONSTRAINT fk_product_asset_listing_actor FOREIGN KEY (org_id, actor_id) REFERENCES iam_account (org_id, id)
);
COMMENT ON TABLE product_asset_listing IS '一行一次产品公共范围决定，取产品序号最大的决定，不更改任何版本';
COMMENT ON COLUMN product_asset_listing.org_id IS '受信主体所属组织';
COMMENT ON COLUMN product_asset_listing.product_id IS '原件所属产品内码';
COMMENT ON COLUMN product_asset_listing.asset_ref IS '登记前预分配、登记后由同产品原件公开标识约束的文件范围';
COMMENT ON COLUMN product_asset_listing.product_version IS '登记时推进后的产品并发序';
COMMENT ON COLUMN product_asset_listing.listed IS '本次登记为公共或取消公共';
COMMENT ON COLUMN product_asset_listing.decision_ref IS '本次操作审计追踪号';
COMMENT ON COLUMN product_asset_listing.occurred_at IS '确认操作时间';
COMMENT ON COLUMN product_asset_listing.recorded_at IS '数据库记录时间';
COMMENT ON COLUMN product_asset_listing.actor_id IS '作出本次决定的实际账号';
GRANT SELECT, INSERT ON product_asset_listing TO sunmao_identity;

GRANT USAGE ON SEQUENCE storage_object_id_seq, asset_manifest_id_seq, asset_id_seq,
    asset_revision_id_seq, asset_draft_id_seq TO sunmao_identity;
CREATE UNIQUE INDEX ux_asset_draft_open ON asset_draft (org_id, product_id, asset_ref) WHERE status='editing';
CREATE INDEX idx_asset_catalog ON asset (org_id, product_id, id);
CREATE INDEX idx_asset_dependency_target ON asset_dependency (org_id, product_id, target_asset_ref, target_revision_key);

-- The assembler cannot leave open parents, reopen a snapshot or add children after publication.
CREATE FUNCTION guard_asset_snapshot() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,iam AS $$
DECLARE closed boolean;
BEGIN
    IF TG_OP='UPDATE' THEN
        IF OLD.frozen OR NOT NEW.frozen THEN RAISE EXCEPTION 'immutable snapshot'; END IF;
        RETURN NEW;
    END IF;
    IF TG_TABLE_NAME='asset_file' THEN
        SELECT frozen INTO closed FROM asset_manifest
          WHERE (org_id, product_id, asset_ref, id)=(NEW.org_id, NEW.product_id, NEW.asset_ref, NEW.asset_manifest_id)
          FOR UPDATE;
    ELSE
        SELECT frozen INTO closed FROM asset_revision
          WHERE (org_id, product_id, asset_ref, revision_key)=(NEW.org_id, NEW.product_id, NEW.asset_ref, NEW.revision_key)
          FOR UPDATE;
    END IF;
    IF closed IS DISTINCT FROM false THEN RAISE EXCEPTION 'immutable snapshot'; END IF;
    RETURN NEW;
END $$;

CREATE FUNCTION require_complete_asset() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,iam AS $$
BEGIN
    IF TG_TABLE_NAME='asset_manifest' THEN
        IF NOT EXISTS (SELECT 1 FROM asset_manifest m JOIN asset_file f
            ON (f.org_id,f.product_id,f.asset_ref,f.asset_manifest_id,f.relative_path)
              =(m.org_id,m.product_id,m.asset_ref,m.id,m.entry_path) WHERE m.id=NEW.id AND m.frozen)
        THEN RAISE EXCEPTION 'incomplete manifest'; END IF;
    ELSIF NOT EXISTS (SELECT 1 FROM asset_revision WHERE id=NEW.id AND frozen) THEN
        RAISE EXCEPTION 'incomplete revision';
    END IF;
    RETURN NULL;
END $$;

CREATE TRIGGER trg_asset_file_parent BEFORE INSERT ON asset_file FOR EACH ROW EXECUTE FUNCTION guard_asset_snapshot();
CREATE TRIGGER trg_asset_dependency_parent BEFORE INSERT ON asset_dependency FOR EACH ROW EXECUTE FUNCTION guard_asset_snapshot();
CREATE TRIGGER trg_asset_manifest_freeze BEFORE UPDATE ON asset_manifest FOR EACH ROW EXECUTE FUNCTION guard_asset_snapshot();
CREATE TRIGGER trg_asset_revision_freeze BEFORE UPDATE ON asset_revision FOR EACH ROW EXECUTE FUNCTION guard_asset_snapshot();
CREATE CONSTRAINT TRIGGER trg_asset_manifest_complete AFTER INSERT ON asset_manifest
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION require_complete_asset();
CREATE CONSTRAINT TRIGGER trg_asset_revision_complete AFTER INSERT ON asset_revision
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION require_complete_asset();
