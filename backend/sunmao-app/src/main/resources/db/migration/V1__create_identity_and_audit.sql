-- The migration owner and runtime role are provisioned separately.
CREATE SCHEMA iam;
SET LOCAL search_path = iam, pg_catalog;
REVOKE ALL ON SCHEMA iam FROM PUBLIC;
GRANT USAGE ON SCHEMA iam TO sunmao_identity;

CREATE TABLE iam_account (
    id bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
    org_id bigint NOT NULL,
    public_id uuid NOT NULL,
    login_name text NOT NULL,
    display_name text NOT NULL,
    owner_ref text NOT NULL,
    account_kind text NOT NULL,
    enabled boolean DEFAULT true NOT NULL,
    must_change boolean DEFAULT true NOT NULL,
    password_hash text NOT NULL,
    credential_epoch bigint DEFAULT 1 NOT NULL,
    deleted_at timestamptz,
    deleted_by bigint,
    created_at timestamptz DEFAULT statement_timestamp() NOT NULL,
    created_by bigint NOT NULL,
    updated_at timestamptz DEFAULT statement_timestamp() NOT NULL,
    updated_by bigint NOT NULL,
    lock_version bigint DEFAULT 1 NOT NULL,
    CONSTRAINT pk_iam_account PRIMARY KEY (id),
    CONSTRAINT uk_iam_account_business UNIQUE (org_id,login_name),
    CONSTRAINT uk_iam_account_public UNIQUE (org_id,public_id),
    CONSTRAINT uk_iam_account_local UNIQUE (org_id,id),
    CONSTRAINT ck_iam_account_login CHECK (login_name ~ '^[a-z][a-z0-9_-]{1,32}$'),
    CONSTRAINT ck_iam_account_identity CHECK (btrim(display_name)<>'' AND btrim(owner_ref)<>'' AND btrim(password_hash)<>''),
    CONSTRAINT ck_iam_account_kind CHECK (account_kind IN ('personal','preset')),
    CONSTRAINT ck_iam_account_epoch CHECK (credential_epoch > 0),
    CONSTRAINT ck_iam_account_deleted CHECK ((deleted_at IS NULL AND deleted_by IS NULL) OR (deleted_at IS NOT NULL AND deleted_by IS NOT NULL AND NOT enabled)),
    CONSTRAINT ck_iam_account_version CHECK (lock_version > 0),
    CONSTRAINT ck_iam_account_actors CHECK (created_by > 0 AND updated_by > 0),
    CONSTRAINT ck_iam_account_times CHECK (updated_at >= created_at),
    CONSTRAINT fk_iam_account_removed FOREIGN KEY (org_id,deleted_by) REFERENCES iam_account (org_id,id)
);

COMMENT ON TABLE iam_account IS '一行一个本地账号，注销后保留登录名及归属';

COMMENT ON COLUMN iam_account.id IS '库内行标识';

COMMENT ON COLUMN iam_account.org_id IS '部署受信配置确定的管理组织';

COMMENT ON COLUMN iam_account.public_id IS '组织内不透明公开号';

COMMENT ON COLUMN iam_account.login_name IS '规范化小写登录名，注销后不复用';

COMMENT ON COLUMN iam_account.display_name IS '当前显示名称';

COMMENT ON COLUMN iam_account.owner_ref IS '具名责任人稳定标识';

COMMENT ON COLUMN iam_account.account_kind IS '个人或预置入口';

COMMENT ON COLUMN iam_account.enabled IS '是否允许登录与使用授权';

COMMENT ON COLUMN iam_account.must_change IS '是否只许改密和退出';

COMMENT ON COLUMN iam_account.password_hash IS '框架自适应编码，禁止返回';

COMMENT ON COLUMN iam_account.credential_epoch IS '凭据与启停周期';

COMMENT ON COLUMN iam_account.deleted_at IS '注销时刻，空表示未注销';

COMMENT ON COLUMN iam_account.deleted_by IS '注销人，未注销为空';

COMMENT ON COLUMN iam_account.created_at IS '初次登记时刻';

COMMENT ON COLUMN iam_account.created_by IS '首次登记主体内码';

COMMENT ON COLUMN iam_account.updated_at IS '最后变更时刻';

COMMENT ON COLUMN iam_account.updated_by IS '最后变更主体内码';

