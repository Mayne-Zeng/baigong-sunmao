-- Extend the same transactional scope as the identity checkpoint and command log.
SET LOCAL search_path = iam, pg_catalog;

CREATE TABLE product_intake (
    id bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
    org_id bigint NOT NULL,
    public_id uuid NOT NULL,
    statement text NOT NULL,
    created_at timestamptz DEFAULT statement_timestamp() NOT NULL,
    created_by bigint NOT NULL,
    updated_at timestamptz DEFAULT statement_timestamp() NOT NULL,
    updated_by bigint NOT NULL,
    lock_version bigint DEFAULT 1 NOT NULL,
    CONSTRAINT pk_product_intake PRIMARY KEY (id),
    CONSTRAINT uk_product_intake_local UNIQUE (org_id, id),
    CONSTRAINT uk_product_intake_business UNIQUE (org_id, public_id),
    CONSTRAINT ck_product_intake_author CHECK (created_by = updated_by),
    CONSTRAINT ck_product_intake_statement CHECK (btrim(statement) <> ''),
    CONSTRAINT ck_product_intake_version CHECK (lock_version > 0),
    CONSTRAINT fk_product_intake_author FOREIGN KEY (org_id, created_by) REFERENCES iam_account (org_id, id)
);
COMMENT ON TABLE product_intake IS '一行一份个人原话，仅创建账号续写，独立于共享产品';
COMMENT ON COLUMN product_intake.id IS '组织内引用时必须同带组织的内部行号';
COMMENT ON COLUMN product_intake.org_id IS '由当前受信会话确定的管理组织';
COMMENT ON COLUMN product_intake.public_id IS '组织内稳定公开标识，不代表权限';
COMMENT ON COLUMN product_intake.statement IS '本人原话，未提交到产品的内容仅本人可见';
COMMENT ON COLUMN product_intake.created_at IS '创建时间';
COMMENT ON COLUMN product_intake.created_by IS '创建账号内码';
COMMENT ON COLUMN product_intake.updated_at IS '最近写入时间';
COMMENT ON COLUMN product_intake.updated_by IS '最近写入账号内码';
COMMENT ON COLUMN product_intake.lock_version IS '乐观锁序号，首写为一';
GRANT SELECT, INSERT, UPDATE ON product_intake TO sunmao_identity;

CREATE INDEX idx_product_intake_author ON product_intake (org_id, created_by, updated_at DESC);

CREATE TABLE product (
    id bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
    org_id bigint NOT NULL,
    public_id uuid NOT NULL,
    owner_user_id bigint NOT NULL,
    name varchar(100) NOT NULL,
    business_scope varchar(2000) NOT NULL,
    mode text NOT NULL,
    department varchar(100) NOT NULL,
    team varchar(100) NOT NULL,
    lead varchar(100) NOT NULL,
    created_at timestamptz DEFAULT statement_timestamp() NOT NULL,
    created_by bigint NOT NULL,
    updated_at timestamptz DEFAULT statement_timestamp() NOT NULL,
    updated_by bigint NOT NULL,
    lock_version bigint DEFAULT 1 NOT NULL,
    CONSTRAINT pk_product PRIMARY KEY (id),
    CONSTRAINT uk_product_business UNIQUE (org_id, public_id),
    CONSTRAINT uk_product_local UNIQUE (org_id, id),
    CONSTRAINT ck_product_mode CHECK (mode IN ('whole','core','interface')),
    CONSTRAINT ck_product_profile CHECK (btrim(name) <> '' AND btrim(business_scope) <> ''),
    CONSTRAINT ck_product_version CHECK (lock_version > 0),
    CONSTRAINT fk_product_owner FOREIGN KEY (org_id, owner_user_id) REFERENCES iam_account (org_id, id)
);
COMMENT ON TABLE product IS '一行一个产品，现任负责人及基本资料权威记录';
COMMENT ON COLUMN product.id IS '组织内引用时必须同带组织的内部行号';
COMMENT ON COLUMN product.org_id IS '由当前受信会话确定的管理组织';
COMMENT ON COLUMN product.public_id IS '组织内稳定公开标识，不代表权限';
COMMENT ON COLUMN product.owner_user_id IS '现任负责账号内码，移交时替换';
COMMENT ON COLUMN product.name IS '去首尾空白的产品名称';
COMMENT ON COLUMN product.business_scope IS '确认共享的业务范围';
COMMENT ON COLUMN product.mode IS '整套、核心或接口统一型';
COMMENT ON COLUMN product.department IS '归属部门，空表示待补';
COMMENT ON COLUMN product.team IS '维护团队，空表示待补';
COMMENT ON COLUMN product.lead IS '牵头人说明，空表示待补';
COMMENT ON COLUMN product.created_at IS '创建时间';
COMMENT ON COLUMN product.created_by IS '创建账号内码';
COMMENT ON COLUMN product.updated_at IS '最近写入时间';
COMMENT ON COLUMN product.updated_by IS '最近写入账号内码';
COMMENT ON COLUMN product.lock_version IS '乐观锁序号，首写为一';
GRANT SELECT, INSERT, UPDATE ON product TO sunmao_identity;

