SET LOCAL search_path = iam, pg_catalog;
SET LOCAL lock_timeout = '4s';

-- Old labels are immutable. Compare all three components as numbers, even for V01.00.
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM product_edition
        GROUP BY org_id,product_id,split_part(substr(version_label,2),'.',1)::numeric,
                 split_part(version_label,'.',2)::numeric,
                 coalesce(nullif(split_part(version_label,'.',3),''),'0')::numeric
        HAVING count(*) > 1) THEN
        RAISE EXCEPTION 'Resolve equivalent product version labels before upgrade';
    END IF;
END $$;

CREATE UNIQUE INDEX ux_product_edition_version ON product_edition
    (org_id,product_id,(split_part(substr(version_label,2),'.',1)::numeric),
     (split_part(version_label,'.',2)::numeric),
     (coalesce(nullif(split_part(version_label,'.',3),''),'0')::numeric));
-- Keep the exact text business key for V2 consumers. The expression index also prevents numeric aliases.
ALTER TABLE product_edition
    DROP CONSTRAINT ck_product_edition_label,
    ADD CONSTRAINT ck_product_edition_label CHECK (
        version_label ~ '^V[0-9]+[.][0-9]+([.][0-9]+)?$' AND length(version_label) <= 160);

-- A level belongs only to its frozen event. Legacy events default to a feature
-- increment wherever they occur, including an old writer after a major release.

ALTER TABLE library_snapshot ADD COLUMN change_kind text,
    ADD CONSTRAINT ck_library_snapshot_change_kind CHECK (
        change_kind IS NULL OR (version_no IS NOT NULL AND version_no > 1
        AND change_kind IN ('major','feature','patch')));
COMMENT ON COLUMN library_snapshot.change_kind IS '正式版本变更级别，草稿和首版为空，后续旧版空值按功能递增';
GRANT INSERT (change_kind) ON library_snapshot TO sunmao_identity;

CREATE VIEW v_library_version WITH (security_invoker=true) AS
WITH changes AS (
    SELECT org_id,owner_user_id,asset_id,id,version_no,
        CASE WHEN version_no=1 THEN 'major' ELSE coalesce(change_kind,'feature') END AS kind
    FROM library_snapshot WHERE frozen AND version_no IS NOT NULL
), segments AS (
    SELECT *,
        count(*) FILTER (WHERE kind='major') OVER timeline AS major_no,
        count(*) FILTER (WHERE kind<>'patch') OVER timeline AS series_no
    FROM changes WINDOW timeline AS (PARTITION BY org_id,owner_user_id,asset_id ORDER BY version_no)
)
SELECT org_id,owner_user_id,asset_id,id,version_no,
    'V'||major_no||'.'||
    count(*) FILTER (WHERE kind='feature') OVER (PARTITION BY org_id,owner_user_id,asset_id,major_no ORDER BY version_no)||'.'||
    count(*) FILTER (WHERE kind='patch') OVER (PARTITION BY org_id,owner_user_id,asset_id,series_no ORDER BY version_no) AS version_label
FROM segments;
COMMENT ON VIEW v_library_version IS '按同一资产完整正式序列生成各版展示号，草稿无行，沿用原修订定位';
COMMENT ON COLUMN v_library_version.org_id IS '所属组织内码';
COMMENT ON COLUMN v_library_version.owner_user_id IS '个人资产所有者内码';
COMMENT ON COLUMN v_library_version.asset_id IS '个人资产内码';
COMMENT ON COLUMN v_library_version.id IS '不可变修订内码';
COMMENT ON COLUMN v_library_version.version_no IS '个人正式版序号';
COMMENT ON COLUMN v_library_version.version_label IS '展示版号，主版本、功能版本和修正版本';
GRANT SELECT ON v_library_version TO sunmao_identity;

ALTER TABLE asset_revision ADD COLUMN change_kind text,
    ADD CONSTRAINT ck_asset_revision_change_kind CHECK (
        change_kind IS NULL OR (revision_key IS NOT NULL AND revision_key > 1
        AND change_kind IN ('major','feature','patch')));
COMMENT ON COLUMN asset_revision.change_kind IS '正式版本变更级别，草稿和首版为空，后续旧版空值按功能递增';
GRANT INSERT (change_kind) ON asset_revision TO sunmao_identity;

CREATE VIEW v_asset_version WITH (security_invoker=true) AS
WITH changes AS (
    SELECT org_id,product_id,asset_ref,id,revision_key,
        CASE WHEN revision_key=1 THEN 'major' ELSE coalesce(change_kind,'feature') END AS kind
    FROM asset_revision WHERE frozen AND revision_key IS NOT NULL
), segments AS (
    SELECT *,
        count(*) FILTER (WHERE kind='major') OVER timeline AS major_no,
        count(*) FILTER (WHERE kind<>'patch') OVER timeline AS series_no
    FROM changes WINDOW timeline AS (PARTITION BY org_id,product_id,asset_ref ORDER BY revision_key)
)
SELECT org_id,product_id,asset_ref,id,revision_key,
    'V'||major_no||'.'||
    count(*) FILTER (WHERE kind='feature') OVER (PARTITION BY org_id,product_id,asset_ref,major_no ORDER BY revision_key)||'.'||
    count(*) FILTER (WHERE kind='patch') OVER (PARTITION BY org_id,product_id,asset_ref,series_no ORDER BY revision_key) AS version_label
FROM segments;
COMMENT ON VIEW v_asset_version IS '按同一资产完整正式序列生成各版展示号，草稿无行，沿用原修订定位';
COMMENT ON COLUMN v_asset_version.org_id IS '所属组织内码';
COMMENT ON COLUMN v_asset_version.product_id IS '所属产品内码';
COMMENT ON COLUMN v_asset_version.asset_ref IS '产品原件公开标识';
COMMENT ON COLUMN v_asset_version.id IS '不可变修订内码';
COMMENT ON COLUMN v_asset_version.revision_key IS '产品原件修订序号';
COMMENT ON COLUMN v_asset_version.version_label IS '展示版号，主版本、功能版本和修正版本';
GRANT SELECT ON v_asset_version TO sunmao_identity;