COMMENT ON COLUMN iam_account.lock_version IS '从一开始的并发修改序号';

GRANT SELECT, INSERT, UPDATE ON iam_account TO sunmao_identity;

CREATE TABLE iam_login_policy (
    org_id bigint NOT NULL,
    preset_enabled boolean DEFAULT false NOT NULL,
    entry_epoch bigint DEFAULT 1 NOT NULL,
    bootstrap_ref text NOT NULL,
    decision_ref uuid NOT NULL,
    created_at timestamptz DEFAULT statement_timestamp() NOT NULL,
    created_by bigint NOT NULL,
    updated_at timestamptz DEFAULT statement_timestamp() NOT NULL,
    updated_by bigint NOT NULL,
    lock_version bigint DEFAULT 1 NOT NULL,
    CONSTRAINT pk_iam_login_policy PRIMARY KEY (org_id),
    CONSTRAINT ck_iam_login_policy_epoch CHECK (entry_epoch > 0),
    CONSTRAINT ck_iam_login_policy_version CHECK (lock_version > 0),
    CONSTRAINT ck_iam_login_policy_actors CHECK (created_by > 0 AND updated_by > 0),
    CONSTRAINT ck_iam_login_policy_times CHECK (updated_at >= created_at)
);

COMMENT ON TABLE iam_login_policy IS '一组织一项预置入口策略及首次开通封口';

COMMENT ON COLUMN iam_login_policy.org_id IS '部署受信配置确定的管理组织';

COMMENT ON COLUMN iam_login_policy.preset_enabled IS '预置账号入口是否开放';

COMMENT ON COLUMN iam_login_policy.entry_epoch IS '入口启停周期';

COMMENT ON COLUMN iam_login_policy.bootstrap_ref IS '首次开通的具名部署人依据';

COMMENT ON COLUMN iam_login_policy.decision_ref IS '当前开关决定引用';

COMMENT ON COLUMN iam_login_policy.created_at IS '初次登记时刻';

COMMENT ON COLUMN iam_login_policy.created_by IS '首次登记主体内码';

COMMENT ON COLUMN iam_login_policy.updated_at IS '最后变更时刻';

COMMENT ON COLUMN iam_login_policy.updated_by IS '最后变更主体内码';

COMMENT ON COLUMN iam_login_policy.lock_version IS '从一开始的并发修改序号';

GRANT SELECT, INSERT, UPDATE ON iam_login_policy TO sunmao_identity;

CREATE TABLE iam_checkpoint (
    org_id bigint NOT NULL,
    deployment_key uuid NOT NULL,
    generation_key uuid NOT NULL,
    created_at timestamptz DEFAULT statement_timestamp() NOT NULL,
    created_by bigint NOT NULL,
    updated_at timestamptz DEFAULT statement_timestamp() NOT NULL,
    updated_by bigint NOT NULL,
    lock_version bigint DEFAULT 1 NOT NULL,
    CONSTRAINT pk_iam_checkpoint PRIMARY KEY (org_id),
    CONSTRAINT ck_iam_checkpoint_version CHECK (lock_version > 0),
    CONSTRAINT ck_iam_checkpoint_actors CHECK (created_by > 0 AND updated_by > 0),
    CONSTRAINT ck_iam_checkpoint_times CHECK (updated_at >= created_at)
);

COMMENT ON TABLE iam_checkpoint IS '一组织一个已核实的部署恢复位置';

COMMENT ON COLUMN iam_checkpoint.org_id IS '部署受信配置确定的管理组织';

COMMENT ON COLUMN iam_checkpoint.deployment_key IS '独立部署台账编号';

COMMENT ON COLUMN iam_checkpoint.generation_key IS '与共享目录比对的当前恢复点';

COMMENT ON COLUMN iam_checkpoint.created_at IS '初次登记时刻';

COMMENT ON COLUMN iam_checkpoint.created_by IS '首次登记主体内码';

COMMENT ON COLUMN iam_checkpoint.updated_at IS '最后变更时刻';

COMMENT ON COLUMN iam_checkpoint.updated_by IS '最后变更主体内码';

COMMENT ON COLUMN iam_checkpoint.lock_version IS '从一开始的并发修改序号';