CREATE UNIQUE INDEX ux_product_scope ON product (org_id, lower(btrim(name)), md5(lower(btrim(business_scope))));
CREATE INDEX idx_product_owner ON product (org_id, owner_user_id);

CREATE TABLE product_member (
    id bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
    org_id bigint NOT NULL,
    product_id bigint NOT NULL,
    user_id bigint NOT NULL,
    role_key text NOT NULL,
    created_at timestamptz DEFAULT statement_timestamp() NOT NULL,
    created_by bigint NOT NULL,
    updated_at timestamptz DEFAULT statement_timestamp() NOT NULL,
    updated_by bigint NOT NULL,
    lock_version bigint DEFAULT 1 NOT NULL,
    CONSTRAINT pk_product_member PRIMARY KEY (id),
    CONSTRAINT uk_product_member_business UNIQUE (org_id, product_id, user_id),
    CONSTRAINT ck_product_member_role CHECK (role_key IN ('member','editor','none')),
    CONSTRAINT ck_product_member_version CHECK (lock_version > 0),
    CONSTRAINT fk_product_member_product FOREIGN KEY (org_id, product_id) REFERENCES product (org_id, id),
    CONSTRAINT fk_product_member_user FOREIGN KEY (org_id, user_id) REFERENCES iam_account (org_id, id)
);
COMMENT ON TABLE product_member IS '一行一个产品参与账号，由现任负责人指定，退出或撤销后不再授权';
COMMENT ON COLUMN product_member.id IS '组织内引用时必须同带组织的内部行号';
COMMENT ON COLUMN product_member.org_id IS '由当前受信会话确定的管理组织';
COMMENT ON COLUMN product_member.product_id IS '所属产品内码';
COMMENT ON COLUMN product_member.user_id IS '被指定账号';
COMMENT ON COLUMN product_member.role_key IS 'member 成员、editor 协作者、none 已退出或收回';
COMMENT ON COLUMN product_member.created_at IS '创建时间';
COMMENT ON COLUMN product_member.created_by IS '创建账号内码';
COMMENT ON COLUMN product_member.updated_at IS '最近写入时间';
COMMENT ON COLUMN product_member.updated_by IS '最近写入账号内码';
COMMENT ON COLUMN product_member.lock_version IS '乐观锁序号，首写为一';
GRANT SELECT, INSERT, UPDATE ON product_member TO sunmao_identity;

CREATE INDEX idx_product_member_access ON product_member (org_id, user_id, product_id) WHERE role_key <> 'none';