GRANT SELECT, INSERT, UPDATE ON iam_checkpoint TO sunmao_identity;

CREATE TABLE iam_workspace (
    org_id bigint NOT NULL,
    workspace_name text NOT NULL,
    announcement text NOT NULL,
    session_minutes integer NOT NULL,
    created_at timestamptz DEFAULT statement_timestamp() NOT NULL,
    created_by bigint NOT NULL,
    updated_at timestamptz DEFAULT statement_timestamp() NOT NULL,
    updated_by bigint NOT NULL,
    lock_version bigint DEFAULT 1 NOT NULL,
    CONSTRAINT pk_iam_workspace PRIMARY KEY (org_id),
    CONSTRAINT ck_iam_workspace_duration CHECK (session_minutes IN (15,30,60,120,240,480)),
    CONSTRAINT ck_iam_workspace_name CHECK (btrim(workspace_name)<>''),
    CONSTRAINT ck_iam_workspace_version CHECK (lock_version > 0),
    CONSTRAINT ck_iam_workspace_actors CHECK (created_by > 0 AND updated_by > 0),
    CONSTRAINT ck_iam_workspace_times CHECK (updated_at >= created_at)
);

COMMENT ON TABLE iam_workspace IS '一组织一份工作台参数';

COMMENT ON COLUMN iam_workspace.org_id IS '部署受信配置确定的管理组织';

COMMENT ON COLUMN iam_workspace.workspace_name IS '工作台名称';

COMMENT ON COLUMN iam_workspace.announcement IS '工作台公告，空串表示无公告';

COMMENT ON COLUMN iam_workspace.session_minutes IS '新会话有效分钟数';

COMMENT ON COLUMN iam_workspace.created_at IS '初次登记时刻';

COMMENT ON COLUMN iam_workspace.created_by IS '首次登记主体内码';

COMMENT ON COLUMN iam_workspace.updated_at IS '最后变更时刻';

COMMENT ON COLUMN iam_workspace.updated_by IS '最后变更主体内码';

COMMENT ON COLUMN iam_workspace.lock_version IS '从一开始的并发修改序号';

GRANT SELECT, INSERT, UPDATE ON iam_workspace TO sunmao_identity;

CREATE TABLE iam_session (
    id bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
    org_id bigint NOT NULL,
    session_ref text NOT NULL,
    csrf_ref text NOT NULL,
    user_id bigint NOT NULL,
    owner_ref text NOT NULL,
    credential_epoch bigint NOT NULL,
    entry_epoch bigint,
    mode text NOT NULL,
    expires_at timestamptz NOT NULL,
    ended_at timestamptz,
    created_at timestamptz DEFAULT statement_timestamp() NOT NULL,
    created_by bigint NOT NULL,
    updated_at timestamptz DEFAULT statement_timestamp() NOT NULL,
    updated_by bigint NOT NULL,
    lock_version bigint DEFAULT 1 NOT NULL,
    CONSTRAINT pk_iam_session PRIMARY KEY (id),
    CONSTRAINT uk_iam_session_business UNIQUE (org_id,session_ref),
    CONSTRAINT ck_iam_session_mode CHECK (mode IN ('change_only','normal')),
    CONSTRAINT ck_iam_session_epoch CHECK (credential_epoch > 0 AND (entry_epoch IS NULL OR entry_epoch > 0)),
    CONSTRAINT ck_iam_session_version CHECK (lock_version > 0),
    CONSTRAINT ck_iam_session_actors CHECK (created_by > 0 AND updated_by > 0),
    CONSTRAINT ck_iam_session_times CHECK (updated_at >= created_at),
    CONSTRAINT fk_iam_session_person FOREIGN KEY (org_id,user_id) REFERENCES iam_account (org_id,id)
);

COMMENT ON TABLE iam_session IS '一行一次服务器签发，冻结归属及周期，终止后不可重用';

COMMENT ON COLUMN iam_session.id IS '库内行标识';

COMMENT ON COLUMN iam_session.org_id IS '部署受信配置确定的管理组织';

COMMENT ON COLUMN iam_session.session_ref IS '浏览器随机会话号摘要';

COMMENT ON COLUMN iam_session.csrf_ref IS '本会话防伪令牌摘要';

COMMENT ON COLUMN iam_session.user_id IS '同组织目标账号内码';

COMMENT ON COLUMN iam_session.owner_ref IS '签发时核实的责任人';

COMMENT ON COLUMN iam_session.credential_epoch IS '签发时凭据周期';

COMMENT ON COLUMN iam_session.entry_epoch IS '仅预置登录有入口周期';

COMMENT ON COLUMN iam_session.mode IS '首次改密或普通会话';

COMMENT ON COLUMN iam_session.expires_at IS '绝对到期时刻';

COMMENT ON COLUMN iam_session.ended_at IS '主动结束时刻，空值仍须核验到期与授权';

COMMENT ON COLUMN iam_session.created_at IS '初次登记时刻';

COMMENT ON COLUMN iam_session.created_by IS '首次登记主体内码';

COMMENT ON COLUMN iam_session.updated_at IS '最后变更时刻';

COMMENT ON COLUMN iam_session.updated_by IS '最后变更主体内码';

COMMENT ON COLUMN iam_session.lock_version IS '从一开始的并发修改序号';

CREATE INDEX idx_iam_session_live ON iam_session(org_id,user_id) WHERE ended_at IS NULL;

GRANT SELECT, INSERT, UPDATE ON iam_session TO sunmao_identity;

CREATE TABLE iam_access_basis (
    id bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
    org_id bigint NOT NULL,
    public_id uuid NOT NULL,
    actor_id bigint NOT NULL,
    target_user_id bigint,
    purpose text NOT NULL,
    scope_ref text NOT NULL,
    expected_version bigint NOT NULL,
    reason text NOT NULL,
    status text NOT NULL,
    auth_epoch bigint DEFAULT 1 NOT NULL,
    created_at timestamptz DEFAULT statement_timestamp() NOT NULL,
    created_by bigint NOT NULL,
    updated_at timestamptz DEFAULT statement_timestamp() NOT NULL,
    updated_by bigint NOT NULL,
    lock_version bigint DEFAULT 1 NOT NULL,
    CONSTRAINT pk_iam_access_basis PRIMARY KEY (id),
    CONSTRAINT uk_iam_access_basis_business UNIQUE (org_id,public_id),
    CONSTRAINT uk_iam_access_basis_grant UNIQUE (org_id,id,target_user_id,purpose,scope_ref),
    CONSTRAINT ck_iam_access_basis_state CHECK (status IN ('pending','active','withdrawn')),
    CONSTRAINT ck_iam_access_basis_target CHECK ((target_user_id IS NULL) = (purpose IN ('open','close'))),
    CONSTRAINT ck_iam_access_basis_epoch CHECK (auth_epoch > 0),
    CONSTRAINT ck_iam_access_basis_versioned CHECK (expected_version > 0),
    CONSTRAINT ck_iam_access_basis_reason CHECK (btrim(reason)<>''),
    CONSTRAINT ck_iam_access_basis_version CHECK (lock_version > 0),
    CONSTRAINT ck_iam_access_basis_actors CHECK (created_by > 0 AND updated_by > 0),
    CONSTRAINT ck_iam_access_basis_times CHECK (updated_at >= created_at),
    CONSTRAINT fk_iam_access_basis_issuer FOREIGN KEY (org_id,actor_id) REFERENCES iam_account (org_id,id),
    CONSTRAINT fk_iam_access_basis_target FOREIGN KEY (org_id,target_user_id) REFERENCES iam_account (org_id,id)
);

COMMENT ON TABLE iam_access_basis IS '一行一次管理员具名决定，限定目标、动作和授权范围';

COMMENT ON COLUMN iam_access_basis.id IS '库内行标识';

COMMENT ON COLUMN iam_access_basis.org_id IS '部署受信配置确定的管理组织';

COMMENT ON COLUMN iam_access_basis.public_id IS '组织内不透明公开号';

COMMENT ON COLUMN iam_access_basis.actor_id IS '服务核实的操作主体内码';

COMMENT ON COLUMN iam_access_basis.target_user_id IS '账号决定绑定同组织目标，入口策略为空';

COMMENT ON COLUMN iam_access_basis.purpose IS '获批准的动作或角色';

COMMENT ON COLUMN iam_access_basis.scope_ref IS '受控工作区范围';

COMMENT ON COLUMN iam_access_basis.expected_version IS '确认时的对象版本';