CREATE TABLE product_handover (
    org_id bigint NOT NULL,
    product_id bigint NOT NULL,
    product_version bigint NOT NULL,
    previous_user_id bigint NOT NULL,
    next_user_id bigint NOT NULL,
    basis text NOT NULL,
    actor_id bigint NOT NULL,
    occurred_at timestamptz DEFAULT statement_timestamp() NOT NULL,
    recorded_at timestamptz DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT pk_product_handover PRIMARY KEY (org_id, product_id, product_version),
    CONSTRAINT ck_product_handover_transfer CHECK (previous_user_id <> next_user_id AND product_version > 1 AND btrim(basis) <> ''),
    CONSTRAINT fk_product_handover_product FOREIGN KEY (org_id, product_id) REFERENCES product (org_id, id),
    CONSTRAINT fk_product_handover_previous FOREIGN KEY (org_id, previous_user_id) REFERENCES iam_account (org_id, id),
    CONSTRAINT fk_product_handover_next FOREIGN KEY (org_id, next_user_id) REFERENCES iam_account (org_id, id),
    CONSTRAINT fk_product_handover_actor FOREIGN KEY (org_id, actor_id) REFERENCES iam_account (org_id, id)
);
COMMENT ON TABLE product_handover IS '一行一次产品责任变动，按交接后的产品序号追加，非现任授权来源';
COMMENT ON COLUMN product_handover.org_id IS '由当前受信会话确定的管理组织';
COMMENT ON COLUMN product_handover.product_id IS '所属产品内码';
COMMENT ON COLUMN product_handover.product_version IS '完成交接后的产品乐观锁序号';
COMMENT ON COLUMN product_handover.previous_user_id IS '交接前责任账号';
COMMENT ON COLUMN product_handover.next_user_id IS '接任账号';
COMMENT ON COLUMN product_handover.basis IS '交接依据或待核处置依据';
COMMENT ON COLUMN product_handover.actor_id IS '实际操作账号，含离线核销人';
COMMENT ON COLUMN product_handover.occurred_at IS '业务发生时间';
COMMENT ON COLUMN product_handover.recorded_at IS '交接写入时间';
GRANT SELECT, INSERT ON product_handover TO sunmao_identity;

CREATE TABLE product_edition (
    id bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
    org_id bigint NOT NULL,
    public_id uuid NOT NULL,
    product_id bigint NOT NULL,
    version_label text NOT NULL,
    parent_edition_id bigint,
    status text DEFAULT 'editing' NOT NULL,
    accepting boolean DEFAULT false NOT NULL,
    support_epoch bigint DEFAULT 1 NOT NULL,
    CONSTRAINT ck_product_edition_support CHECK (support_epoch > 0),
    profile_snapshot jsonb,
    created_at timestamptz DEFAULT statement_timestamp() NOT NULL,
    created_by bigint NOT NULL,
    updated_at timestamptz DEFAULT statement_timestamp() NOT NULL,
    updated_by bigint NOT NULL,
    lock_version bigint DEFAULT 1 NOT NULL,
    CONSTRAINT pk_product_edition PRIMARY KEY (id),
    CONSTRAINT uk_product_edition_business UNIQUE (org_id, product_id, version_label),
    CONSTRAINT uk_product_edition_public UNIQUE (org_id, public_id),
    CONSTRAINT uk_product_edition_local UNIQUE (org_id, product_id, id),
    CONSTRAINT ck_product_edition_label CHECK (version_label ~ '^V[0-9]+[.][0-9]+$' AND length(version_label) <= 160),
    CONSTRAINT ck_product_edition_parent CHECK (parent_edition_id IS DISTINCT FROM id),
    CONSTRAINT ck_product_edition_status CHECK ((status = 'editing' AND profile_snapshot IS NULL AND NOT accepting)
        OR (status IN ('current','history') AND profile_snapshot IS NOT NULL
            AND jsonb_typeof(profile_snapshot) = 'object' AND (status = 'current' OR NOT accepting))),
    CONSTRAINT ck_product_edition_version CHECK (lock_version > 0),
    CONSTRAINT fk_product_edition_product FOREIGN KEY (org_id, product_id) REFERENCES product (org_id, id),
    CONSTRAINT fk_product_edition_parent FOREIGN KEY (org_id, product_id, parent_edition_id) REFERENCES product_edition (org_id, product_id, id)
);
COMMENT ON TABLE product_edition IS '一行一个产品版本，草稿可编辑，发布后资料和版本定义冻结';
COMMENT ON COLUMN product_edition.id IS '组织内引用时必须同带组织的内部行号';
COMMENT ON COLUMN product_edition.org_id IS '由当前受信会话确定的管理组织';
COMMENT ON COLUMN product_edition.public_id IS '组织内稳定公开标识，不代表权限';
COMMENT ON COLUMN product_edition.product_id IS '所属产品内码';
COMMENT ON COLUMN product_edition.version_label IS '产品内唯一展示版号';
COMMENT ON COLUMN product_edition.parent_edition_id IS '同产品继承来源，首稿为空';
COMMENT ON COLUMN product_edition.status IS 'editing 草稿、current 当前发布、history 历史发布';
COMMENT ON COLUMN product_edition.support_epoch IS '发布支持范围的独立生效周期，草稿预置为一，不随稿序变化';
COMMENT ON COLUMN product_edition.accepting IS '当前发布版是否允许新继承';
COMMENT ON COLUMN product_edition.profile_snapshot IS '发布时冻结的产品基本资料，草稿为空';
COMMENT ON COLUMN product_edition.created_at IS '创建时间';
COMMENT ON COLUMN product_edition.created_by IS '创建账号内码';
COMMENT ON COLUMN product_edition.updated_at IS '最近写入时间';
COMMENT ON COLUMN product_edition.updated_by IS '最近写入账号内码';
COMMENT ON COLUMN product_edition.lock_version IS '乐观锁序号，首写为一';
GRANT SELECT ON product_edition TO sunmao_identity;