COMMENT ON COLUMN iam_access_basis.reason IS '授权人填写的依据，仅供受控核查';

COMMENT ON COLUMN iam_access_basis.status IS '待用、已用或撤回';

COMMENT ON COLUMN iam_access_basis.auth_epoch IS '依据有效周期';

COMMENT ON COLUMN iam_access_basis.created_at IS '初次登记时刻';

COMMENT ON COLUMN iam_access_basis.created_by IS '首次登记主体内码';

COMMENT ON COLUMN iam_access_basis.updated_at IS '最后变更时刻';

COMMENT ON COLUMN iam_access_basis.updated_by IS '最后变更主体内码';

COMMENT ON COLUMN iam_access_basis.lock_version IS '从一开始的并发修改序号';

GRANT SELECT, INSERT, UPDATE ON iam_access_basis TO sunmao_identity;

CREATE TABLE iam_role_grant (
    org_id bigint NOT NULL,
    basis_id bigint NOT NULL,
    user_id bigint NOT NULL,
    role_key text NOT NULL,
    scope_ref text NOT NULL,
    created_at timestamptz DEFAULT statement_timestamp() NOT NULL,
    created_by bigint NOT NULL,
    CONSTRAINT pk_iam_role_grant PRIMARY KEY (org_id,basis_id),
    CONSTRAINT ck_iam_role_grant_role CHECK (role_key IN ('admin','product','project','member','writer','reviewer')),
    CONSTRAINT fk_iam_role_grant_person FOREIGN KEY (org_id,user_id) REFERENCES iam_account (org_id,id),
    CONSTRAINT fk_iam_role_grant_basis FOREIGN KEY (org_id,basis_id,user_id,role_key,scope_ref) REFERENCES iam_access_basis (org_id,id,target_user_id,purpose,scope_ref)
);

COMMENT ON TABLE iam_role_grant IS '一行一份具名依据授予一个账号一项职责，撤回后保留依据';

COMMENT ON COLUMN iam_role_grant.org_id IS '部署受信配置确定的管理组织';

COMMENT ON COLUMN iam_role_grant.basis_id IS '该职责对应的唯一决定';

COMMENT ON COLUMN iam_role_grant.user_id IS '同组织目标账号内码';

COMMENT ON COLUMN iam_role_grant.role_key IS '管理、产品、项目、成员、协作或独立核验';

COMMENT ON COLUMN iam_role_grant.scope_ref IS '授权作用范围，工作区职责不授予业务数据权';

COMMENT ON COLUMN iam_role_grant.created_at IS '初次登记时刻';

COMMENT ON COLUMN iam_role_grant.created_by IS '首次登记主体内码';

CREATE INDEX idx_iam_role_grant_member ON iam_role_grant(org_id,user_id,scope_ref,role_key);

GRANT SELECT, INSERT ON iam_role_grant TO sunmao_identity;

CREATE TABLE audit_success (
    org_id bigint NOT NULL,
    public_id uuid NOT NULL,
    actor_id bigint NOT NULL,
    action text NOT NULL,
    resource_key text NOT NULL,
    trace_key uuid NOT NULL,
    auth_ref text NOT NULL,
    result_ref text NOT NULL,
    change_ref text NOT NULL,
    occurred_at timestamptz DEFAULT clock_timestamp() NOT NULL,
    recorded_at timestamptz DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT pk_audit_success PRIMARY KEY (org_id,public_id),
    CONSTRAINT uk_audit_success_command UNIQUE (org_id,public_id,actor_id,action,resource_key),
    CONSTRAINT ck_audit_success_actor CHECK (actor_id > 0),
    CONSTRAINT fk_audit_success_person FOREIGN KEY (org_id,actor_id) REFERENCES iam_account (org_id,id)
);

COMMENT ON TABLE audit_success IS '一行一条已提交成功事实，永久追加';

COMMENT ON COLUMN audit_success.org_id IS '部署受信配置确定的管理组织';

COMMENT ON COLUMN audit_success.public_id IS '组织内不透明公开号';

COMMENT ON COLUMN audit_success.actor_id IS '服务核实的操作主体内码';

COMMENT ON COLUMN audit_success.action IS '服务端动作名';

COMMENT ON COLUMN audit_success.resource_key IS '原操作稳定定位或固定集合名';

COMMENT ON COLUMN audit_success.trace_key IS '请求追踪号，不含会话信息';

COMMENT ON COLUMN audit_success.auth_ref IS '核权方式及决定引用';

COMMENT ON COLUMN audit_success.result_ref IS '实际结果对象';

COMMENT ON COLUMN audit_success.change_ref IS '变更前后版本或状态依据';

COMMENT ON COLUMN audit_success.occurred_at IS '动作发生时刻';

COMMENT ON COLUMN audit_success.recorded_at IS '中心登记时刻';

CREATE INDEX idx_audit_success_recent ON audit_success(org_id,recorded_at DESC);
CREATE INDEX idx_audit_success_actor ON audit_success(org_id,actor_id,recorded_at DESC);

GRANT SELECT, INSERT ON audit_success TO sunmao_identity;

CREATE TABLE audit_failure (
    org_id bigint NOT NULL,
    public_id uuid NOT NULL,
    actor_id bigint,
    action text NOT NULL,
    resource_key text NOT NULL,
    trace_key uuid NOT NULL,
    reason_code text NOT NULL,
    occurred_at timestamptz DEFAULT clock_timestamp() NOT NULL,
    recorded_at timestamptz DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT pk_audit_failure PRIMARY KEY (org_id,public_id),
    CONSTRAINT fk_audit_failure_person FOREIGN KEY (org_id,actor_id) REFERENCES iam_account (org_id,id)
);

COMMENT ON TABLE audit_failure IS '一行一次拒绝或回滚，独立追加';

COMMENT ON COLUMN audit_failure.org_id IS '部署受信配置确定的管理组织';

COMMENT ON COLUMN audit_failure.public_id IS '组织内不透明公开号';

COMMENT ON COLUMN audit_failure.actor_id IS '已核实的操作者，匿名失败留空';

COMMENT ON COLUMN audit_failure.action IS '服务端动作名';

COMMENT ON COLUMN audit_failure.resource_key IS '原操作稳定定位或固定集合名';

COMMENT ON COLUMN audit_failure.trace_key IS '请求追踪号，不含会话信息';

COMMENT ON COLUMN audit_failure.reason_code IS '不含原始参数的失败代码';

COMMENT ON COLUMN audit_failure.occurred_at IS '动作发生时刻';

COMMENT ON COLUMN audit_failure.recorded_at IS '中心登记时刻';

CREATE INDEX idx_audit_failure_recent ON audit_failure(org_id,recorded_at DESC);
CREATE INDEX idx_audit_failure_actor ON audit_failure(org_id,actor_id,recorded_at DESC);

GRANT SELECT, INSERT ON audit_failure TO sunmao_identity;

CREATE TABLE audit_command (
    org_id bigint NOT NULL,
    actor_id bigint NOT NULL,
    action text NOT NULL,
    resource_key text NOT NULL,
    request_key text NOT NULL,
    fingerprint text NOT NULL,
    response_body jsonb NOT NULL,
    success_ref uuid NOT NULL,
    occurred_at timestamptz DEFAULT clock_timestamp() NOT NULL,
    recorded_at timestamptz DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT pk_audit_command PRIMARY KEY (org_id,actor_id,action,resource_key,request_key),
    CONSTRAINT ck_audit_command_snapshot CHECK (jsonb_typeof(response_body) = 'object'),
    CONSTRAINT fk_audit_command_success FOREIGN KEY (org_id,success_ref,actor_id,action,resource_key) REFERENCES audit_success (org_id,public_id,actor_id,action,resource_key)
);

COMMENT ON TABLE audit_command IS '一行一个原命令的非敏感冻结结果，随同成功事件提交';

COMMENT ON COLUMN audit_command.org_id IS '部署受信配置确定的管理组织';

COMMENT ON COLUMN audit_command.actor_id IS '服务核实的操作主体内码';

COMMENT ON COLUMN audit_command.action IS '服务端动作名';

COMMENT ON COLUMN audit_command.resource_key IS '原操作稳定定位或固定集合名';

COMMENT ON COLUMN audit_command.request_key IS '客户端原请求号';

COMMENT ON COLUMN audit_command.fingerprint IS '路径、版本与规范内容指纹';