CREATE UNIQUE INDEX ux_product_edition_first ON product_edition (org_id, product_id) WHERE parent_edition_id IS NULL;
CREATE UNIQUE INDEX ux_product_edition_current ON product_edition (org_id, product_id) WHERE status = 'current';
GRANT INSERT (org_id, public_id, product_id, version_label, parent_edition_id, created_by, updated_by),
      UPDATE (lock_version, updated_at, updated_by) ON product_edition TO sunmao_identity;

CREATE TABLE product_capability (
    org_id bigint NOT NULL,
    product_id bigint NOT NULL,
    identity_key uuid NOT NULL,
    created_at timestamptz DEFAULT statement_timestamp() NOT NULL,
    created_by bigint NOT NULL,
    CONSTRAINT pk_product_capability PRIMARY KEY (org_id, product_id, identity_key),
    CONSTRAINT fk_product_capability_product FOREIGN KEY (org_id, product_id) REFERENCES product (org_id, id)
);
COMMENT ON TABLE product_capability IS '一行一个产品内稳定功能身份，按首次登记冻结，改名及移除某一稿定义均保留';
COMMENT ON COLUMN product_capability.org_id IS '由当前受信会话确定的管理组织';
COMMENT ON COLUMN product_capability.product_id IS '所属产品内码';
COMMENT ON COLUMN product_capability.identity_key IS '产品内稳定功能引用，写前分配，跨稿不变';
COMMENT ON COLUMN product_capability.created_at IS '创建时间';
COMMENT ON COLUMN product_capability.created_by IS '创建账号内码';
GRANT SELECT, INSERT ON product_capability TO sunmao_identity;