COMMENT ON COLUMN audit_command.response_body IS '操作返回的非敏感不可分割快照';

COMMENT ON COLUMN audit_command.success_ref IS '同范围同主体的成功事件公开号';

COMMENT ON COLUMN audit_command.occurred_at IS '动作发生时刻';

COMMENT ON COLUMN audit_command.recorded_at IS '中心登记时刻';

GRANT SELECT, INSERT ON audit_command TO sunmao_identity;

CREATE TABLE audit_hold (
    org_id bigint NOT NULL,
    public_id uuid NOT NULL,
    actor_id bigint NOT NULL,
    action text NOT NULL,
    resource_key text NOT NULL,
    trace_key uuid NOT NULL,
    reason_code text NOT NULL,
    occurred_at timestamptz DEFAULT clock_timestamp() NOT NULL,
    recorded_at timestamptz DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT pk_audit_hold PRIMARY KEY (org_id,public_id),
    CONSTRAINT fk_audit_hold_person FOREIGN KEY (org_id,actor_id) REFERENCES iam_account (org_id,id)
);

COMMENT ON TABLE audit_hold IS '一行一起未核清的限制操作，按范围阻断直到独立核实';

COMMENT ON COLUMN audit_hold.org_id IS '部署受信配置确定的管理组织';

COMMENT ON COLUMN audit_hold.public_id IS '组织内不透明公开号';

COMMENT ON COLUMN audit_hold.actor_id IS '服务核实的操作主体内码';

COMMENT ON COLUMN audit_hold.action IS '服务端动作名';

COMMENT ON COLUMN audit_hold.resource_key IS '原操作稳定定位或固定集合名';

COMMENT ON COLUMN audit_hold.trace_key IS '请求追踪号，不含会话信息';

COMMENT ON COLUMN audit_hold.reason_code IS '必须另行核查的故障分类';

COMMENT ON COLUMN audit_hold.occurred_at IS '动作发生时刻';

COMMENT ON COLUMN audit_hold.recorded_at IS '中心登记时刻';

CREATE INDEX idx_audit_hold_scope ON audit_hold(org_id,resource_key);

GRANT SELECT, INSERT ON audit_hold TO sunmao_identity;

ALTER TABLE iam_login_policy ADD CONSTRAINT fk_iam_login_policy_decision
    FOREIGN KEY (org_id,decision_ref) REFERENCES iam_access_basis(org_id,public_id)
    DEFERRABLE INITIALLY DEFERRED;

CREATE TABLE audit_resolution (
    org_id bigint NOT NULL,
    hold_ref uuid NOT NULL,
    success_ref uuid NOT NULL,
    review_ref text NOT NULL,
    occurred_at timestamptz DEFAULT clock_timestamp() NOT NULL,
    recorded_at timestamptz DEFAULT clock_timestamp() NOT NULL,
    CONSTRAINT pk_audit_resolution PRIMARY KEY (org_id,hold_ref),
    CONSTRAINT uk_audit_resolution_success UNIQUE (org_id,success_ref),
    CONSTRAINT ck_audit_resolution_review CHECK (btrim(review_ref)<>''),
    CONSTRAINT fk_audit_resolution_hold FOREIGN KEY (org_id,hold_ref) REFERENCES audit_hold (org_id,public_id),
    CONSTRAINT fk_audit_resolution_success FOREIGN KEY (org_id,success_ref) REFERENCES audit_success (org_id,public_id)
);

COMMENT ON TABLE audit_resolution IS '一条原始待核只允许一次离线处置，实际限制和核实审计同事务提交';

COMMENT ON COLUMN audit_resolution.org_id IS '部署受信配置确定的管理组织';

COMMENT ON COLUMN audit_resolution.hold_ref IS '对应待核事件的公开号';

COMMENT ON COLUMN audit_resolution.success_ref IS '复核时的成功审计公开号';

COMMENT ON COLUMN audit_resolution.review_ref IS '部署人独立核实依据编号';

COMMENT ON COLUMN audit_resolution.occurred_at IS '动作发生时刻';

COMMENT ON COLUMN audit_resolution.recorded_at IS '中心登记时刻';

GRANT SELECT ON audit_resolution TO sunmao_identity;

GRANT USAGE ON ALL SEQUENCES IN SCHEMA iam TO sunmao_identity;