CREATE TABLE capability_definition (
    id bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
    org_id bigint NOT NULL,
    public_id uuid NOT NULL,
    product_id bigint NOT NULL,
    edition_id bigint NOT NULL,
    identity_key uuid NOT NULL,
    domain_name varchar(80) NOT NULL,
    name varchar(120) NOT NULL,
    statement text NOT NULL,
    requirement text NOT NULL,
    variation text NOT NULL,
    source_label text NOT NULL,
    created_at timestamptz DEFAULT statement_timestamp() NOT NULL,
    created_by bigint NOT NULL,
    updated_at timestamptz DEFAULT statement_timestamp() NOT NULL,
    updated_by bigint NOT NULL,
    lock_version bigint DEFAULT 1 NOT NULL,
    CONSTRAINT pk_capability_definition PRIMARY KEY (id),
    CONSTRAINT uk_capability_definition_business UNIQUE (org_id, product_id, edition_id, identity_key),
    CONSTRAINT uk_capability_definition_public UNIQUE (org_id, public_id),
    CONSTRAINT uk_capability_definition_name UNIQUE (org_id, product_id, edition_id, name),
    CONSTRAINT ck_capability_definition_content CHECK (btrim(name) <> '' AND btrim(statement) <> '' AND btrim(domain_name) <> '' AND source_label IN ('手动录入','个人想法')),
    CONSTRAINT ck_capability_definition_version CHECK (lock_version > 0),
    CONSTRAINT fk_capability_definition_edition FOREIGN KEY (org_id, product_id, edition_id) REFERENCES product_edition (org_id, product_id, id),
    CONSTRAINT fk_capability_definition_identity FOREIGN KEY (org_id, product_id, identity_key) REFERENCES product_capability (org_id, product_id, identity_key)
);
COMMENT ON TABLE capability_definition IS '一行一个版本内的功能定义，只能在所选草稿维护';
COMMENT ON COLUMN capability_definition.id IS '组织内引用时必须同带组织的内部行号';
COMMENT ON COLUMN capability_definition.org_id IS '由当前受信会话确定的管理组织';
COMMENT ON COLUMN capability_definition.public_id IS '组织内稳定公开标识，不代表权限';
COMMENT ON COLUMN capability_definition.product_id IS '所属产品内码';
COMMENT ON COLUMN capability_definition.edition_id IS '同产品版本内码';
COMMENT ON COLUMN capability_definition.identity_key IS '同产品的稳定功能引用';
COMMENT ON COLUMN capability_definition.domain_name IS '一级分组，未指定时为未分组';
COMMENT ON COLUMN capability_definition.name IS '版内功能名称';
COMMENT ON COLUMN capability_definition.statement IS '本版业务定义';
COMMENT ON COLUMN capability_definition.requirement IS '统一要求，空表示待补';
COMMENT ON COLUMN capability_definition.variation IS '地方可调整范围，空表示待补';
COMMENT ON COLUMN capability_definition.source_label IS '手动录入或本人核对后的想法，不记录私稿内容';
COMMENT ON COLUMN capability_definition.created_at IS '创建时间';
COMMENT ON COLUMN capability_definition.created_by IS '创建账号内码';
COMMENT ON COLUMN capability_definition.updated_at IS '最近写入时间';
COMMENT ON COLUMN capability_definition.updated_by IS '最近写入账号内码';
COMMENT ON COLUMN capability_definition.lock_version IS '乐观锁序号，首写为一';
GRANT SELECT, INSERT, UPDATE (domain_name, name, statement, requirement, variation, source_label, updated_at, updated_by, lock_version), DELETE ON capability_definition TO sunmao_identity;

CREATE TABLE capability_intake (
    org_id bigint NOT NULL,
    product_id bigint NOT NULL,
    edition_id bigint NOT NULL,
    identity_key uuid NOT NULL,
    intake_id bigint NOT NULL,
    intake_version bigint NOT NULL,
    created_at timestamptz DEFAULT statement_timestamp() NOT NULL,
    created_by bigint NOT NULL,
    CONSTRAINT pk_capability_intake PRIMARY KEY (org_id, product_id, edition_id, intake_id, identity_key),
    CONSTRAINT ck_capability_intake_version CHECK (intake_version > 0),
    CONSTRAINT fk_capability_intake_definition FOREIGN KEY (org_id, product_id, edition_id, identity_key)
        REFERENCES capability_definition (org_id, product_id, edition_id, identity_key) ON DELETE CASCADE,
    CONSTRAINT fk_capability_intake_source FOREIGN KEY (org_id, intake_id) REFERENCES product_intake (org_id, id)
);
COMMENT ON TABLE capability_intake IS '一版内个人稿与目标功能的来源关系，允许同批拆分，不授予原文访问权';
COMMENT ON COLUMN capability_intake.org_id IS '受信组织';
COMMENT ON COLUMN capability_intake.product_id IS '目标产品';
COMMENT ON COLUMN capability_intake.edition_id IS '目标版本';
COMMENT ON COLUMN capability_intake.identity_key IS '接收定义所属稳定功能';
COMMENT ON COLUMN capability_intake.intake_id IS '经本人确认的个人稿，不对读取者返回';
COMMENT ON COLUMN capability_intake.intake_version IS '带入时的个人稿版本，后续续写不改变来源';
COMMENT ON COLUMN capability_intake.created_at IS '本版建立关系时点';
COMMENT ON COLUMN capability_intake.created_by IS '当前写入账号，含继承人';
GRANT SELECT, INSERT ON capability_intake TO sunmao_identity;

GRANT USAGE ON SEQUENCE product_intake_id_seq, product_id_seq, product_member_id_seq,
    product_edition_id_seq, capability_definition_id_seq TO sunmao_identity;

-- Protect both sides of a move, including writes made outside the mapper.
CREATE FUNCTION iam.check_editable_edition() RETURNS trigger LANGUAGE plpgsql SET search_path = iam, pg_catalog AS $$
BEGIN
    IF TG_OP = 'UPDATE' AND (NEW.org_id, NEW.product_id, NEW.edition_id, NEW.identity_key)
        IS DISTINCT FROM (OLD.org_id, OLD.product_id, OLD.edition_id, OLD.identity_key) THEN
        RAISE EXCEPTION 'definition cannot move';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM product_edition
        WHERE org_id = coalesce(NEW.org_id, OLD.org_id) AND id = coalesce(NEW.edition_id, OLD.edition_id)
        AND status = 'editing' FOR UPDATE) THEN
        RAISE EXCEPTION 'edition closed';
    END IF;
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER check_definition_edition BEFORE INSERT OR UPDATE OR DELETE ON capability_definition
    FOR EACH ROW EXECUTE FUNCTION iam.check_editable_edition();

-- An older account service must not retire a product owner during rollback.
CREATE FUNCTION iam.check_owner_retirement() RETURNS trigger LANGUAGE plpgsql SET search_path = iam, pg_catalog AS $$
BEGIN
    IF NEW.deleted_at IS NOT NULL AND EXISTS (
        SELECT 1 FROM product WHERE org_id = OLD.org_id AND owner_user_id = OLD.id
    ) THEN RAISE EXCEPTION 'responsibility outstanding'; END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER check_product_owner BEFORE UPDATE OF deleted_at ON iam_account
    FOR EACH ROW EXECUTE FUNCTION iam.check_owner_retirement();

CREATE TRIGGER check_intake_edition BEFORE INSERT ON capability_intake
    FOR EACH ROW EXECUTE FUNCTION iam.check_editable_edition();

-- M02 may only increment editable draft metadata. Published support changes belong to publication.
CREATE FUNCTION iam.check_edition_write() RETURNS trigger LANGUAGE plpgsql SET search_path = iam, pg_catalog AS $$
BEGIN
    IF OLD.status <> 'editing' AND current_user = 'sunmao_identity' THEN
        RAISE EXCEPTION 'edition closed';
    END IF;
    IF OLD.status <> 'editing' AND
        (NEW.org_id, NEW.id, NEW.public_id, NEW.product_id, NEW.version_label, NEW.parent_edition_id,
         NEW.profile_snapshot, NEW.created_at, NEW.created_by, NEW.updated_at, NEW.updated_by, NEW.lock_version)
        IS DISTINCT FROM
        (OLD.org_id, OLD.id, OLD.public_id, OLD.product_id, OLD.version_label, OLD.parent_edition_id,
         OLD.profile_snapshot, OLD.created_at, OLD.created_by, OLD.updated_at, OLD.updated_by, OLD.lock_version)
    THEN RAISE EXCEPTION 'edition closed'; END IF;
    IF OLD.status <> 'editing' AND NEW.status = 'editing' THEN RAISE EXCEPTION 'edition closed'; END IF;
    IF (NEW.accepting, NEW.status) IS DISTINCT FROM (OLD.accepting, OLD.status) THEN
        NEW.support_epoch := OLD.support_epoch + 1;
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER protect_product_edition BEFORE UPDATE ON product_edition
    FOR EACH ROW EXECUTE FUNCTION iam.check_edition_write();
