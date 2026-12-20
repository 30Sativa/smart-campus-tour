#!/usr/bin/env bash
# Explicit, backed-up Database First upgrade path. Never called by API startup/deploy.
set -euo pipefail

[[ ${1:-} == --upgrade-to-v1.43 && $# == 1 ]] || {
  echo 'Usage: upgrade-db.sh --upgrade-to-v1.43' >&2
  exit 2
}
: "${SQLCMDPASSWORD:?SQL admin password is required}"

# -I: sqlcmd defaults QUOTED_IDENTIFIER OFF, which rejects the filtered indexes created by the patches.
sql=(/opt/mssql-tools18/bin/sqlcmd -S sqlserver -U sa -C -b -I -l 30 -r 1)
database_exists=$("${sql[@]}" -d master -h -1 -W -Q "SET NOCOUNT ON; SELECT CASE WHEN DB_ID(N'SmartCampusTourV11') IS NULL THEN 0 ELSE 1 END;" | tr -d '\r\n ')
[[ "$database_exists" == 1 ]] || { echo 'Existing SmartCampusTourV11 database is required; this command never bootstraps.' >&2; exit 1; }

apply() {
  local file=$1
  echo "Applying additive database patch: $file"
  "${sql[@]}" -d SmartCampusTourV11 -i "/database/$file"
}

apply_runtime_grants() {
  apply smart-campus-tour-permissions.sql
  apply smart-campus-tour-map-poi-permissions.sql
  apply smart-campus-tour-route-revision-permissions.sql
  apply smart-campus-tour-runtime-permissions.sql
  apply fleet-credential-provisioning-permissions.sql
}

schema_version=$("${sql[@]}" -d SmartCampusTourV11 -h -1 -W -Q "SET NOCOUNT ON; SELECT CONVERT(nvarchar(32),value) FROM sys.extended_properties WHERE class=0 AND name=N'CampusTourSchemaVersion';" | tr -d '\r\n ')
bootstrap_hash=$("${sql[@]}" -d SmartCampusTourV11 -h -1 -W -Q "SET NOCOUNT ON; SELECT CONVERT(nvarchar(64),value) FROM sys.extended_properties WHERE class=0 AND name=N'CampusTourBootstrapHash';" | tr -d '\r\n ')
v14_hash=$(sed 's/\r$//' /database/smart-campus-tour-schema-v1.4.sql | sha256sum | cut -d ' ' -f 1)
v15_hash=$(sed 's/\r$//' /database/smart-campus-tour-schema-v1.5.sql | sha256sum | cut -d ' ' -f 1)
v17_hash=$(sed 's/\r$//' /database/smart-campus-tour-schema-v1.7.sql | sha256sum | cut -d ' ' -f 1)
v18_hash=$(sed 's/\r$//' /database/smart-campus-tour-schema-v1.8.sql | sha256sum | cut -d ' ' -f 1)
v19_hash=$(sed 's/\r$//' /database/smart-campus-tour-schema-v1.9.sql | sha256sum | cut -d ' ' -f 1)
v110_hash=$(sed 's/\r$//' /database/smart-campus-tour-schema-v1.10.sql | sha256sum | cut -d ' ' -f 1)
v111_hash=$(sed 's/\r$//' /database/smart-campus-tour-schema-v1.11.sql | sha256sum | cut -d ' ' -f 1)
v112_hash=$(sed 's/\r$//' /database/smart-campus-tour-schema-v1.12.sql | sha256sum | cut -d ' ' -f 1)
v113_hash=$(sed 's/\r$//' /database/smart-campus-tour-schema-v1.13.sql | sha256sum | cut -d ' ' -f 1)
v143_hash=$(sed 's/\r$//' /database/smart-campus-tour-schema-v1.43.sql | sha256sum | cut -d ' ' -f 1)
v142_hash=$(sed 's/\r$//' /database/smart-campus-tour-schema-v1.42.sql | sha256sum | cut -d ' ' -f 1)
v141_hash=$(sed 's/\r$//' /database/smart-campus-tour-schema-v1.41.sql | sha256sum | cut -d ' ' -f 1)
v140_hash=$(sed 's/\r$//' /database/smart-campus-tour-schema-v1.40.sql | sha256sum | cut -d ' ' -f 1)
v139_hash=$(sed 's/\r$//' /database/smart-campus-tour-schema-v1.39.sql | sha256sum | cut -d ' ' -f 1)
v138_hash=$(sed 's/\r$//' /database/smart-campus-tour-schema-v1.38.sql | sha256sum | cut -d ' ' -f 1)
v137_hash=$(sed 's/\r$//' /database/smart-campus-tour-schema-v1.37.sql | sha256sum | cut -d ' ' -f 1)
v136_hash=$(sed 's/\r$//' /database/smart-campus-tour-schema-v1.36.sql | sha256sum | cut -d ' ' -f 1)
v135_hash=$(sed 's/\r$//' /database/smart-campus-tour-schema-v1.35.sql | sha256sum | cut -d ' ' -f 1)
v134_hash=$(sed 's/\r$//' /database/smart-campus-tour-schema-v1.34.sql | sha256sum | cut -d ' ' -f 1)
v133_hash=$(sed 's/\r$//' /database/smart-campus-tour-schema-v1.33.sql | sha256sum | cut -d ' ' -f 1)
v132_hash=$(sed 's/\r$//' /database/smart-campus-tour-schema-v1.32.sql | sha256sum | cut -d ' ' -f 1)
v131_hash=$(sed 's/\r$//' /database/smart-campus-tour-schema-v1.31.sql | sha256sum | cut -d ' ' -f 1)
v130_hash=$(sed 's/\r$//' /database/smart-campus-tour-schema-v1.30.sql | sha256sum | cut -d ' ' -f 1)
v129_hash=$(sed 's/\r$//' /database/smart-campus-tour-schema-v1.29.sql | sha256sum | cut -d ' ' -f 1)
v128_hash=$(sed 's/\r$//' /database/smart-campus-tour-schema-v1.28.sql | sha256sum | cut -d ' ' -f 1)
v127_hash=$(sed 's/\r$//' /database/smart-campus-tour-schema-v1.27.sql | sha256sum | cut -d ' ' -f 1)
v126_hash=$(sed 's/\r$//' /database/smart-campus-tour-schema-v1.26.sql | sha256sum | cut -d ' ' -f 1)
v125_hash=$(sed 's/\r$//' /database/smart-campus-tour-schema-v1.25.sql | sha256sum | cut -d ' ' -f 1)
v124_hash=$(sed 's/\r$//' /database/smart-campus-tour-schema-v1.24.sql | sha256sum | cut -d ' ' -f 1)
v123_hash=$(sed 's/\r$//' /database/smart-campus-tour-schema-v1.23.sql | sha256sum | cut -d ' ' -f 1)
v122_hash=$(sed 's/\r$//' /database/smart-campus-tour-schema-v1.22.sql | sha256sum | cut -d ' ' -f 1)
v121_hash=$(sed 's/\r$//' /database/smart-campus-tour-schema-v1.21.sql | sha256sum | cut -d ' ' -f 1)
v120_hash=$(sed 's/\r$//' /database/smart-campus-tour-schema-v1.20.sql | sha256sum | cut -d ' ' -f 1)
v119_hash=$(sed 's/\r$//' /database/smart-campus-tour-schema-v1.19.sql | sha256sum | cut -d ' ' -f 1)
v118_hash=$(sed 's/\r$//' /database/smart-campus-tour-schema-v1.18.sql | sha256sum | cut -d ' ' -f 1)
v117_hash=$(sed 's/\r$//' /database/smart-campus-tour-schema-v1.17.sql | sha256sum | cut -d ' ' -f 1)
v116_hash=$(sed 's/\r$//' /database/smart-campus-tour-schema-v1.16.sql | sha256sum | cut -d ' ' -f 1)
v115_hash=$(sed 's/\r$//' /database/smart-campus-tour-schema-v1.15.sql | sha256sum | cut -d ' ' -f 1)
v114_hash=$(sed 's/\r$//' /database/smart-campus-tour-schema-v1.14.sql | sha256sum | cut -d ' ' -f 1)
v16_hash=$(sed 's/\r$//' /database/smart-campus-tour-schema-v1.6.sql | sha256sum | cut -d ' ' -f 1)
recognized_snapshot=false
case "$bootstrap_hash" in
  "$v14_hash"|"$v15_hash"|"$v16_hash"|"$v17_hash"|"$v18_hash"|"$v19_hash"|"$v110_hash"|"$v111_hash"|"$v112_hash"|"$v113_hash"|"$v114_hash"|"$v115_hash"|"$v116_hash"|"$v117_hash"|"$v118_hash"|"$v119_hash"|"$v120_hash"|"$v121_hash"|"$v122_hash"|"$v123_hash"|"$v124_hash"|"$v125_hash"|"$v126_hash"|"$v127_hash"|"$v128_hash"|"$v129_hash"|"$v130_hash"|"$v131_hash"|"$v132_hash"|"$v133_hash"|"$v134_hash"|"$v135_hash"|"$v136_hash"|"$v137_hash"|"$v138_hash"|"$v139_hash"|"$v140_hash"|"$v141_hash"|"$v142_hash"|96d459f6b9570d6773bf31f880095d13e7800b76ef657843314d2a04e8d79d68|2762f3c0fbb080031bb841a6061ae73858b0c6e28f17307ebb63339ec5217b67|b34aa0c3369ce44c8fb09957b69a5b8edde648ae56063c0b29eaa664411daf43)
    recognized_snapshot=true ;;
esac

if [[ "$schema_version" == 1.37 ]]; then
  [[ "$bootstrap_hash" == "$v137_hash" || "$recognized_snapshot" == true ]] || {
    echo 'Schema version marker reports 1.37 but the snapshot marker is unknown or absent; refusing to complete grants.' >&2
    exit 1
  }
  structure=$(SchemaHash="$v143_hash" SchemaHashV142="$v142_hash" SchemaHashV141="$v141_hash" SchemaHashV140="$v140_hash" SchemaHashV139="$v139_hash" SchemaHashV138="$v138_hash" SchemaHashV137="$v137_hash" SchemaHashV136="$v136_hash" SchemaHashV135="$v135_hash" SchemaHashV134="$v134_hash" SchemaHashV133="$v133_hash" SchemaHashV132="$v132_hash" SchemaHashV131="$v131_hash" SchemaHashV130="$v130_hash" SchemaHashV129="$v129_hash" SchemaHashV128="$v128_hash" SchemaHashV127="$v127_hash" SchemaHashV126="$v126_hash" SchemaHashV125="$v125_hash" SchemaHashV124="$v124_hash" SchemaHashV123="$v123_hash" SchemaHashV122="$v122_hash" SchemaHashV121="$v121_hash" SchemaHashV120="$v120_hash" SchemaHashV119="$v119_hash" SchemaHashV118="$v118_hash" SchemaHashV117="$v117_hash" SchemaHashV116="$v116_hash" SchemaHashV115="$v115_hash" SchemaHashV114="$v114_hash" SchemaHashV113="$v113_hash" SchemaHashV112="$v112_hash" SchemaHashV111="$v111_hash" SchemaHashV110="$v110_hash" SchemaHashV19="$v19_hash" SchemaHashV18="$v18_hash" SchemaHashV17="$v17_hash" SchemaHashV16="$v16_hash" SchemaHashV15="$v15_hash" SchemaHashV14="$v14_hash" "${sql[@]}" -d SmartCampusTourV11 -h -1 -W \
    -i /database/smart-campus-tour-bootstrap-check.sql | tr -d '\r\n ') || structure=INCOMPLETE
  [[ "$structure" == UPGRADE_REQUIRED ]] || { echo 'Schema version marker reports 1.37 but the required structure is incomplete; refusing to upgrade.' >&2; exit 1; }
  echo 'Schema version marker reports 1.37 and the v1.37 structure is present; applying the v1.38 initial-pose timestamp patch.'
  apply patches/upgrade-v1.37-to-v1.38-initial-pose-timestamp.sql
  apply patches/upgrade-v1.38-to-v1.39-route-return-delete.sql
  apply patches/upgrade-v1.39-to-v1.40-last-saved-pose.sql
  apply patches/upgrade-v1.40-to-v1.41-route-test-continue.sql
  apply patches/upgrade-v1.41-to-v1.42-robot-config-version.sql
  apply patches/upgrade-v1.42-to-v1.43-map-model-z-offset.sql
  apply_runtime_grants
  exec /bin/bash /deployment/init-db.sh --check-only
fi
if [[ "$schema_version" == 1.38 ]]; then
  [[ "$bootstrap_hash" == "$v138_hash" || "$recognized_snapshot" == true ]] || {
    echo 'Schema version marker reports 1.38 but the snapshot marker is unknown or absent; refusing to complete grants.' >&2
    exit 1
  }
  structure=$(SchemaHash="$v143_hash" SchemaHashV142="$v142_hash" SchemaHashV141="$v141_hash" SchemaHashV140="$v140_hash" SchemaHashV139="$v139_hash" SchemaHashV138="$v138_hash" SchemaHashV137="$v137_hash" SchemaHashV136="$v136_hash" SchemaHashV135="$v135_hash" SchemaHashV134="$v134_hash" SchemaHashV133="$v133_hash" SchemaHashV132="$v132_hash" SchemaHashV131="$v131_hash" SchemaHashV130="$v130_hash" SchemaHashV129="$v129_hash" SchemaHashV128="$v128_hash" SchemaHashV127="$v127_hash" SchemaHashV126="$v126_hash" SchemaHashV125="$v125_hash" SchemaHashV124="$v124_hash" SchemaHashV123="$v123_hash" SchemaHashV122="$v122_hash" SchemaHashV121="$v121_hash" SchemaHashV120="$v120_hash" SchemaHashV119="$v119_hash" SchemaHashV118="$v118_hash" SchemaHashV117="$v117_hash" SchemaHashV116="$v116_hash" SchemaHashV115="$v115_hash" SchemaHashV114="$v114_hash" SchemaHashV113="$v113_hash" SchemaHashV112="$v112_hash" SchemaHashV111="$v111_hash" SchemaHashV110="$v110_hash" SchemaHashV19="$v19_hash" SchemaHashV18="$v18_hash" SchemaHashV17="$v17_hash" SchemaHashV16="$v16_hash" SchemaHashV15="$v15_hash" SchemaHashV14="$v14_hash" "${sql[@]}" -d SmartCampusTourV11 -h -1 -W \
    -i /database/smart-campus-tour-bootstrap-check.sql | tr -d '\r\n ') || structure=INCOMPLETE
  [[ "$structure" == UPGRADE_REQUIRED ]] || { echo 'Schema version marker reports 1.38 but the required structure is incomplete; refusing to upgrade.' >&2; exit 1; }
  echo 'Schema version marker reports 1.38 and the v1.38 structure is present; applying the v1.39 route return and delete patch.'
  apply patches/upgrade-v1.38-to-v1.39-route-return-delete.sql
  apply patches/upgrade-v1.39-to-v1.40-last-saved-pose.sql
  apply patches/upgrade-v1.40-to-v1.41-route-test-continue.sql
  apply patches/upgrade-v1.41-to-v1.42-robot-config-version.sql
  apply patches/upgrade-v1.42-to-v1.43-map-model-z-offset.sql
  apply_runtime_grants
  exec /bin/bash /deployment/init-db.sh --check-only
fi
if [[ "$schema_version" == 1.39 ]]; then
  [[ "$bootstrap_hash" == "$v139_hash" || "$recognized_snapshot" == true ]] || {
    echo 'Schema version marker reports 1.39 but the snapshot marker is unknown or absent; refusing to complete grants.' >&2
    exit 1
  }
  structure=$(SchemaHash="$v143_hash" SchemaHashV142="$v142_hash" SchemaHashV141="$v141_hash" SchemaHashV140="$v140_hash" SchemaHashV139="$v139_hash" SchemaHashV138="$v138_hash" SchemaHashV137="$v137_hash" SchemaHashV136="$v136_hash" SchemaHashV135="$v135_hash" SchemaHashV134="$v134_hash" SchemaHashV133="$v133_hash" SchemaHashV132="$v132_hash" SchemaHashV131="$v131_hash" SchemaHashV130="$v130_hash" SchemaHashV129="$v129_hash" SchemaHashV128="$v128_hash" SchemaHashV127="$v127_hash" SchemaHashV126="$v126_hash" SchemaHashV125="$v125_hash" SchemaHashV124="$v124_hash" SchemaHashV123="$v123_hash" SchemaHashV122="$v122_hash" SchemaHashV121="$v121_hash" SchemaHashV120="$v120_hash" SchemaHashV119="$v119_hash" SchemaHashV118="$v118_hash" SchemaHashV117="$v117_hash" SchemaHashV116="$v116_hash" SchemaHashV115="$v115_hash" SchemaHashV114="$v114_hash" SchemaHashV113="$v113_hash" SchemaHashV112="$v112_hash" SchemaHashV111="$v111_hash" SchemaHashV110="$v110_hash" SchemaHashV19="$v19_hash" SchemaHashV18="$v18_hash" SchemaHashV17="$v17_hash" SchemaHashV16="$v16_hash" SchemaHashV15="$v15_hash" SchemaHashV14="$v14_hash" "${sql[@]}" -d SmartCampusTourV11 -h -1 -W \
    -i /database/smart-campus-tour-bootstrap-check.sql | tr -d '\r\n ') || structure=INCOMPLETE
  [[ "$structure" == UPGRADE_REQUIRED ]] || { echo 'Schema version marker reports 1.39 but the required structure is incomplete; refusing to upgrade.' >&2; exit 1; }
  echo 'Schema version marker reports 1.39 and the v1.39 structure is present; applying the v1.40 last saved pose patch.'
  apply patches/upgrade-v1.39-to-v1.40-last-saved-pose.sql
  apply patches/upgrade-v1.40-to-v1.41-route-test-continue.sql
  apply patches/upgrade-v1.41-to-v1.42-robot-config-version.sql
  apply patches/upgrade-v1.42-to-v1.43-map-model-z-offset.sql
  apply_runtime_grants
  exec /bin/bash /deployment/init-db.sh --check-only
fi
if [[ "$schema_version" == 1.40 ]]; then
  [[ "$bootstrap_hash" == "$v140_hash" || "$recognized_snapshot" == true ]] || {
    echo 'Schema version marker reports 1.40 but the snapshot marker is unknown or absent; refusing to complete grants.' >&2
    exit 1
  }
  structure=$(SchemaHash="$v143_hash" SchemaHashV142="$v142_hash" SchemaHashV141="$v141_hash" SchemaHashV140="$v140_hash" SchemaHashV139="$v139_hash" SchemaHashV138="$v138_hash" SchemaHashV137="$v137_hash" SchemaHashV136="$v136_hash" SchemaHashV135="$v135_hash" SchemaHashV134="$v134_hash" SchemaHashV133="$v133_hash" SchemaHashV132="$v132_hash" SchemaHashV131="$v131_hash" SchemaHashV130="$v130_hash" SchemaHashV129="$v129_hash" SchemaHashV128="$v128_hash" SchemaHashV127="$v127_hash" SchemaHashV126="$v126_hash" SchemaHashV125="$v125_hash" SchemaHashV124="$v124_hash" SchemaHashV123="$v123_hash" SchemaHashV122="$v122_hash" SchemaHashV121="$v121_hash" SchemaHashV120="$v120_hash" SchemaHashV119="$v119_hash" SchemaHashV118="$v118_hash" SchemaHashV117="$v117_hash" SchemaHashV116="$v116_hash" SchemaHashV115="$v115_hash" SchemaHashV114="$v114_hash" SchemaHashV113="$v113_hash" SchemaHashV112="$v112_hash" SchemaHashV111="$v111_hash" SchemaHashV110="$v110_hash" SchemaHashV19="$v19_hash" SchemaHashV18="$v18_hash" SchemaHashV17="$v17_hash" SchemaHashV16="$v16_hash" SchemaHashV15="$v15_hash" SchemaHashV14="$v14_hash" "${sql[@]}" -d SmartCampusTourV11 -h -1 -W \
    -i /database/smart-campus-tour-bootstrap-check.sql | tr -d '\r\n ') || structure=INCOMPLETE
  [[ "$structure" == UPGRADE_REQUIRED ]] || { echo 'Schema version marker reports 1.40 but the required structure is incomplete; refusing to upgrade.' >&2; exit 1; }
  echo 'Schema version marker reports 1.40 and the v1.40 structure is present; applying the v1.41 route test continue patch.'
  apply patches/upgrade-v1.40-to-v1.41-route-test-continue.sql
  apply patches/upgrade-v1.41-to-v1.42-robot-config-version.sql
  apply patches/upgrade-v1.42-to-v1.43-map-model-z-offset.sql
  apply_runtime_grants
  exec /bin/bash /deployment/init-db.sh --check-only
fi
if [[ "$schema_version" == 1.41 ]]; then
  [[ "$bootstrap_hash" == "$v141_hash" || "$recognized_snapshot" == true ]] || {
    echo 'Schema version marker reports 1.41 but the snapshot marker is unknown or absent; refusing to complete grants.' >&2
    exit 1
  }
  structure=$(SchemaHash="$v143_hash" SchemaHashV142="$v142_hash" SchemaHashV141="$v141_hash" SchemaHashV140="$v140_hash" SchemaHashV139="$v139_hash" SchemaHashV138="$v138_hash" SchemaHashV137="$v137_hash" SchemaHashV136="$v136_hash" SchemaHashV135="$v135_hash" SchemaHashV134="$v134_hash" SchemaHashV133="$v133_hash" SchemaHashV132="$v132_hash" SchemaHashV131="$v131_hash" SchemaHashV130="$v130_hash" SchemaHashV129="$v129_hash" SchemaHashV128="$v128_hash" SchemaHashV127="$v127_hash" SchemaHashV126="$v126_hash" SchemaHashV125="$v125_hash" SchemaHashV124="$v124_hash" SchemaHashV123="$v123_hash" SchemaHashV122="$v122_hash" SchemaHashV121="$v121_hash" SchemaHashV120="$v120_hash" SchemaHashV119="$v119_hash" SchemaHashV118="$v118_hash" SchemaHashV117="$v117_hash" SchemaHashV116="$v116_hash" SchemaHashV115="$v115_hash" SchemaHashV114="$v114_hash" SchemaHashV113="$v113_hash" SchemaHashV112="$v112_hash" SchemaHashV111="$v111_hash" SchemaHashV110="$v110_hash" SchemaHashV19="$v19_hash" SchemaHashV18="$v18_hash" SchemaHashV17="$v17_hash" SchemaHashV16="$v16_hash" SchemaHashV15="$v15_hash" SchemaHashV14="$v14_hash" "${sql[@]}" -d SmartCampusTourV11 -h -1 -W \
    -i /database/smart-campus-tour-bootstrap-check.sql | tr -d '\r\n ') || structure=INCOMPLETE
  [[ "$structure" == UPGRADE_REQUIRED ]] || { echo 'Schema version marker reports 1.41 but the required structure is incomplete; refusing to upgrade.' >&2; exit 1; }
  echo 'Schema version marker reports 1.41 and the v1.41 structure is present; applying the v1.42 robot config version patch.'
  apply patches/upgrade-v1.41-to-v1.42-robot-config-version.sql
  apply patches/upgrade-v1.42-to-v1.43-map-model-z-offset.sql
  apply_runtime_grants
  exec /bin/bash /deployment/init-db.sh --check-only
fi
if [[ "$schema_version" == 1.42 ]]; then
  [[ "$bootstrap_hash" == "$v142_hash" || "$recognized_snapshot" == true ]] || {
    echo 'Schema version marker reports 1.42 but the snapshot marker is unknown or absent; refusing to complete grants.' >&2
    exit 1
  }
  structure=$(SchemaHash="$v143_hash" SchemaHashV142="$v142_hash" SchemaHashV141="$v141_hash" SchemaHashV140="$v140_hash" SchemaHashV139="$v139_hash" SchemaHashV138="$v138_hash" SchemaHashV137="$v137_hash" SchemaHashV136="$v136_hash" SchemaHashV135="$v135_hash" SchemaHashV134="$v134_hash" SchemaHashV133="$v133_hash" SchemaHashV132="$v132_hash" SchemaHashV131="$v131_hash" SchemaHashV130="$v130_hash" SchemaHashV129="$v129_hash" SchemaHashV128="$v128_hash" SchemaHashV127="$v127_hash" SchemaHashV126="$v126_hash" SchemaHashV125="$v125_hash" SchemaHashV124="$v124_hash" SchemaHashV123="$v123_hash" SchemaHashV122="$v122_hash" SchemaHashV121="$v121_hash" SchemaHashV120="$v120_hash" SchemaHashV119="$v119_hash" SchemaHashV118="$v118_hash" SchemaHashV117="$v117_hash" SchemaHashV116="$v116_hash" SchemaHashV115="$v115_hash" SchemaHashV114="$v114_hash" SchemaHashV113="$v113_hash" SchemaHashV112="$v112_hash" SchemaHashV111="$v111_hash" SchemaHashV110="$v110_hash" SchemaHashV19="$v19_hash" SchemaHashV18="$v18_hash" SchemaHashV17="$v17_hash" SchemaHashV16="$v16_hash" SchemaHashV15="$v15_hash" SchemaHashV14="$v14_hash" "${sql[@]}" -d SmartCampusTourV11 -h -1 -W \
    -i /database/smart-campus-tour-bootstrap-check.sql | tr -d '\r\n ') || structure=INCOMPLETE
  [[ "$structure" == UPGRADE_REQUIRED ]] || { echo 'Schema version marker reports 1.42 but the required structure is incomplete; refusing to upgrade.' >&2; exit 1; }
  echo 'Schema version marker reports 1.42 and the v1.42 structure is present; applying the v1.43 map model Z offset patch.'
  apply patches/upgrade-v1.42-to-v1.43-map-model-z-offset.sql
  apply_runtime_grants
  exec /bin/bash /deployment/init-db.sh --check-only
fi
if [[ "$schema_version" == 1.43 ]]; then
  [[ "$bootstrap_hash" == "$v143_hash" || "$recognized_snapshot" == true ]] || {
    echo 'Schema version marker reports 1.43 but the snapshot marker is unknown or absent; refusing to complete grants.' >&2
    exit 1
  }
  structure=$(SchemaHash="$v143_hash" SchemaHashV142="$v142_hash" SchemaHashV141="$v141_hash" SchemaHashV140="$v140_hash" SchemaHashV139="$v139_hash" SchemaHashV138="$v138_hash" SchemaHashV137="$v137_hash" SchemaHashV136="$v136_hash" SchemaHashV135="$v135_hash" SchemaHashV134="$v134_hash" SchemaHashV133="$v133_hash" SchemaHashV132="$v132_hash" SchemaHashV131="$v131_hash" SchemaHashV130="$v130_hash" SchemaHashV129="$v129_hash" SchemaHashV128="$v128_hash" SchemaHashV127="$v127_hash" SchemaHashV126="$v126_hash" SchemaHashV125="$v125_hash" SchemaHashV124="$v124_hash" SchemaHashV123="$v123_hash" SchemaHashV122="$v122_hash" SchemaHashV121="$v121_hash" SchemaHashV120="$v120_hash" SchemaHashV119="$v119_hash" SchemaHashV118="$v118_hash" SchemaHashV117="$v117_hash" SchemaHashV116="$v116_hash" SchemaHashV115="$v115_hash" SchemaHashV114="$v114_hash" SchemaHashV113="$v113_hash" SchemaHashV112="$v112_hash" SchemaHashV111="$v111_hash" SchemaHashV110="$v110_hash" SchemaHashV19="$v19_hash" SchemaHashV18="$v18_hash" SchemaHashV17="$v17_hash" SchemaHashV16="$v16_hash" SchemaHashV15="$v15_hash" SchemaHashV14="$v14_hash" "${sql[@]}" -d SmartCampusTourV11 -h -1 -W \
    -i /database/smart-campus-tour-bootstrap-check.sql | tr -d '\r\n ') || structure=INCOMPLETE
  [[ "$structure" == READY ]] || { echo 'Schema version marker reports 1.43 but the required structure is incomplete; refusing to complete grants.' >&2; exit 1; }
  echo 'Schema version marker reports 1.43 and the v1.43 structure is present; completing runtime and credential-provisioning grants only, no DDL or backfill.'
  apply_runtime_grants
  exec /bin/bash /deployment/init-db.sh --check-only
fi
if [[ "$schema_version" == 1.36 ]]; then
  [[ "$bootstrap_hash" == "$v136_hash" || "$recognized_snapshot" == true ]] || {
    echo 'Schema version marker reports 1.36 but the snapshot marker is unknown or absent; refusing to complete grants.' >&2
    exit 1
  }
  structure=$(SchemaHash="$v143_hash" SchemaHashV142="$v142_hash" SchemaHashV141="$v141_hash" SchemaHashV140="$v140_hash" SchemaHashV139="$v139_hash" SchemaHashV138="$v138_hash" SchemaHashV137="$v137_hash" SchemaHashV136="$v136_hash" SchemaHashV135="$v135_hash" SchemaHashV134="$v134_hash" SchemaHashV133="$v133_hash" SchemaHashV132="$v132_hash" SchemaHashV131="$v131_hash" SchemaHashV130="$v130_hash" SchemaHashV129="$v129_hash" SchemaHashV128="$v128_hash" SchemaHashV127="$v127_hash" SchemaHashV126="$v126_hash" SchemaHashV125="$v125_hash" SchemaHashV124="$v124_hash" SchemaHashV123="$v123_hash" SchemaHashV122="$v122_hash" SchemaHashV121="$v121_hash" SchemaHashV120="$v120_hash" SchemaHashV119="$v119_hash" SchemaHashV118="$v118_hash" SchemaHashV117="$v117_hash" SchemaHashV116="$v116_hash" SchemaHashV115="$v115_hash" SchemaHashV114="$v114_hash" SchemaHashV113="$v113_hash" SchemaHashV112="$v112_hash" SchemaHashV111="$v111_hash" SchemaHashV110="$v110_hash" SchemaHashV19="$v19_hash" SchemaHashV18="$v18_hash" SchemaHashV17="$v17_hash" SchemaHashV16="$v16_hash" SchemaHashV15="$v15_hash" SchemaHashV14="$v14_hash" "${sql[@]}" -d SmartCampusTourV11 -h -1 -W \
    -i /database/smart-campus-tour-bootstrap-check.sql | tr -d '\r\n ') || structure=INCOMPLETE
  [[ "$structure" == UPGRADE_REQUIRED ]] || { echo 'Schema version marker reports 1.36 but the required structure is incomplete; refusing to complete grants.' >&2; exit 1; }
  echo 'Schema version marker reports 1.36 and the v1.36 structure is present; applying v1.37 map version models patch.'
  apply patches/upgrade-v1.36-to-v1.37-map-version-models.sql
  apply patches/upgrade-v1.37-to-v1.38-initial-pose-timestamp.sql
  apply patches/upgrade-v1.38-to-v1.39-route-return-delete.sql
  apply patches/upgrade-v1.39-to-v1.40-last-saved-pose.sql
  apply patches/upgrade-v1.40-to-v1.41-route-test-continue.sql
  apply patches/upgrade-v1.41-to-v1.42-robot-config-version.sql
  apply patches/upgrade-v1.42-to-v1.43-map-model-z-offset.sql
  apply_runtime_grants
  exec /bin/bash /deployment/init-db.sh --check-only
fi
if [[ "$schema_version" == 1.35 ]]; then
  [[ "$bootstrap_hash" == "$v135_hash" || "$recognized_snapshot" == true ]] || {
    echo 'Schema version marker reports 1.35 but the snapshot marker is unknown or absent; refusing to complete grants.' >&2
    exit 1
  }
  structure=$(SchemaHash="$v143_hash" SchemaHashV142="$v142_hash" SchemaHashV141="$v141_hash" SchemaHashV140="$v140_hash" SchemaHashV139="$v139_hash" SchemaHashV138="$v138_hash" SchemaHashV137="$v137_hash" SchemaHashV136="$v136_hash" SchemaHashV135="$v135_hash" SchemaHashV134="$v134_hash" SchemaHashV133="$v133_hash" SchemaHashV132="$v132_hash" SchemaHashV131="$v131_hash" SchemaHashV130="$v130_hash" SchemaHashV129="$v129_hash" SchemaHashV128="$v128_hash" SchemaHashV127="$v127_hash" SchemaHashV126="$v126_hash" SchemaHashV125="$v125_hash" SchemaHashV124="$v124_hash" SchemaHashV123="$v123_hash" SchemaHashV122="$v122_hash" SchemaHashV121="$v121_hash" SchemaHashV120="$v120_hash" SchemaHashV119="$v119_hash" SchemaHashV118="$v118_hash" SchemaHashV117="$v117_hash" SchemaHashV116="$v116_hash" SchemaHashV115="$v115_hash" SchemaHashV114="$v114_hash" SchemaHashV113="$v113_hash" SchemaHashV112="$v112_hash" SchemaHashV111="$v111_hash" SchemaHashV110="$v110_hash" SchemaHashV19="$v19_hash" SchemaHashV18="$v18_hash" SchemaHashV17="$v17_hash" SchemaHashV16="$v16_hash" SchemaHashV15="$v15_hash" SchemaHashV14="$v14_hash" "${sql[@]}" -d SmartCampusTourV11 -h -1 -W \
    -i /database/smart-campus-tour-bootstrap-check.sql | tr -d '\r\n ') || structure=INCOMPLETE
  [[ "$structure" == UPGRADE_REQUIRED ]] || { echo 'Schema version marker reports 1.35 but the required structure is incomplete; refusing to complete grants.' >&2; exit 1; }
  echo 'Schema version marker reports 1.35 and the v1.35 structure is present; applying v1.36 maps flow and initial pose patch.'
  apply patches/upgrade-v1.35-to-v1.36-maps-flow-initial-pose.sql
  apply patches/upgrade-v1.36-to-v1.37-map-version-models.sql
  apply patches/upgrade-v1.37-to-v1.38-initial-pose-timestamp.sql
  apply patches/upgrade-v1.38-to-v1.39-route-return-delete.sql
  apply patches/upgrade-v1.39-to-v1.40-last-saved-pose.sql
  apply patches/upgrade-v1.40-to-v1.41-route-test-continue.sql
  apply patches/upgrade-v1.41-to-v1.42-robot-config-version.sql
  apply patches/upgrade-v1.42-to-v1.43-map-model-z-offset.sql
  apply_runtime_grants
  exec /bin/bash /deployment/init-db.sh --check-only
fi
if [[ "$schema_version" == 1.34 ]]; then
  [[ "$bootstrap_hash" == "$v134_hash" || "$recognized_snapshot" == true ]] || {
    echo 'Schema version marker reports 1.34 but the snapshot marker is unknown or absent; refusing to complete grants.' >&2
    exit 1
  }
  structure=$(SchemaHash="$v143_hash" SchemaHashV142="$v142_hash" SchemaHashV141="$v141_hash" SchemaHashV140="$v140_hash" SchemaHashV139="$v139_hash" SchemaHashV138="$v138_hash" SchemaHashV137="$v137_hash" SchemaHashV136="$v136_hash" SchemaHashV135="$v135_hash" SchemaHashV134="$v134_hash" SchemaHashV133="$v133_hash" SchemaHashV132="$v132_hash" SchemaHashV131="$v131_hash" SchemaHashV130="$v130_hash" SchemaHashV129="$v129_hash" SchemaHashV128="$v128_hash" SchemaHashV127="$v127_hash" SchemaHashV126="$v126_hash" SchemaHashV125="$v125_hash" SchemaHashV124="$v124_hash" SchemaHashV123="$v123_hash" SchemaHashV122="$v122_hash" SchemaHashV121="$v121_hash" SchemaHashV120="$v120_hash" SchemaHashV119="$v119_hash" SchemaHashV118="$v118_hash" SchemaHashV117="$v117_hash" SchemaHashV116="$v116_hash" SchemaHashV115="$v115_hash" SchemaHashV114="$v114_hash" SchemaHashV113="$v113_hash" SchemaHashV112="$v112_hash" SchemaHashV111="$v111_hash" SchemaHashV110="$v110_hash" SchemaHashV19="$v19_hash" SchemaHashV18="$v18_hash" SchemaHashV17="$v17_hash" SchemaHashV16="$v16_hash" SchemaHashV15="$v15_hash" SchemaHashV14="$v14_hash" "${sql[@]}" -d SmartCampusTourV11 -h -1 -W \
    -i /database/smart-campus-tour-bootstrap-check.sql | tr -d '\r\n ') || structure=INCOMPLETE
  [[ "$structure" == UPGRADE_REQUIRED ]] || { echo 'Schema version marker reports 1.34 but the required structure is incomplete; refusing to complete grants.' >&2; exit 1; }
  echo 'Schema version marker reports 1.34 and the v1.34 structure is present; applying v1.35 map area restore version patch.'
  apply patches/upgrade-v1.34-to-v1.35-map-area-restore-version.sql
  apply patches/upgrade-v1.35-to-v1.36-maps-flow-initial-pose.sql
  apply patches/upgrade-v1.36-to-v1.37-map-version-models.sql
  apply patches/upgrade-v1.37-to-v1.38-initial-pose-timestamp.sql
  apply patches/upgrade-v1.38-to-v1.39-route-return-delete.sql
  apply patches/upgrade-v1.39-to-v1.40-last-saved-pose.sql
  apply patches/upgrade-v1.40-to-v1.41-route-test-continue.sql
  apply patches/upgrade-v1.41-to-v1.42-robot-config-version.sql
  apply patches/upgrade-v1.42-to-v1.43-map-model-z-offset.sql
  apply_runtime_grants
  exec /bin/bash /deployment/init-db.sh --check-only
fi
if [[ "$schema_version" == 1.33 ]]; then
  [[ "$bootstrap_hash" == "$v133_hash" || "$recognized_snapshot" == true ]] || {
    echo 'Schema version marker reports 1.33 but the snapshot marker is unknown or absent; refusing to complete grants.' >&2
    exit 1
  }
  structure=$(SchemaHash="$v143_hash" SchemaHashV142="$v142_hash" SchemaHashV141="$v141_hash" SchemaHashV140="$v140_hash" SchemaHashV139="$v139_hash" SchemaHashV138="$v138_hash" SchemaHashV137="$v137_hash" SchemaHashV136="$v136_hash" SchemaHashV135="$v135_hash" SchemaHashV134="$v134_hash" SchemaHashV133="$v133_hash" SchemaHashV132="$v132_hash" SchemaHashV131="$v131_hash" SchemaHashV130="$v130_hash" SchemaHashV129="$v129_hash" SchemaHashV128="$v128_hash" SchemaHashV127="$v127_hash" SchemaHashV126="$v126_hash" SchemaHashV125="$v125_hash" SchemaHashV124="$v124_hash" SchemaHashV123="$v123_hash" SchemaHashV122="$v122_hash" SchemaHashV121="$v121_hash" SchemaHashV120="$v120_hash" SchemaHashV119="$v119_hash" SchemaHashV118="$v118_hash" SchemaHashV117="$v117_hash" SchemaHashV116="$v116_hash" SchemaHashV115="$v115_hash" SchemaHashV114="$v114_hash" SchemaHashV113="$v113_hash" SchemaHashV112="$v112_hash" SchemaHashV111="$v111_hash" SchemaHashV110="$v110_hash" SchemaHashV19="$v19_hash" SchemaHashV18="$v18_hash" SchemaHashV17="$v17_hash" SchemaHashV16="$v16_hash" SchemaHashV15="$v15_hash" SchemaHashV14="$v14_hash" "${sql[@]}" -d SmartCampusTourV11 -h -1 -W \
    -i /database/smart-campus-tour-bootstrap-check.sql | tr -d '\r\n ') || structure=INCOMPLETE
  [[ "$structure" == UPGRADE_REQUIRED ]] || { echo 'Schema version marker reports 1.33 but the required structure is incomplete; refusing to complete grants.' >&2; exit 1; }
  echo 'Schema version marker reports 1.33 and the v1.33 structure is present; applying v1.34 route robot test patch.'
  apply patches/upgrade-v1.33-to-v1.34-route-robot-test.sql
  apply patches/upgrade-v1.34-to-v1.35-map-area-restore-version.sql
  apply patches/upgrade-v1.35-to-v1.36-maps-flow-initial-pose.sql
  apply patches/upgrade-v1.36-to-v1.37-map-version-models.sql
  apply patches/upgrade-v1.37-to-v1.38-initial-pose-timestamp.sql
  apply patches/upgrade-v1.38-to-v1.39-route-return-delete.sql
  apply patches/upgrade-v1.39-to-v1.40-last-saved-pose.sql
  apply patches/upgrade-v1.40-to-v1.41-route-test-continue.sql
  apply patches/upgrade-v1.41-to-v1.42-robot-config-version.sql
  apply patches/upgrade-v1.42-to-v1.43-map-model-z-offset.sql
  apply_runtime_grants
  exec /bin/bash /deployment/init-db.sh --check-only
fi
if [[ "$schema_version" == 1.32 ]]; then
  [[ "$bootstrap_hash" == "$v132_hash" || "$recognized_snapshot" == true ]] || {
    echo 'Schema version marker reports 1.32 but the snapshot marker is unknown or absent; refusing to complete grants.' >&2
    exit 1
  }
  structure=$(SchemaHash="$v143_hash" SchemaHashV142="$v142_hash" SchemaHashV141="$v141_hash" SchemaHashV140="$v140_hash" SchemaHashV139="$v139_hash" SchemaHashV138="$v138_hash" SchemaHashV137="$v137_hash" SchemaHashV136="$v136_hash" SchemaHashV135="$v135_hash" SchemaHashV134="$v134_hash" SchemaHashV133="$v133_hash" SchemaHashV132="$v132_hash" SchemaHashV131="$v131_hash" SchemaHashV130="$v130_hash" SchemaHashV129="$v129_hash" SchemaHashV128="$v128_hash" SchemaHashV127="$v127_hash" SchemaHashV126="$v126_hash" SchemaHashV125="$v125_hash" SchemaHashV124="$v124_hash" SchemaHashV123="$v123_hash" SchemaHashV122="$v122_hash" SchemaHashV121="$v121_hash" SchemaHashV120="$v120_hash" SchemaHashV119="$v119_hash" SchemaHashV118="$v118_hash" SchemaHashV117="$v117_hash" SchemaHashV116="$v116_hash" SchemaHashV115="$v115_hash" SchemaHashV114="$v114_hash" SchemaHashV113="$v113_hash" SchemaHashV112="$v112_hash" SchemaHashV111="$v111_hash" SchemaHashV110="$v110_hash" SchemaHashV19="$v19_hash" SchemaHashV18="$v18_hash" SchemaHashV17="$v17_hash" SchemaHashV16="$v16_hash" SchemaHashV15="$v15_hash" SchemaHashV14="$v14_hash" "${sql[@]}" -d SmartCampusTourV11 -h -1 -W \
    -i /database/smart-campus-tour-bootstrap-check.sql | tr -d '\r\n ') || structure=INCOMPLETE
  [[ "$structure" == UPGRADE_REQUIRED ]] || { echo 'Schema version marker reports 1.32 but the required structure is incomplete; refusing to complete grants.' >&2; exit 1; }
  echo 'Schema version marker reports 1.32 and the v1.32 structure is present; applying v1.33 robot bridge version patch.'
  apply patches/upgrade-v1.32-to-v1.33-bridge-version.sql
  apply patches/upgrade-v1.33-to-v1.34-route-robot-test.sql
  apply patches/upgrade-v1.34-to-v1.35-map-area-restore-version.sql
  apply patches/upgrade-v1.35-to-v1.36-maps-flow-initial-pose.sql
  apply patches/upgrade-v1.36-to-v1.37-map-version-models.sql
  apply patches/upgrade-v1.37-to-v1.38-initial-pose-timestamp.sql
  apply patches/upgrade-v1.38-to-v1.39-route-return-delete.sql
  apply patches/upgrade-v1.39-to-v1.40-last-saved-pose.sql
  apply patches/upgrade-v1.40-to-v1.41-route-test-continue.sql
  apply patches/upgrade-v1.41-to-v1.42-robot-config-version.sql
  apply patches/upgrade-v1.42-to-v1.43-map-model-z-offset.sql
  apply_runtime_grants
  exec /bin/bash /deployment/init-db.sh --check-only
fi
if [[ "$schema_version" == 1.31 ]]; then
  [[ "$bootstrap_hash" == "$v131_hash" || "$recognized_snapshot" == true ]] || {
    echo 'Schema version marker reports 1.31 but the snapshot marker is unknown or absent; refusing to complete grants.' >&2
    exit 1
  }
  structure=$(SchemaHash="$v143_hash" SchemaHashV142="$v142_hash" SchemaHashV141="$v141_hash" SchemaHashV140="$v140_hash" SchemaHashV139="$v139_hash" SchemaHashV138="$v138_hash" SchemaHashV137="$v137_hash" SchemaHashV136="$v136_hash" SchemaHashV135="$v135_hash" SchemaHashV134="$v134_hash" SchemaHashV133="$v133_hash" SchemaHashV132="$v132_hash" SchemaHashV131="$v131_hash" SchemaHashV130="$v130_hash" SchemaHashV129="$v129_hash" SchemaHashV128="$v128_hash" SchemaHashV127="$v127_hash" SchemaHashV126="$v126_hash" SchemaHashV125="$v125_hash" SchemaHashV124="$v124_hash" SchemaHashV123="$v123_hash" SchemaHashV122="$v122_hash" SchemaHashV121="$v121_hash" SchemaHashV120="$v120_hash" SchemaHashV119="$v119_hash" SchemaHashV118="$v118_hash" SchemaHashV117="$v117_hash" SchemaHashV116="$v116_hash" SchemaHashV115="$v115_hash" SchemaHashV114="$v114_hash" SchemaHashV113="$v113_hash" SchemaHashV112="$v112_hash" SchemaHashV111="$v111_hash" SchemaHashV110="$v110_hash" SchemaHashV19="$v19_hash" SchemaHashV18="$v18_hash" SchemaHashV17="$v17_hash" SchemaHashV16="$v16_hash" SchemaHashV15="$v15_hash" SchemaHashV14="$v14_hash" "${sql[@]}" -d SmartCampusTourV11 -h -1 -W \
    -i /database/smart-campus-tour-bootstrap-check.sql | tr -d '\r\n ') || structure=INCOMPLETE
  [[ "$structure" == UPGRADE_REQUIRED ]] || { echo 'Schema version marker reports 1.31 but the required structure is incomplete; refusing to complete grants.' >&2; exit 1; }
  echo 'Schema version marker reports 1.31 and the v1.31 structure is present; applying v1.32 nav and POI check patch.'
  apply patches/upgrade-v1.31-to-v1.32-nav-and-poi-check.sql
  apply patches/upgrade-v1.32-to-v1.33-bridge-version.sql
  apply patches/upgrade-v1.33-to-v1.34-route-robot-test.sql
  apply patches/upgrade-v1.34-to-v1.35-map-area-restore-version.sql
  apply patches/upgrade-v1.35-to-v1.36-maps-flow-initial-pose.sql
  apply patches/upgrade-v1.36-to-v1.37-map-version-models.sql
  apply patches/upgrade-v1.37-to-v1.38-initial-pose-timestamp.sql
  apply patches/upgrade-v1.38-to-v1.39-route-return-delete.sql
  apply patches/upgrade-v1.39-to-v1.40-last-saved-pose.sql
  apply patches/upgrade-v1.40-to-v1.41-route-test-continue.sql
  apply patches/upgrade-v1.41-to-v1.42-robot-config-version.sql
  apply patches/upgrade-v1.42-to-v1.43-map-model-z-offset.sql
  apply_runtime_grants
  exec /bin/bash /deployment/init-db.sh --check-only
fi
if [[ "$schema_version" == 1.30 ]]; then
  [[ "$bootstrap_hash" == "$v130_hash" || "$recognized_snapshot" == true ]] || {
    echo 'Schema version marker reports 1.30 but the snapshot marker is unknown or absent; refusing to complete grants.' >&2
    exit 1
  }
  structure=$(SchemaHash="$v143_hash" SchemaHashV142="$v142_hash" SchemaHashV141="$v141_hash" SchemaHashV140="$v140_hash" SchemaHashV139="$v139_hash" SchemaHashV138="$v138_hash" SchemaHashV137="$v137_hash" SchemaHashV136="$v136_hash" SchemaHashV135="$v135_hash" SchemaHashV134="$v134_hash" SchemaHashV133="$v133_hash" SchemaHashV132="$v132_hash" SchemaHashV131="$v131_hash" SchemaHashV130="$v130_hash" SchemaHashV129="$v129_hash" SchemaHashV128="$v128_hash" SchemaHashV127="$v127_hash" SchemaHashV126="$v126_hash" SchemaHashV125="$v125_hash" SchemaHashV124="$v124_hash" SchemaHashV123="$v123_hash" SchemaHashV122="$v122_hash" SchemaHashV121="$v121_hash" SchemaHashV120="$v120_hash" SchemaHashV119="$v119_hash" SchemaHashV118="$v118_hash" SchemaHashV117="$v117_hash" SchemaHashV116="$v116_hash" SchemaHashV115="$v115_hash" SchemaHashV114="$v114_hash" SchemaHashV113="$v113_hash" SchemaHashV112="$v112_hash" SchemaHashV111="$v111_hash" SchemaHashV110="$v110_hash" SchemaHashV19="$v19_hash" SchemaHashV18="$v18_hash" SchemaHashV17="$v17_hash" SchemaHashV16="$v16_hash" SchemaHashV15="$v15_hash" SchemaHashV14="$v14_hash" "${sql[@]}" -d SmartCampusTourV11 -h -1 -W \
    -i /database/smart-campus-tour-bootstrap-check.sql | tr -d '\r\n ') || structure=INCOMPLETE
  [[ "$structure" == UPGRADE_REQUIRED ]] || { echo 'Schema version marker reports 1.30 but the required structure is incomplete; refusing to complete grants.' >&2; exit 1; }
  echo 'Schema version marker reports 1.30 and the v1.30 structure is present; applying v1.31 mapping first preview patch.'
  apply patches/upgrade-v1.30-to-v1.31-mapping-first-preview.sql
  apply patches/upgrade-v1.31-to-v1.32-nav-and-poi-check.sql
  apply patches/upgrade-v1.32-to-v1.33-bridge-version.sql
  apply patches/upgrade-v1.33-to-v1.34-route-robot-test.sql
  apply patches/upgrade-v1.34-to-v1.35-map-area-restore-version.sql
  apply patches/upgrade-v1.35-to-v1.36-maps-flow-initial-pose.sql
  apply patches/upgrade-v1.36-to-v1.37-map-version-models.sql
  apply patches/upgrade-v1.37-to-v1.38-initial-pose-timestamp.sql
  apply patches/upgrade-v1.38-to-v1.39-route-return-delete.sql
  apply patches/upgrade-v1.39-to-v1.40-last-saved-pose.sql
  apply patches/upgrade-v1.40-to-v1.41-route-test-continue.sql
  apply patches/upgrade-v1.41-to-v1.42-robot-config-version.sql
  apply patches/upgrade-v1.42-to-v1.43-map-model-z-offset.sql
  apply_runtime_grants
  exec /bin/bash /deployment/init-db.sh --check-only
fi
if [[ "$schema_version" == 1.29 ]]; then
  [[ "$bootstrap_hash" == "$v129_hash" || "$recognized_snapshot" == true ]] || {
    echo 'Schema version marker reports 1.29 but the snapshot marker is unknown or absent; refusing to complete grants.' >&2
    exit 1
  }
  structure=$(SchemaHash="$v143_hash" SchemaHashV142="$v142_hash" SchemaHashV141="$v141_hash" SchemaHashV140="$v140_hash" SchemaHashV139="$v139_hash" SchemaHashV138="$v138_hash" SchemaHashV137="$v137_hash" SchemaHashV136="$v136_hash" SchemaHashV135="$v135_hash" SchemaHashV134="$v134_hash" SchemaHashV133="$v133_hash" SchemaHashV132="$v132_hash" SchemaHashV131="$v131_hash" SchemaHashV130="$v130_hash" SchemaHashV129="$v129_hash" SchemaHashV128="$v128_hash" SchemaHashV127="$v127_hash" SchemaHashV126="$v126_hash" SchemaHashV125="$v125_hash" SchemaHashV124="$v124_hash" SchemaHashV123="$v123_hash" SchemaHashV122="$v122_hash" SchemaHashV121="$v121_hash" SchemaHashV120="$v120_hash" SchemaHashV119="$v119_hash" SchemaHashV118="$v118_hash" SchemaHashV117="$v117_hash" SchemaHashV116="$v116_hash" SchemaHashV115="$v115_hash" SchemaHashV114="$v114_hash" SchemaHashV113="$v113_hash" SchemaHashV112="$v112_hash" SchemaHashV111="$v111_hash" SchemaHashV110="$v110_hash" SchemaHashV19="$v19_hash" SchemaHashV18="$v18_hash" SchemaHashV17="$v17_hash" SchemaHashV16="$v16_hash" SchemaHashV15="$v15_hash" SchemaHashV14="$v14_hash" "${sql[@]}" -d SmartCampusTourV11 -h -1 -W \
    -i /database/smart-campus-tour-bootstrap-check.sql | tr -d '\r\n ') || structure=INCOMPLETE
  [[ "$structure" == UPGRADE_REQUIRED ]] || { echo 'Schema version marker reports 1.29 but the required structure is incomplete; refusing to complete grants.' >&2; exit 1; }
  echo 'Schema version marker reports 1.29 and the v1.29 structure is present; applying v1.30 robot host identity patch.'
  apply patches/upgrade-v1.29-to-v1.30-robot-host-identity.sql
  apply patches/upgrade-v1.30-to-v1.31-mapping-first-preview.sql
  apply patches/upgrade-v1.31-to-v1.32-nav-and-poi-check.sql
  apply patches/upgrade-v1.32-to-v1.33-bridge-version.sql
  apply patches/upgrade-v1.33-to-v1.34-route-robot-test.sql
  apply patches/upgrade-v1.34-to-v1.35-map-area-restore-version.sql
  apply patches/upgrade-v1.35-to-v1.36-maps-flow-initial-pose.sql
  apply patches/upgrade-v1.36-to-v1.37-map-version-models.sql
  apply patches/upgrade-v1.37-to-v1.38-initial-pose-timestamp.sql
  apply patches/upgrade-v1.38-to-v1.39-route-return-delete.sql
  apply patches/upgrade-v1.39-to-v1.40-last-saved-pose.sql
  apply patches/upgrade-v1.40-to-v1.41-route-test-continue.sql
  apply patches/upgrade-v1.41-to-v1.42-robot-config-version.sql
  apply patches/upgrade-v1.42-to-v1.43-map-model-z-offset.sql
  apply_runtime_grants
  exec /bin/bash /deployment/init-db.sh --check-only
fi
if [[ "$schema_version" == 1.28 ]]; then
  [[ "$bootstrap_hash" == "$v128_hash" || "$recognized_snapshot" == true ]] || {
    echo 'Schema version marker reports 1.28 but the snapshot marker is unknown or absent; refusing to complete grants.' >&2
    exit 1
  }
  structure=$(SchemaHash="$v143_hash" SchemaHashV142="$v142_hash" SchemaHashV141="$v141_hash" SchemaHashV140="$v140_hash" SchemaHashV139="$v139_hash" SchemaHashV138="$v138_hash" SchemaHashV137="$v137_hash" SchemaHashV136="$v136_hash" SchemaHashV135="$v135_hash" SchemaHashV134="$v134_hash" SchemaHashV133="$v133_hash" SchemaHashV132="$v132_hash" SchemaHashV131="$v131_hash" SchemaHashV130="$v130_hash" SchemaHashV129="$v129_hash" SchemaHashV128="$v128_hash" SchemaHashV127="$v127_hash" SchemaHashV126="$v126_hash" SchemaHashV125="$v125_hash" SchemaHashV124="$v124_hash" SchemaHashV123="$v123_hash" SchemaHashV122="$v122_hash" SchemaHashV121="$v121_hash" SchemaHashV120="$v120_hash" SchemaHashV119="$v119_hash" SchemaHashV118="$v118_hash" SchemaHashV117="$v117_hash" SchemaHashV116="$v116_hash" SchemaHashV115="$v115_hash" SchemaHashV114="$v114_hash" SchemaHashV113="$v113_hash" SchemaHashV112="$v112_hash" SchemaHashV111="$v111_hash" SchemaHashV110="$v110_hash" SchemaHashV19="$v19_hash" SchemaHashV18="$v18_hash" SchemaHashV17="$v17_hash" SchemaHashV16="$v16_hash" SchemaHashV15="$v15_hash" SchemaHashV14="$v14_hash" "${sql[@]}" -d SmartCampusTourV11 -h -1 -W \
    -i /database/smart-campus-tour-bootstrap-check.sql | tr -d '\r\n ') || structure=INCOMPLETE
  [[ "$structure" == UPGRADE_REQUIRED ]] || { echo 'Schema version marker reports 1.28 but the required structure is incomplete; refusing to complete grants.' >&2; exit 1; }
  echo 'Schema version marker reports 1.28 and the v1.28 structure is present; applying v1.29 robot map scan patch.'
  apply patches/upgrade-v1.28-to-v1.29-robot-map-scan.sql
  apply patches/upgrade-v1.29-to-v1.30-robot-host-identity.sql
  apply patches/upgrade-v1.30-to-v1.31-mapping-first-preview.sql
  apply patches/upgrade-v1.31-to-v1.32-nav-and-poi-check.sql
  apply patches/upgrade-v1.32-to-v1.33-bridge-version.sql
  apply patches/upgrade-v1.33-to-v1.34-route-robot-test.sql
  apply patches/upgrade-v1.34-to-v1.35-map-area-restore-version.sql
  apply patches/upgrade-v1.35-to-v1.36-maps-flow-initial-pose.sql
  apply patches/upgrade-v1.36-to-v1.37-map-version-models.sql
  apply patches/upgrade-v1.37-to-v1.38-initial-pose-timestamp.sql
  apply patches/upgrade-v1.38-to-v1.39-route-return-delete.sql
  apply patches/upgrade-v1.39-to-v1.40-last-saved-pose.sql
  apply patches/upgrade-v1.40-to-v1.41-route-test-continue.sql
  apply patches/upgrade-v1.41-to-v1.42-robot-config-version.sql
  apply patches/upgrade-v1.42-to-v1.43-map-model-z-offset.sql
  apply_runtime_grants
  exec /bin/bash /deployment/init-db.sh --check-only
fi
if [[ "$schema_version" == 1.27 ]]; then
  [[ "$bootstrap_hash" == "$v127_hash" || "$recognized_snapshot" == true ]] || {
    echo 'Schema version marker reports 1.27 but the snapshot marker is unknown or absent; refusing to complete grants.' >&2
    exit 1
  }
  structure=$(SchemaHash="$v143_hash" SchemaHashV142="$v142_hash" SchemaHashV141="$v141_hash" SchemaHashV140="$v140_hash" SchemaHashV139="$v139_hash" SchemaHashV138="$v138_hash" SchemaHashV137="$v137_hash" SchemaHashV136="$v136_hash" SchemaHashV135="$v135_hash" SchemaHashV134="$v134_hash" SchemaHashV133="$v133_hash" SchemaHashV132="$v132_hash" SchemaHashV131="$v131_hash" SchemaHashV130="$v130_hash" SchemaHashV129="$v129_hash" SchemaHashV128="$v128_hash" SchemaHashV127="$v127_hash" SchemaHashV126="$v126_hash" SchemaHashV125="$v125_hash" SchemaHashV124="$v124_hash" SchemaHashV123="$v123_hash" SchemaHashV122="$v122_hash" SchemaHashV121="$v121_hash" SchemaHashV120="$v120_hash" SchemaHashV119="$v119_hash" SchemaHashV118="$v118_hash" SchemaHashV117="$v117_hash" SchemaHashV116="$v116_hash" SchemaHashV115="$v115_hash" SchemaHashV114="$v114_hash" SchemaHashV113="$v113_hash" SchemaHashV112="$v112_hash" SchemaHashV111="$v111_hash" SchemaHashV110="$v110_hash" SchemaHashV19="$v19_hash" SchemaHashV18="$v18_hash" SchemaHashV17="$v17_hash" SchemaHashV16="$v16_hash" SchemaHashV15="$v15_hash" SchemaHashV14="$v14_hash" "${sql[@]}" -d SmartCampusTourV11 -h -1 -W \
    -i /database/smart-campus-tour-bootstrap-check.sql | tr -d '\r\n ') || structure=INCOMPLETE
  [[ "$structure" == UPGRADE_REQUIRED ]] || { echo 'Schema version marker reports 1.27 but the required structure is incomplete; refusing to complete grants.' >&2; exit 1; }
  echo 'Schema version marker reports 1.27 and the v1.27 structure is present; applying v1.28 robot self-load map patch.'
  apply patches/upgrade-v1.27-to-v1.28-robot-self-load-map.sql
  apply patches/upgrade-v1.28-to-v1.29-robot-map-scan.sql
  apply patches/upgrade-v1.29-to-v1.30-robot-host-identity.sql
  apply patches/upgrade-v1.30-to-v1.31-mapping-first-preview.sql
  apply patches/upgrade-v1.31-to-v1.32-nav-and-poi-check.sql
  apply patches/upgrade-v1.32-to-v1.33-bridge-version.sql
  apply patches/upgrade-v1.33-to-v1.34-route-robot-test.sql
  apply patches/upgrade-v1.34-to-v1.35-map-area-restore-version.sql
  apply patches/upgrade-v1.35-to-v1.36-maps-flow-initial-pose.sql
  apply patches/upgrade-v1.36-to-v1.37-map-version-models.sql
  apply patches/upgrade-v1.37-to-v1.38-initial-pose-timestamp.sql
  apply patches/upgrade-v1.38-to-v1.39-route-return-delete.sql
  apply patches/upgrade-v1.39-to-v1.40-last-saved-pose.sql
  apply patches/upgrade-v1.40-to-v1.41-route-test-continue.sql
  apply patches/upgrade-v1.41-to-v1.42-robot-config-version.sql
  apply patches/upgrade-v1.42-to-v1.43-map-model-z-offset.sql
  apply_runtime_grants
  exec /bin/bash /deployment/init-db.sh --check-only
fi
if [[ "$schema_version" == 1.26 ]]; then
  [[ "$bootstrap_hash" == "$v126_hash" || "$recognized_snapshot" == true ]] || {
    echo 'Schema version marker reports 1.26 but the snapshot marker is unknown or absent; refusing to complete grants.' >&2
    exit 1
  }
  structure=$(SchemaHash="$v143_hash" SchemaHashV142="$v142_hash" SchemaHashV141="$v141_hash" SchemaHashV140="$v140_hash" SchemaHashV139="$v139_hash" SchemaHashV138="$v138_hash" SchemaHashV137="$v137_hash" SchemaHashV136="$v136_hash" SchemaHashV135="$v135_hash" SchemaHashV134="$v134_hash" SchemaHashV133="$v133_hash" SchemaHashV132="$v132_hash" SchemaHashV131="$v131_hash" SchemaHashV130="$v130_hash" SchemaHashV129="$v129_hash" SchemaHashV128="$v128_hash" SchemaHashV127="$v127_hash" SchemaHashV126="$v126_hash" SchemaHashV125="$v125_hash" SchemaHashV124="$v124_hash" SchemaHashV123="$v123_hash" SchemaHashV122="$v122_hash" SchemaHashV121="$v121_hash" SchemaHashV120="$v120_hash" SchemaHashV119="$v119_hash" SchemaHashV118="$v118_hash" SchemaHashV117="$v117_hash" SchemaHashV116="$v116_hash" SchemaHashV115="$v115_hash" SchemaHashV114="$v114_hash" SchemaHashV113="$v113_hash" SchemaHashV112="$v112_hash" SchemaHashV111="$v111_hash" SchemaHashV110="$v110_hash" SchemaHashV19="$v19_hash" SchemaHashV18="$v18_hash" SchemaHashV17="$v17_hash" SchemaHashV16="$v16_hash" SchemaHashV15="$v15_hash" SchemaHashV14="$v14_hash" "${sql[@]}" -d SmartCampusTourV11 -h -1 -W \
    -i /database/smart-campus-tour-bootstrap-check.sql | tr -d '\r\n ') || structure=INCOMPLETE
  [[ "$structure" == UPGRADE_REQUIRED ]] || { echo 'Schema version marker reports 1.26 but the required structure is incomplete; refusing to complete grants.' >&2; exit 1; }
  echo 'Schema version marker reports 1.26 and the v1.26 structure is present; applying v1.27 technical evidence photos patch.'
  apply patches/upgrade-v1.26-to-v1.27-technical-evidence-photos.sql
  apply patches/upgrade-v1.27-to-v1.28-robot-self-load-map.sql
  apply patches/upgrade-v1.28-to-v1.29-robot-map-scan.sql
  apply patches/upgrade-v1.29-to-v1.30-robot-host-identity.sql
  apply patches/upgrade-v1.30-to-v1.31-mapping-first-preview.sql
  apply patches/upgrade-v1.31-to-v1.32-nav-and-poi-check.sql
  apply patches/upgrade-v1.32-to-v1.33-bridge-version.sql
  apply patches/upgrade-v1.33-to-v1.34-route-robot-test.sql
  apply patches/upgrade-v1.34-to-v1.35-map-area-restore-version.sql
  apply patches/upgrade-v1.35-to-v1.36-maps-flow-initial-pose.sql
  apply patches/upgrade-v1.36-to-v1.37-map-version-models.sql
  apply patches/upgrade-v1.37-to-v1.38-initial-pose-timestamp.sql
  apply patches/upgrade-v1.38-to-v1.39-route-return-delete.sql
  apply patches/upgrade-v1.39-to-v1.40-last-saved-pose.sql
  apply patches/upgrade-v1.40-to-v1.41-route-test-continue.sql
  apply patches/upgrade-v1.41-to-v1.42-robot-config-version.sql
  apply patches/upgrade-v1.42-to-v1.43-map-model-z-offset.sql
  apply_runtime_grants
  exec /bin/bash /deployment/init-db.sh --check-only
fi
if [[ "$schema_version" == 1.25 ]]; then
  [[ "$bootstrap_hash" == "$v125_hash" || "$recognized_snapshot" == true ]] || {
    echo 'Schema version marker reports 1.25 but the snapshot marker is unknown or absent; refusing to complete grants.' >&2
    exit 1
  }
  structure=$(SchemaHash="$v143_hash" SchemaHashV142="$v142_hash" SchemaHashV141="$v141_hash" SchemaHashV140="$v140_hash" SchemaHashV139="$v139_hash" SchemaHashV138="$v138_hash" SchemaHashV137="$v137_hash" SchemaHashV136="$v136_hash" SchemaHashV135="$v135_hash" SchemaHashV134="$v134_hash" SchemaHashV133="$v133_hash" SchemaHashV132="$v132_hash" SchemaHashV131="$v131_hash" SchemaHashV130="$v130_hash" SchemaHashV129="$v129_hash" SchemaHashV128="$v128_hash" SchemaHashV127="$v127_hash" SchemaHashV126="$v126_hash" SchemaHashV125="$v125_hash" SchemaHashV124="$v124_hash" SchemaHashV123="$v123_hash" SchemaHashV122="$v122_hash" SchemaHashV121="$v121_hash" SchemaHashV120="$v120_hash" SchemaHashV119="$v119_hash" SchemaHashV118="$v118_hash" SchemaHashV117="$v117_hash" SchemaHashV116="$v116_hash" SchemaHashV115="$v115_hash" SchemaHashV114="$v114_hash" SchemaHashV113="$v113_hash" SchemaHashV112="$v112_hash" SchemaHashV111="$v111_hash" SchemaHashV110="$v110_hash" SchemaHashV19="$v19_hash" SchemaHashV18="$v18_hash" SchemaHashV17="$v17_hash" SchemaHashV16="$v16_hash" SchemaHashV15="$v15_hash" SchemaHashV14="$v14_hash" "${sql[@]}" -d SmartCampusTourV11 -h -1 -W \
    -i /database/smart-campus-tour-bootstrap-check.sql | tr -d '\r\n ') || structure=INCOMPLETE
  [[ "$structure" == UPGRADE_REQUIRED ]] || { echo 'Schema version marker reports 1.25 but the required structure is incomplete; refusing to complete grants.' >&2; exit 1; }
  echo 'Schema version marker reports 1.25 and the v1.25 structure is present; applying v1.26 Operator presence patch.'
  apply patches/upgrade-v1.25-to-v1.26-operator-presence.sql
  apply patches/upgrade-v1.26-to-v1.27-technical-evidence-photos.sql
  apply patches/upgrade-v1.27-to-v1.28-robot-self-load-map.sql
  apply patches/upgrade-v1.28-to-v1.29-robot-map-scan.sql
  apply patches/upgrade-v1.29-to-v1.30-robot-host-identity.sql
  apply patches/upgrade-v1.30-to-v1.31-mapping-first-preview.sql
  apply patches/upgrade-v1.31-to-v1.32-nav-and-poi-check.sql
  apply patches/upgrade-v1.32-to-v1.33-bridge-version.sql
  apply patches/upgrade-v1.33-to-v1.34-route-robot-test.sql
  apply patches/upgrade-v1.34-to-v1.35-map-area-restore-version.sql
  apply patches/upgrade-v1.35-to-v1.36-maps-flow-initial-pose.sql
  apply patches/upgrade-v1.36-to-v1.37-map-version-models.sql
  apply patches/upgrade-v1.37-to-v1.38-initial-pose-timestamp.sql
  apply patches/upgrade-v1.38-to-v1.39-route-return-delete.sql
  apply patches/upgrade-v1.39-to-v1.40-last-saved-pose.sql
  apply patches/upgrade-v1.40-to-v1.41-route-test-continue.sql
  apply patches/upgrade-v1.41-to-v1.42-robot-config-version.sql
  apply patches/upgrade-v1.42-to-v1.43-map-model-z-offset.sql
  apply_runtime_grants
  exec /bin/bash /deployment/init-db.sh --check-only
fi

if [[ "$schema_version" == 1.24 ]]; then
  [[ "$bootstrap_hash" == "$v124_hash" || "$recognized_snapshot" == true ]] || {
    echo 'Schema version marker reports 1.24 but the snapshot marker is unknown or absent; refusing to complete grants.' >&2
    exit 1
  }
  structure=$(SchemaHash="$v143_hash" SchemaHashV142="$v142_hash" SchemaHashV141="$v141_hash" SchemaHashV140="$v140_hash" SchemaHashV139="$v139_hash" SchemaHashV138="$v138_hash" SchemaHashV137="$v137_hash" SchemaHashV136="$v136_hash" SchemaHashV135="$v135_hash" SchemaHashV134="$v134_hash" SchemaHashV133="$v133_hash" SchemaHashV132="$v132_hash" SchemaHashV131="$v131_hash" SchemaHashV130="$v130_hash" SchemaHashV129="$v129_hash" SchemaHashV128="$v128_hash" SchemaHashV127="$v127_hash" SchemaHashV126="$v126_hash" SchemaHashV125="$v125_hash" SchemaHashV124="$v124_hash" SchemaHashV123="$v123_hash" SchemaHashV122="$v122_hash" SchemaHashV121="$v121_hash" SchemaHashV120="$v120_hash" SchemaHashV119="$v119_hash" SchemaHashV118="$v118_hash" SchemaHashV117="$v117_hash" SchemaHashV116="$v116_hash" SchemaHashV115="$v115_hash" SchemaHashV114="$v114_hash" SchemaHashV113="$v113_hash" SchemaHashV112="$v112_hash" SchemaHashV111="$v111_hash" SchemaHashV110="$v110_hash" SchemaHashV19="$v19_hash" SchemaHashV18="$v18_hash" SchemaHashV17="$v17_hash" SchemaHashV16="$v16_hash" SchemaHashV15="$v15_hash" SchemaHashV14="$v14_hash" "${sql[@]}" -d SmartCampusTourV11 -h -1 -W \
    -i /database/smart-campus-tour-bootstrap-check.sql | tr -d '\r\n ') || structure=INCOMPLETE
  [[ "$structure" == UPGRADE_REQUIRED ]] || { echo 'Schema version marker reports 1.24 but the required structure is incomplete; refusing to complete grants.' >&2; exit 1; }
  echo 'Schema version marker reports 1.24; applying the v1.24-to-v1.25 viewer vote patch.'
  apply patches/upgrade-v1.24-to-v1.25-viewer-vote.sql
  apply patches/upgrade-v1.25-to-v1.26-operator-presence.sql
  apply patches/upgrade-v1.26-to-v1.27-technical-evidence-photos.sql
  apply patches/upgrade-v1.27-to-v1.28-robot-self-load-map.sql
  apply patches/upgrade-v1.28-to-v1.29-robot-map-scan.sql
  apply patches/upgrade-v1.29-to-v1.30-robot-host-identity.sql
  apply patches/upgrade-v1.30-to-v1.31-mapping-first-preview.sql
  apply patches/upgrade-v1.31-to-v1.32-nav-and-poi-check.sql
  apply patches/upgrade-v1.32-to-v1.33-bridge-version.sql
  apply patches/upgrade-v1.33-to-v1.34-route-robot-test.sql
  apply patches/upgrade-v1.34-to-v1.35-map-area-restore-version.sql
  apply patches/upgrade-v1.35-to-v1.36-maps-flow-initial-pose.sql
  apply patches/upgrade-v1.36-to-v1.37-map-version-models.sql
  apply patches/upgrade-v1.37-to-v1.38-initial-pose-timestamp.sql
  apply patches/upgrade-v1.38-to-v1.39-route-return-delete.sql
  apply patches/upgrade-v1.39-to-v1.40-last-saved-pose.sql
  apply patches/upgrade-v1.40-to-v1.41-route-test-continue.sql
  apply patches/upgrade-v1.41-to-v1.42-robot-config-version.sql
  apply patches/upgrade-v1.42-to-v1.43-map-model-z-offset.sql
  apply_runtime_grants
  exec /bin/bash /deployment/init-db.sh --check-only
fi

if [[ "$schema_version" == 1.23 ]]; then
  [[ "$bootstrap_hash" == "$v123_hash" || "$recognized_snapshot" == true ]] || {
    echo 'Schema version marker reports 1.23 but the snapshot marker is unknown or absent; refusing to complete grants.' >&2
    exit 1
  }
  structure=$(SchemaHash="$v143_hash" SchemaHashV142="$v142_hash" SchemaHashV141="$v141_hash" SchemaHashV140="$v140_hash" SchemaHashV139="$v139_hash" SchemaHashV138="$v138_hash" SchemaHashV137="$v137_hash" SchemaHashV136="$v136_hash" SchemaHashV135="$v135_hash" SchemaHashV134="$v134_hash" SchemaHashV133="$v133_hash" SchemaHashV132="$v132_hash" SchemaHashV131="$v131_hash" SchemaHashV130="$v130_hash" SchemaHashV129="$v129_hash" SchemaHashV128="$v128_hash" SchemaHashV127="$v127_hash" SchemaHashV126="$v126_hash" SchemaHashV125="$v125_hash" SchemaHashV124="$v124_hash" SchemaHashV123="$v123_hash" SchemaHashV122="$v122_hash" SchemaHashV121="$v121_hash" SchemaHashV120="$v120_hash" SchemaHashV119="$v119_hash" SchemaHashV118="$v118_hash" SchemaHashV117="$v117_hash" SchemaHashV116="$v116_hash" SchemaHashV115="$v115_hash" SchemaHashV114="$v114_hash" SchemaHashV113="$v113_hash" SchemaHashV112="$v112_hash" SchemaHashV111="$v111_hash" SchemaHashV110="$v110_hash" SchemaHashV19="$v19_hash" SchemaHashV18="$v18_hash" SchemaHashV17="$v17_hash" SchemaHashV16="$v16_hash" SchemaHashV15="$v15_hash" SchemaHashV14="$v14_hash" "${sql[@]}" -d SmartCampusTourV11 -h -1 -W \
    -i /database/smart-campus-tour-bootstrap-check.sql | tr -d '\r\n ') || structure=INCOMPLETE
  [[ "$structure" == UPGRADE_REQUIRED ]] || { echo 'Schema version marker reports 1.23 but the required structure is incomplete; refusing to complete grants.' >&2; exit 1; }
  echo 'Schema version marker reports 1.23; applying the v1.23-to-v1.24 user avatar patch.'
  apply patches/upgrade-v1.23-to-v1.24-user-avatar.sql
  apply patches/upgrade-v1.24-to-v1.25-viewer-vote.sql
  apply patches/upgrade-v1.25-to-v1.26-operator-presence.sql
  apply patches/upgrade-v1.26-to-v1.27-technical-evidence-photos.sql
  apply patches/upgrade-v1.27-to-v1.28-robot-self-load-map.sql
  apply patches/upgrade-v1.28-to-v1.29-robot-map-scan.sql
  apply patches/upgrade-v1.29-to-v1.30-robot-host-identity.sql
  apply patches/upgrade-v1.30-to-v1.31-mapping-first-preview.sql
  apply patches/upgrade-v1.31-to-v1.32-nav-and-poi-check.sql
  apply patches/upgrade-v1.32-to-v1.33-bridge-version.sql
  apply patches/upgrade-v1.33-to-v1.34-route-robot-test.sql
  apply patches/upgrade-v1.34-to-v1.35-map-area-restore-version.sql
  apply patches/upgrade-v1.35-to-v1.36-maps-flow-initial-pose.sql
  apply patches/upgrade-v1.36-to-v1.37-map-version-models.sql
  apply patches/upgrade-v1.37-to-v1.38-initial-pose-timestamp.sql
  apply patches/upgrade-v1.38-to-v1.39-route-return-delete.sql
  apply patches/upgrade-v1.39-to-v1.40-last-saved-pose.sql
  apply patches/upgrade-v1.40-to-v1.41-route-test-continue.sql
  apply patches/upgrade-v1.41-to-v1.42-robot-config-version.sql
  apply patches/upgrade-v1.42-to-v1.43-map-model-z-offset.sql
  apply_runtime_grants
  exec /bin/bash /deployment/init-db.sh --check-only
fi

if [[ "$schema_version" == 1.22 ]]; then
  [[ "$bootstrap_hash" == "$v122_hash" || "$recognized_snapshot" == true ]] || {
    echo 'Schema version marker reports 1.22 but the snapshot marker is unknown or absent; refusing to complete grants.' >&2
    exit 1
  }
  structure=$(SchemaHash="$v143_hash" SchemaHashV142="$v142_hash" SchemaHashV141="$v141_hash" SchemaHashV140="$v140_hash" SchemaHashV139="$v139_hash" SchemaHashV138="$v138_hash" SchemaHashV137="$v137_hash" SchemaHashV136="$v136_hash" SchemaHashV135="$v135_hash" SchemaHashV134="$v134_hash" SchemaHashV133="$v133_hash" SchemaHashV132="$v132_hash" SchemaHashV131="$v131_hash" SchemaHashV130="$v130_hash" SchemaHashV129="$v129_hash" SchemaHashV128="$v128_hash" SchemaHashV127="$v127_hash" SchemaHashV126="$v126_hash" SchemaHashV125="$v125_hash" SchemaHashV124="$v124_hash" SchemaHashV123="$v123_hash" SchemaHashV122="$v122_hash" SchemaHashV121="$v121_hash" SchemaHashV120="$v120_hash" SchemaHashV119="$v119_hash" SchemaHashV118="$v118_hash" SchemaHashV117="$v117_hash" SchemaHashV116="$v116_hash" SchemaHashV115="$v115_hash" SchemaHashV114="$v114_hash" SchemaHashV113="$v113_hash" SchemaHashV112="$v112_hash" SchemaHashV111="$v111_hash" SchemaHashV110="$v110_hash" SchemaHashV19="$v19_hash" SchemaHashV18="$v18_hash" SchemaHashV17="$v17_hash" SchemaHashV16="$v16_hash" SchemaHashV15="$v15_hash" SchemaHashV14="$v14_hash" "${sql[@]}" -d SmartCampusTourV11 -h -1 -W \
    -i /database/smart-campus-tour-bootstrap-check.sql | tr -d '\r\n ') || structure=INCOMPLETE
  [[ "$structure" == UPGRADE_REQUIRED ]] || { echo 'Schema version marker reports 1.22 but the required structure is incomplete; refusing to complete grants.' >&2; exit 1; }
  echo 'Schema version marker reports 1.22; applying the v1.22-to-v1.23 POI retirement patch.'
  apply patches/upgrade-v1.22-to-v1.23-poi-retirement.sql
  apply patches/upgrade-v1.23-to-v1.24-user-avatar.sql
  apply patches/upgrade-v1.24-to-v1.25-viewer-vote.sql
  apply patches/upgrade-v1.25-to-v1.26-operator-presence.sql
  apply patches/upgrade-v1.26-to-v1.27-technical-evidence-photos.sql
  apply patches/upgrade-v1.27-to-v1.28-robot-self-load-map.sql
  apply patches/upgrade-v1.28-to-v1.29-robot-map-scan.sql
  apply patches/upgrade-v1.29-to-v1.30-robot-host-identity.sql
  apply patches/upgrade-v1.30-to-v1.31-mapping-first-preview.sql
  apply patches/upgrade-v1.31-to-v1.32-nav-and-poi-check.sql
  apply patches/upgrade-v1.32-to-v1.33-bridge-version.sql
  apply patches/upgrade-v1.33-to-v1.34-route-robot-test.sql
  apply patches/upgrade-v1.34-to-v1.35-map-area-restore-version.sql
  apply patches/upgrade-v1.35-to-v1.36-maps-flow-initial-pose.sql
  apply patches/upgrade-v1.36-to-v1.37-map-version-models.sql
  apply patches/upgrade-v1.37-to-v1.38-initial-pose-timestamp.sql
  apply patches/upgrade-v1.38-to-v1.39-route-return-delete.sql
  apply patches/upgrade-v1.39-to-v1.40-last-saved-pose.sql
  apply patches/upgrade-v1.40-to-v1.41-route-test-continue.sql
  apply patches/upgrade-v1.41-to-v1.42-robot-config-version.sql
  apply patches/upgrade-v1.42-to-v1.43-map-model-z-offset.sql
  apply_runtime_grants
  exec /bin/bash /deployment/init-db.sh --check-only
fi

if [[ "$schema_version" == 1.21 ]]; then
  [[ "$bootstrap_hash" == "$v121_hash" || "$recognized_snapshot" == true ]] || {
    echo 'Schema version marker reports 1.21 but the snapshot marker is unknown or absent; refusing to complete grants.' >&2
    exit 1
  }
  structure=$(SchemaHash="$v143_hash" SchemaHashV142="$v142_hash" SchemaHashV141="$v141_hash" SchemaHashV140="$v140_hash" SchemaHashV139="$v139_hash" SchemaHashV138="$v138_hash" SchemaHashV137="$v137_hash" SchemaHashV136="$v136_hash" SchemaHashV135="$v135_hash" SchemaHashV134="$v134_hash" SchemaHashV133="$v133_hash" SchemaHashV132="$v132_hash" SchemaHashV131="$v131_hash" SchemaHashV130="$v130_hash" SchemaHashV129="$v129_hash" SchemaHashV128="$v128_hash" SchemaHashV127="$v127_hash" SchemaHashV126="$v126_hash" SchemaHashV125="$v125_hash" SchemaHashV124="$v124_hash" SchemaHashV123="$v123_hash" SchemaHashV122="$v122_hash" SchemaHashV121="$v121_hash" SchemaHashV120="$v120_hash" SchemaHashV119="$v119_hash" SchemaHashV118="$v118_hash" SchemaHashV117="$v117_hash" SchemaHashV116="$v116_hash" SchemaHashV115="$v115_hash" SchemaHashV114="$v114_hash" SchemaHashV113="$v113_hash" SchemaHashV112="$v112_hash" SchemaHashV111="$v111_hash" SchemaHashV110="$v110_hash" SchemaHashV19="$v19_hash" SchemaHashV18="$v18_hash" SchemaHashV17="$v17_hash" SchemaHashV16="$v16_hash" SchemaHashV15="$v15_hash" SchemaHashV14="$v14_hash" "${sql[@]}" -d SmartCampusTourV11 -h -1 -W \
    -i /database/smart-campus-tour-bootstrap-check.sql | tr -d '\r\n ') || structure=INCOMPLETE
  [[ "$structure" == UPGRADE_REQUIRED ]] || { echo 'Schema version marker reports 1.21 but the required structure is incomplete; refusing to complete grants.' >&2; exit 1; }
  echo 'Schema version marker reports 1.21; applying the v1.21-to-v1.22 POI narration approval patch.'
  apply patches/upgrade-v1.21-to-v1.22-poi-narration-approval.sql
  apply patches/upgrade-v1.22-to-v1.23-poi-retirement.sql
  apply patches/upgrade-v1.23-to-v1.24-user-avatar.sql
  apply patches/upgrade-v1.24-to-v1.25-viewer-vote.sql
  apply patches/upgrade-v1.25-to-v1.26-operator-presence.sql
  apply patches/upgrade-v1.26-to-v1.27-technical-evidence-photos.sql
  apply patches/upgrade-v1.27-to-v1.28-robot-self-load-map.sql
  apply patches/upgrade-v1.28-to-v1.29-robot-map-scan.sql
  apply patches/upgrade-v1.29-to-v1.30-robot-host-identity.sql
  apply patches/upgrade-v1.30-to-v1.31-mapping-first-preview.sql
  apply patches/upgrade-v1.31-to-v1.32-nav-and-poi-check.sql
  apply patches/upgrade-v1.32-to-v1.33-bridge-version.sql
  apply patches/upgrade-v1.33-to-v1.34-route-robot-test.sql
  apply patches/upgrade-v1.34-to-v1.35-map-area-restore-version.sql
  apply patches/upgrade-v1.35-to-v1.36-maps-flow-initial-pose.sql
  apply patches/upgrade-v1.36-to-v1.37-map-version-models.sql
  apply patches/upgrade-v1.37-to-v1.38-initial-pose-timestamp.sql
  apply patches/upgrade-v1.38-to-v1.39-route-return-delete.sql
  apply patches/upgrade-v1.39-to-v1.40-last-saved-pose.sql
  apply patches/upgrade-v1.40-to-v1.41-route-test-continue.sql
  apply patches/upgrade-v1.41-to-v1.42-robot-config-version.sql
  apply patches/upgrade-v1.42-to-v1.43-map-model-z-offset.sql
  apply_runtime_grants
  exec /bin/bash /deployment/init-db.sh --check-only
fi

if [[ "$schema_version" == 1.20 ]]; then
  [[ "$bootstrap_hash" == "$v120_hash" || "$recognized_snapshot" == true ]] || {
    echo 'Schema version marker reports 1.20 but the snapshot marker is unknown or absent; refusing to complete grants.' >&2
    exit 1
  }
  structure=$(SchemaHash="$v143_hash" SchemaHashV142="$v142_hash" SchemaHashV141="$v141_hash" SchemaHashV140="$v140_hash" SchemaHashV139="$v139_hash" SchemaHashV138="$v138_hash" SchemaHashV137="$v137_hash" SchemaHashV136="$v136_hash" SchemaHashV135="$v135_hash" SchemaHashV134="$v134_hash" SchemaHashV133="$v133_hash" SchemaHashV132="$v132_hash" SchemaHashV131="$v131_hash" SchemaHashV130="$v130_hash" SchemaHashV129="$v129_hash" SchemaHashV128="$v128_hash" SchemaHashV127="$v127_hash" SchemaHashV126="$v126_hash" SchemaHashV125="$v125_hash" SchemaHashV124="$v124_hash" SchemaHashV123="$v123_hash" SchemaHashV122="$v122_hash" SchemaHashV121="$v121_hash" SchemaHashV120="$v120_hash" SchemaHashV119="$v119_hash" SchemaHashV118="$v118_hash" SchemaHashV117="$v117_hash" SchemaHashV116="$v116_hash" SchemaHashV115="$v115_hash" SchemaHashV114="$v114_hash" SchemaHashV113="$v113_hash" SchemaHashV112="$v112_hash" SchemaHashV111="$v111_hash" SchemaHashV110="$v110_hash" SchemaHashV19="$v19_hash" SchemaHashV18="$v18_hash" SchemaHashV17="$v17_hash" SchemaHashV16="$v16_hash" SchemaHashV15="$v15_hash" SchemaHashV14="$v14_hash" "${sql[@]}" -d SmartCampusTourV11 -h -1 -W \
    -i /database/smart-campus-tour-bootstrap-check.sql | tr -d '\r\n ') || structure=INCOMPLETE
  [[ "$structure" == UPGRADE_REQUIRED ]] || { echo 'Schema version marker reports 1.20 but the required structure is incomplete; refusing to complete grants.' >&2; exit 1; }
  echo 'Schema version marker reports 1.20; applying the v1.20-to-v1.21 map retirement patch.'
  apply patches/upgrade-v1.20-to-v1.21-map-retirement.sql
  apply patches/upgrade-v1.21-to-v1.22-poi-narration-approval.sql
  apply patches/upgrade-v1.22-to-v1.23-poi-retirement.sql
  apply patches/upgrade-v1.23-to-v1.24-user-avatar.sql
  apply patches/upgrade-v1.24-to-v1.25-viewer-vote.sql
  apply patches/upgrade-v1.25-to-v1.26-operator-presence.sql
  apply patches/upgrade-v1.26-to-v1.27-technical-evidence-photos.sql
  apply patches/upgrade-v1.27-to-v1.28-robot-self-load-map.sql
  apply patches/upgrade-v1.28-to-v1.29-robot-map-scan.sql
  apply patches/upgrade-v1.29-to-v1.30-robot-host-identity.sql
  apply patches/upgrade-v1.30-to-v1.31-mapping-first-preview.sql
  apply patches/upgrade-v1.31-to-v1.32-nav-and-poi-check.sql
  apply patches/upgrade-v1.32-to-v1.33-bridge-version.sql
  apply patches/upgrade-v1.33-to-v1.34-route-robot-test.sql
  apply patches/upgrade-v1.34-to-v1.35-map-area-restore-version.sql
  apply patches/upgrade-v1.35-to-v1.36-maps-flow-initial-pose.sql
  apply patches/upgrade-v1.36-to-v1.37-map-version-models.sql
  apply patches/upgrade-v1.37-to-v1.38-initial-pose-timestamp.sql
  apply patches/upgrade-v1.38-to-v1.39-route-return-delete.sql
  apply patches/upgrade-v1.39-to-v1.40-last-saved-pose.sql
  apply patches/upgrade-v1.40-to-v1.41-route-test-continue.sql
  apply patches/upgrade-v1.41-to-v1.42-robot-config-version.sql
  apply patches/upgrade-v1.42-to-v1.43-map-model-z-offset.sql
  apply_runtime_grants
  exec /bin/bash /deployment/init-db.sh --check-only
fi

if [[ "$schema_version" == 1.19 ]]; then
  [[ "$bootstrap_hash" == "$v119_hash" || "$recognized_snapshot" == true ]] || {
    echo 'Schema version marker reports 1.19 but the snapshot marker is unknown or absent; refusing to complete grants.' >&2
    exit 1
  }
  structure=$(SchemaHash="$v143_hash" SchemaHashV142="$v142_hash" SchemaHashV141="$v141_hash" SchemaHashV140="$v140_hash" SchemaHashV139="$v139_hash" SchemaHashV138="$v138_hash" SchemaHashV137="$v137_hash" SchemaHashV136="$v136_hash" SchemaHashV135="$v135_hash" SchemaHashV134="$v134_hash" SchemaHashV133="$v133_hash" SchemaHashV132="$v132_hash" SchemaHashV131="$v131_hash" SchemaHashV130="$v130_hash" SchemaHashV129="$v129_hash" SchemaHashV128="$v128_hash" SchemaHashV127="$v127_hash" SchemaHashV126="$v126_hash" SchemaHashV125="$v125_hash" SchemaHashV124="$v124_hash" SchemaHashV123="$v123_hash" SchemaHashV122="$v122_hash" SchemaHashV121="$v121_hash" SchemaHashV120="$v120_hash" SchemaHashV119="$v119_hash" SchemaHashV118="$v118_hash" SchemaHashV117="$v117_hash" SchemaHashV116="$v116_hash" SchemaHashV115="$v115_hash" SchemaHashV114="$v114_hash" SchemaHashV113="$v113_hash" SchemaHashV112="$v112_hash" SchemaHashV111="$v111_hash" SchemaHashV110="$v110_hash" SchemaHashV19="$v19_hash" SchemaHashV18="$v18_hash" SchemaHashV17="$v17_hash" SchemaHashV16="$v16_hash" SchemaHashV15="$v15_hash" SchemaHashV14="$v14_hash" "${sql[@]}" -d SmartCampusTourV11 -h -1 -W \
    -i /database/smart-campus-tour-bootstrap-check.sql | tr -d '\r\n ') || structure=INCOMPLETE
  [[ "$structure" == UPGRADE_REQUIRED ]] || { echo 'Schema version marker reports 1.19 but the required structure is incomplete; refusing to complete grants.' >&2; exit 1; }
  echo 'Schema version marker reports 1.19; applying the v1.19-to-v1.20 POI discard patch.'
  apply patches/upgrade-v1.19-to-v1.20-poi-discard.sql
  apply patches/upgrade-v1.20-to-v1.21-map-retirement.sql
  apply patches/upgrade-v1.21-to-v1.22-poi-narration-approval.sql
  apply patches/upgrade-v1.22-to-v1.23-poi-retirement.sql
  apply patches/upgrade-v1.23-to-v1.24-user-avatar.sql
  apply patches/upgrade-v1.24-to-v1.25-viewer-vote.sql
  apply patches/upgrade-v1.25-to-v1.26-operator-presence.sql
  apply patches/upgrade-v1.26-to-v1.27-technical-evidence-photos.sql
  apply patches/upgrade-v1.27-to-v1.28-robot-self-load-map.sql
  apply patches/upgrade-v1.28-to-v1.29-robot-map-scan.sql
  apply patches/upgrade-v1.29-to-v1.30-robot-host-identity.sql
  apply patches/upgrade-v1.30-to-v1.31-mapping-first-preview.sql
  apply patches/upgrade-v1.31-to-v1.32-nav-and-poi-check.sql
  apply patches/upgrade-v1.32-to-v1.33-bridge-version.sql
  apply patches/upgrade-v1.33-to-v1.34-route-robot-test.sql
  apply patches/upgrade-v1.34-to-v1.35-map-area-restore-version.sql
  apply patches/upgrade-v1.35-to-v1.36-maps-flow-initial-pose.sql
  apply patches/upgrade-v1.36-to-v1.37-map-version-models.sql
  apply patches/upgrade-v1.37-to-v1.38-initial-pose-timestamp.sql
  apply patches/upgrade-v1.38-to-v1.39-route-return-delete.sql
  apply patches/upgrade-v1.39-to-v1.40-last-saved-pose.sql
  apply patches/upgrade-v1.40-to-v1.41-route-test-continue.sql
  apply patches/upgrade-v1.41-to-v1.42-robot-config-version.sql
  apply patches/upgrade-v1.42-to-v1.43-map-model-z-offset.sql
  apply_runtime_grants
  exec /bin/bash /deployment/init-db.sh --check-only
fi

if [[ "$schema_version" == 1.18 ]]; then
  [[ "$bootstrap_hash" == "$v118_hash" || "$recognized_snapshot" == true ]] || {
    echo 'Schema version marker reports 1.18 but the snapshot marker is unknown or absent; refusing to complete grants.' >&2
    exit 1
  }
  structure=$(SchemaHash="$v143_hash" SchemaHashV142="$v142_hash" SchemaHashV141="$v141_hash" SchemaHashV140="$v140_hash" SchemaHashV139="$v139_hash" SchemaHashV138="$v138_hash" SchemaHashV137="$v137_hash" SchemaHashV136="$v136_hash" SchemaHashV135="$v135_hash" SchemaHashV134="$v134_hash" SchemaHashV133="$v133_hash" SchemaHashV132="$v132_hash" SchemaHashV131="$v131_hash" SchemaHashV130="$v130_hash" SchemaHashV129="$v129_hash" SchemaHashV128="$v128_hash" SchemaHashV127="$v127_hash" SchemaHashV126="$v126_hash" SchemaHashV125="$v125_hash" SchemaHashV124="$v124_hash" SchemaHashV123="$v123_hash" SchemaHashV122="$v122_hash" SchemaHashV121="$v121_hash" SchemaHashV120="$v120_hash" SchemaHashV119="$v119_hash" SchemaHashV118="$v118_hash" SchemaHashV117="$v117_hash" SchemaHashV116="$v116_hash" SchemaHashV115="$v115_hash" SchemaHashV114="$v114_hash" SchemaHashV113="$v113_hash" SchemaHashV112="$v112_hash" SchemaHashV111="$v111_hash" SchemaHashV110="$v110_hash" SchemaHashV19="$v19_hash" SchemaHashV18="$v18_hash" SchemaHashV17="$v17_hash" SchemaHashV16="$v16_hash" SchemaHashV15="$v15_hash" SchemaHashV14="$v14_hash" "${sql[@]}" -d SmartCampusTourV11 -h -1 -W \
    -i /database/smart-campus-tour-bootstrap-check.sql | tr -d '\r\n ') || structure=INCOMPLETE
  [[ "$structure" == UPGRADE_REQUIRED ]] || { echo 'Schema version marker reports 1.18 but the required structure is incomplete; refusing to complete grants.' >&2; exit 1; }
  echo 'Schema version marker reports 1.18; applying the v1.18-to-v1.19 short-notice Tour patch.'
  apply patches/upgrade-v1.18-to-v1.19-short-notice-tour.sql
  apply patches/upgrade-v1.19-to-v1.20-poi-discard.sql
  apply patches/upgrade-v1.20-to-v1.21-map-retirement.sql
  apply patches/upgrade-v1.21-to-v1.22-poi-narration-approval.sql
  apply patches/upgrade-v1.22-to-v1.23-poi-retirement.sql
  apply patches/upgrade-v1.23-to-v1.24-user-avatar.sql
  apply patches/upgrade-v1.24-to-v1.25-viewer-vote.sql
  apply patches/upgrade-v1.25-to-v1.26-operator-presence.sql
  apply patches/upgrade-v1.26-to-v1.27-technical-evidence-photos.sql
  apply patches/upgrade-v1.27-to-v1.28-robot-self-load-map.sql
  apply patches/upgrade-v1.28-to-v1.29-robot-map-scan.sql
  apply patches/upgrade-v1.29-to-v1.30-robot-host-identity.sql
  apply patches/upgrade-v1.30-to-v1.31-mapping-first-preview.sql
  apply patches/upgrade-v1.31-to-v1.32-nav-and-poi-check.sql
  apply patches/upgrade-v1.32-to-v1.33-bridge-version.sql
  apply patches/upgrade-v1.33-to-v1.34-route-robot-test.sql
  apply patches/upgrade-v1.34-to-v1.35-map-area-restore-version.sql
  apply patches/upgrade-v1.35-to-v1.36-maps-flow-initial-pose.sql
  apply patches/upgrade-v1.36-to-v1.37-map-version-models.sql
  apply patches/upgrade-v1.37-to-v1.38-initial-pose-timestamp.sql
  apply patches/upgrade-v1.38-to-v1.39-route-return-delete.sql
  apply patches/upgrade-v1.39-to-v1.40-last-saved-pose.sql
  apply patches/upgrade-v1.40-to-v1.41-route-test-continue.sql
  apply patches/upgrade-v1.41-to-v1.42-robot-config-version.sql
  apply patches/upgrade-v1.42-to-v1.43-map-model-z-offset.sql
  apply_runtime_grants
  exec /bin/bash /deployment/init-db.sh --check-only
fi

if [[ "$schema_version" == 1.17 ]]; then
  [[ "$bootstrap_hash" == "$v117_hash" || "$recognized_snapshot" == true ]] || {
    echo 'Schema version marker reports 1.17 but the snapshot marker is unknown or absent; refusing to complete grants.' >&2
    exit 1
  }
  structure=$(SchemaHash="$v143_hash" SchemaHashV142="$v142_hash" SchemaHashV141="$v141_hash" SchemaHashV140="$v140_hash" SchemaHashV139="$v139_hash" SchemaHashV138="$v138_hash" SchemaHashV137="$v137_hash" SchemaHashV136="$v136_hash" SchemaHashV135="$v135_hash" SchemaHashV134="$v134_hash" SchemaHashV133="$v133_hash" SchemaHashV132="$v132_hash" SchemaHashV131="$v131_hash" SchemaHashV130="$v130_hash" SchemaHashV129="$v129_hash" SchemaHashV128="$v128_hash" SchemaHashV127="$v127_hash" SchemaHashV126="$v126_hash" SchemaHashV125="$v125_hash" SchemaHashV124="$v124_hash" SchemaHashV123="$v123_hash" SchemaHashV122="$v122_hash" SchemaHashV121="$v121_hash" SchemaHashV120="$v120_hash" SchemaHashV119="$v119_hash" SchemaHashV118="$v118_hash" SchemaHashV117="$v117_hash" SchemaHashV116="$v116_hash" SchemaHashV115="$v115_hash" SchemaHashV114="$v114_hash" SchemaHashV113="$v113_hash" SchemaHashV112="$v112_hash" SchemaHashV111="$v111_hash" SchemaHashV110="$v110_hash" SchemaHashV19="$v19_hash" SchemaHashV18="$v18_hash" SchemaHashV17="$v17_hash" SchemaHashV16="$v16_hash" SchemaHashV15="$v15_hash" SchemaHashV14="$v14_hash" "${sql[@]}" -d SmartCampusTourV11 -h -1 -W \
    -i /database/smart-campus-tour-bootstrap-check.sql | tr -d '\r\n ') || structure=INCOMPLETE
  [[ "$structure" == UPGRADE_REQUIRED ]] || { echo 'Schema version marker reports 1.17 but the required structure is incomplete; refusing to complete grants.' >&2; exit 1; }
  echo 'Schema version marker reports 1.17; applying the v1.17-to-v1.18 capacity and expiry patch.'
  apply patches/upgrade-v1.17-to-v1.18-capacity-and-expiry.sql
  apply patches/upgrade-v1.18-to-v1.19-short-notice-tour.sql
  apply patches/upgrade-v1.19-to-v1.20-poi-discard.sql
  apply patches/upgrade-v1.20-to-v1.21-map-retirement.sql
  apply patches/upgrade-v1.21-to-v1.22-poi-narration-approval.sql
  apply patches/upgrade-v1.22-to-v1.23-poi-retirement.sql
  apply patches/upgrade-v1.23-to-v1.24-user-avatar.sql
  apply patches/upgrade-v1.24-to-v1.25-viewer-vote.sql
  apply patches/upgrade-v1.25-to-v1.26-operator-presence.sql
  apply patches/upgrade-v1.26-to-v1.27-technical-evidence-photos.sql
  apply patches/upgrade-v1.27-to-v1.28-robot-self-load-map.sql
  apply patches/upgrade-v1.28-to-v1.29-robot-map-scan.sql
  apply patches/upgrade-v1.29-to-v1.30-robot-host-identity.sql
  apply patches/upgrade-v1.30-to-v1.31-mapping-first-preview.sql
  apply patches/upgrade-v1.31-to-v1.32-nav-and-poi-check.sql
  apply patches/upgrade-v1.32-to-v1.33-bridge-version.sql
  apply patches/upgrade-v1.33-to-v1.34-route-robot-test.sql
  apply patches/upgrade-v1.34-to-v1.35-map-area-restore-version.sql
  apply patches/upgrade-v1.35-to-v1.36-maps-flow-initial-pose.sql
  apply patches/upgrade-v1.36-to-v1.37-map-version-models.sql
  apply patches/upgrade-v1.37-to-v1.38-initial-pose-timestamp.sql
  apply patches/upgrade-v1.38-to-v1.39-route-return-delete.sql
  apply patches/upgrade-v1.39-to-v1.40-last-saved-pose.sql
  apply patches/upgrade-v1.40-to-v1.41-route-test-continue.sql
  apply patches/upgrade-v1.41-to-v1.42-robot-config-version.sql
  apply patches/upgrade-v1.42-to-v1.43-map-model-z-offset.sql
  apply_runtime_grants
  exec /bin/bash /deployment/init-db.sh --check-only
fi

if [[ "$schema_version" == 1.16 ]]; then
  [[ "$bootstrap_hash" == "$v116_hash" || "$recognized_snapshot" == true ]] || {
    echo 'Schema version marker reports 1.16 but the snapshot marker is unknown or absent; refusing to complete grants.' >&2
    exit 1
  }
  structure=$(SchemaHash="$v143_hash" SchemaHashV142="$v142_hash" SchemaHashV141="$v141_hash" SchemaHashV140="$v140_hash" SchemaHashV139="$v139_hash" SchemaHashV138="$v138_hash" SchemaHashV137="$v137_hash" SchemaHashV136="$v136_hash" SchemaHashV135="$v135_hash" SchemaHashV134="$v134_hash" SchemaHashV133="$v133_hash" SchemaHashV132="$v132_hash" SchemaHashV131="$v131_hash" SchemaHashV130="$v130_hash" SchemaHashV129="$v129_hash" SchemaHashV128="$v128_hash" SchemaHashV127="$v127_hash" SchemaHashV126="$v126_hash" SchemaHashV125="$v125_hash" SchemaHashV124="$v124_hash" SchemaHashV123="$v123_hash" SchemaHashV122="$v122_hash" SchemaHashV121="$v121_hash" SchemaHashV120="$v120_hash" SchemaHashV119="$v119_hash" SchemaHashV118="$v118_hash" SchemaHashV117="$v117_hash" SchemaHashV116="$v116_hash" SchemaHashV115="$v115_hash" SchemaHashV114="$v114_hash" SchemaHashV113="$v113_hash" SchemaHashV112="$v112_hash" SchemaHashV111="$v111_hash" SchemaHashV110="$v110_hash" SchemaHashV19="$v19_hash" SchemaHashV18="$v18_hash" SchemaHashV17="$v17_hash" SchemaHashV16="$v16_hash" SchemaHashV15="$v15_hash" SchemaHashV14="$v14_hash" "${sql[@]}" -d SmartCampusTourV11 -h -1 -W \
    -i /database/smart-campus-tour-bootstrap-check.sql | tr -d '\r\n ') || structure=INCOMPLETE
  [[ "$structure" == UPGRADE_REQUIRED ]] || { echo 'Schema version marker reports 1.16 but the required structure is incomplete; refusing to complete grants.' >&2; exit 1; }
  echo 'Schema version marker reports 1.16; applying the v1.16-to-v1.17 system reservation release CHECK patch.'
  apply patches/upgrade-v1.16-to-v1.17-system-reservation-release.sql
  apply patches/upgrade-v1.17-to-v1.18-capacity-and-expiry.sql
  apply patches/upgrade-v1.18-to-v1.19-short-notice-tour.sql
  apply patches/upgrade-v1.19-to-v1.20-poi-discard.sql
  apply patches/upgrade-v1.20-to-v1.21-map-retirement.sql
  apply patches/upgrade-v1.21-to-v1.22-poi-narration-approval.sql
  apply patches/upgrade-v1.22-to-v1.23-poi-retirement.sql
  apply patches/upgrade-v1.23-to-v1.24-user-avatar.sql
  apply patches/upgrade-v1.24-to-v1.25-viewer-vote.sql
  apply patches/upgrade-v1.25-to-v1.26-operator-presence.sql
  apply patches/upgrade-v1.26-to-v1.27-technical-evidence-photos.sql
  apply patches/upgrade-v1.27-to-v1.28-robot-self-load-map.sql
  apply patches/upgrade-v1.28-to-v1.29-robot-map-scan.sql
  apply patches/upgrade-v1.29-to-v1.30-robot-host-identity.sql
  apply patches/upgrade-v1.30-to-v1.31-mapping-first-preview.sql
  apply patches/upgrade-v1.31-to-v1.32-nav-and-poi-check.sql
  apply patches/upgrade-v1.32-to-v1.33-bridge-version.sql
  apply patches/upgrade-v1.33-to-v1.34-route-robot-test.sql
  apply patches/upgrade-v1.34-to-v1.35-map-area-restore-version.sql
  apply patches/upgrade-v1.35-to-v1.36-maps-flow-initial-pose.sql
  apply patches/upgrade-v1.36-to-v1.37-map-version-models.sql
  apply patches/upgrade-v1.37-to-v1.38-initial-pose-timestamp.sql
  apply patches/upgrade-v1.38-to-v1.39-route-return-delete.sql
  apply patches/upgrade-v1.39-to-v1.40-last-saved-pose.sql
  apply patches/upgrade-v1.40-to-v1.41-route-test-continue.sql
  apply patches/upgrade-v1.41-to-v1.42-robot-config-version.sql
  apply patches/upgrade-v1.42-to-v1.43-map-model-z-offset.sql
  apply_runtime_grants
  exec /bin/bash /deployment/init-db.sh --check-only
fi

if [[ "$schema_version" == 1.15 ]]; then
  [[ "$bootstrap_hash" == "$v115_hash" || "$recognized_snapshot" == true ]] || {
    echo 'Schema version marker reports 1.15 but the snapshot marker is unknown or absent; refusing to complete grants.' >&2
    exit 1
  }
  structure=$(SchemaHash="$v143_hash" SchemaHashV142="$v142_hash" SchemaHashV141="$v141_hash" SchemaHashV140="$v140_hash" SchemaHashV139="$v139_hash" SchemaHashV138="$v138_hash" SchemaHashV137="$v137_hash" SchemaHashV136="$v136_hash" SchemaHashV135="$v135_hash" SchemaHashV134="$v134_hash" SchemaHashV133="$v133_hash" SchemaHashV132="$v132_hash" SchemaHashV131="$v131_hash" SchemaHashV130="$v130_hash" SchemaHashV129="$v129_hash" SchemaHashV128="$v128_hash" SchemaHashV127="$v127_hash" SchemaHashV126="$v126_hash" SchemaHashV125="$v125_hash" SchemaHashV124="$v124_hash" SchemaHashV123="$v123_hash" SchemaHashV122="$v122_hash" SchemaHashV121="$v121_hash" SchemaHashV120="$v120_hash" SchemaHashV119="$v119_hash" SchemaHashV118="$v118_hash" SchemaHashV117="$v117_hash" SchemaHashV116="$v116_hash" SchemaHashV115="$v115_hash" SchemaHashV114="$v114_hash" SchemaHashV113="$v113_hash" SchemaHashV112="$v112_hash" SchemaHashV111="$v111_hash" SchemaHashV110="$v110_hash" SchemaHashV19="$v19_hash" SchemaHashV18="$v18_hash" SchemaHashV17="$v17_hash" SchemaHashV16="$v16_hash" SchemaHashV15="$v15_hash" SchemaHashV14="$v14_hash" "${sql[@]}" -d SmartCampusTourV11 -h -1 -W \
    -i /database/smart-campus-tour-bootstrap-check.sql | tr -d '\r\n ') || structure=INCOMPLETE
  [[ "$structure" == UPGRADE_REQUIRED ]] || { echo 'Schema version marker reports 1.15 but the required structure is incomplete; refusing to complete grants.' >&2; exit 1; }
  echo 'Schema version marker reports 1.15; applying additive v1.15-to-v1.16 schedule blocks patch.'
  apply patches/upgrade-v1.15-to-v1.16-schedule-blocks.sql
  apply patches/upgrade-v1.16-to-v1.17-system-reservation-release.sql
  apply patches/upgrade-v1.17-to-v1.18-capacity-and-expiry.sql
  apply patches/upgrade-v1.18-to-v1.19-short-notice-tour.sql
  apply patches/upgrade-v1.19-to-v1.20-poi-discard.sql
  apply patches/upgrade-v1.20-to-v1.21-map-retirement.sql
  apply patches/upgrade-v1.21-to-v1.22-poi-narration-approval.sql
  apply patches/upgrade-v1.22-to-v1.23-poi-retirement.sql
  apply patches/upgrade-v1.23-to-v1.24-user-avatar.sql
  apply patches/upgrade-v1.24-to-v1.25-viewer-vote.sql
  apply patches/upgrade-v1.25-to-v1.26-operator-presence.sql
  apply patches/upgrade-v1.26-to-v1.27-technical-evidence-photos.sql
  apply patches/upgrade-v1.27-to-v1.28-robot-self-load-map.sql
  apply patches/upgrade-v1.28-to-v1.29-robot-map-scan.sql
  apply patches/upgrade-v1.29-to-v1.30-robot-host-identity.sql
  apply patches/upgrade-v1.30-to-v1.31-mapping-first-preview.sql
  apply patches/upgrade-v1.31-to-v1.32-nav-and-poi-check.sql
  apply patches/upgrade-v1.32-to-v1.33-bridge-version.sql
  apply patches/upgrade-v1.33-to-v1.34-route-robot-test.sql
  apply patches/upgrade-v1.34-to-v1.35-map-area-restore-version.sql
  apply patches/upgrade-v1.35-to-v1.36-maps-flow-initial-pose.sql
  apply patches/upgrade-v1.36-to-v1.37-map-version-models.sql
  apply patches/upgrade-v1.37-to-v1.38-initial-pose-timestamp.sql
  apply patches/upgrade-v1.38-to-v1.39-route-return-delete.sql
  apply patches/upgrade-v1.39-to-v1.40-last-saved-pose.sql
  apply patches/upgrade-v1.40-to-v1.41-route-test-continue.sql
  apply patches/upgrade-v1.41-to-v1.42-robot-config-version.sql
  apply patches/upgrade-v1.42-to-v1.43-map-model-z-offset.sql
  apply_runtime_grants
  exec /bin/bash /deployment/init-db.sh --check-only
fi

if [[ "$schema_version" == 1.14 ]]; then
  [[ "$bootstrap_hash" == "$v114_hash" || "$recognized_snapshot" == true ]] || {
    echo 'Schema version marker reports 1.14 but the snapshot marker is unknown or absent; refusing to complete grants.' >&2
    exit 1
  }
  structure=$(SchemaHash="$v143_hash" SchemaHashV142="$v142_hash" SchemaHashV141="$v141_hash" SchemaHashV140="$v140_hash" SchemaHashV139="$v139_hash" SchemaHashV138="$v138_hash" SchemaHashV137="$v137_hash" SchemaHashV136="$v136_hash" SchemaHashV135="$v135_hash" SchemaHashV134="$v134_hash" SchemaHashV133="$v133_hash" SchemaHashV132="$v132_hash" SchemaHashV131="$v131_hash" SchemaHashV130="$v130_hash" SchemaHashV129="$v129_hash" SchemaHashV128="$v128_hash" SchemaHashV127="$v127_hash" SchemaHashV126="$v126_hash" SchemaHashV125="$v125_hash" SchemaHashV124="$v124_hash" SchemaHashV123="$v123_hash" SchemaHashV122="$v122_hash" SchemaHashV121="$v121_hash" SchemaHashV120="$v120_hash" SchemaHashV119="$v119_hash" SchemaHashV118="$v118_hash" SchemaHashV117="$v117_hash" SchemaHashV116="$v116_hash" SchemaHashV115="$v115_hash" SchemaHashV114="$v114_hash" SchemaHashV113="$v113_hash" SchemaHashV112="$v112_hash" SchemaHashV111="$v111_hash" SchemaHashV110="$v110_hash" SchemaHashV19="$v19_hash" SchemaHashV18="$v18_hash" SchemaHashV17="$v17_hash" SchemaHashV16="$v16_hash" SchemaHashV15="$v15_hash" SchemaHashV14="$v14_hash" "${sql[@]}" -d SmartCampusTourV11 -h -1 -W \
    -i /database/smart-campus-tour-bootstrap-check.sql | tr -d '\r\n ') || structure=INCOMPLETE
  [[ "$structure" == UPGRADE_REQUIRED ]] || { echo 'Schema version marker reports 1.14 but the required structure is incomplete; refusing to complete grants.' >&2; exit 1; }
  echo 'Schema version marker reports 1.14; applying the terminal command outcome correction.'
  apply patches/upgrade-v1.14-to-v1.15-command-outcome.sql
  apply patches/upgrade-v1.15-to-v1.16-schedule-blocks.sql
  apply patches/upgrade-v1.16-to-v1.17-system-reservation-release.sql
  apply patches/upgrade-v1.17-to-v1.18-capacity-and-expiry.sql
  apply patches/upgrade-v1.18-to-v1.19-short-notice-tour.sql
  apply patches/upgrade-v1.19-to-v1.20-poi-discard.sql
  apply patches/upgrade-v1.20-to-v1.21-map-retirement.sql
  apply patches/upgrade-v1.21-to-v1.22-poi-narration-approval.sql
  apply patches/upgrade-v1.22-to-v1.23-poi-retirement.sql
  apply patches/upgrade-v1.23-to-v1.24-user-avatar.sql
  apply patches/upgrade-v1.24-to-v1.25-viewer-vote.sql
  apply patches/upgrade-v1.25-to-v1.26-operator-presence.sql
  apply patches/upgrade-v1.26-to-v1.27-technical-evidence-photos.sql
  apply patches/upgrade-v1.27-to-v1.28-robot-self-load-map.sql
  apply patches/upgrade-v1.28-to-v1.29-robot-map-scan.sql
  apply patches/upgrade-v1.29-to-v1.30-robot-host-identity.sql
  apply patches/upgrade-v1.30-to-v1.31-mapping-first-preview.sql
  apply patches/upgrade-v1.31-to-v1.32-nav-and-poi-check.sql
  apply patches/upgrade-v1.32-to-v1.33-bridge-version.sql
  apply patches/upgrade-v1.33-to-v1.34-route-robot-test.sql
  apply patches/upgrade-v1.34-to-v1.35-map-area-restore-version.sql
  apply patches/upgrade-v1.35-to-v1.36-maps-flow-initial-pose.sql
  apply patches/upgrade-v1.36-to-v1.37-map-version-models.sql
  apply patches/upgrade-v1.37-to-v1.38-initial-pose-timestamp.sql
  apply patches/upgrade-v1.38-to-v1.39-route-return-delete.sql
  apply patches/upgrade-v1.39-to-v1.40-last-saved-pose.sql
  apply patches/upgrade-v1.40-to-v1.41-route-test-continue.sql
  apply patches/upgrade-v1.41-to-v1.42-robot-config-version.sql
  apply patches/upgrade-v1.42-to-v1.43-map-model-z-offset.sql
  apply_runtime_grants
  exec /bin/bash /deployment/init-db.sh --check-only
fi

if [[ "$schema_version" == 1.13 ]]; then
  [[ "$bootstrap_hash" == "$v113_hash" || "$recognized_snapshot" == true ]] || {
    echo 'Schema version marker reports 1.13 but the snapshot marker is unknown or absent; refusing to complete grants.' >&2
    exit 1
  }
  structure=$(SchemaHash="$v143_hash" SchemaHashV142="$v142_hash" SchemaHashV141="$v141_hash" SchemaHashV140="$v140_hash" SchemaHashV139="$v139_hash" SchemaHashV138="$v138_hash" SchemaHashV137="$v137_hash" SchemaHashV136="$v136_hash" SchemaHashV135="$v135_hash" SchemaHashV134="$v134_hash" SchemaHashV133="$v133_hash" SchemaHashV132="$v132_hash" SchemaHashV131="$v131_hash" SchemaHashV130="$v130_hash" SchemaHashV129="$v129_hash" SchemaHashV128="$v128_hash" SchemaHashV127="$v127_hash" SchemaHashV126="$v126_hash" SchemaHashV125="$v125_hash" SchemaHashV124="$v124_hash" SchemaHashV123="$v123_hash" SchemaHashV122="$v122_hash" SchemaHashV121="$v121_hash" SchemaHashV120="$v120_hash" SchemaHashV119="$v119_hash" SchemaHashV118="$v118_hash" SchemaHashV117="$v117_hash" SchemaHashV116="$v116_hash" SchemaHashV115="$v115_hash" SchemaHashV114="$v114_hash" SchemaHashV113="$v113_hash" SchemaHashV112="$v112_hash" SchemaHashV111="$v111_hash" SchemaHashV110="$v110_hash" SchemaHashV19="$v19_hash" SchemaHashV18="$v18_hash" SchemaHashV17="$v17_hash" SchemaHashV16="$v16_hash" SchemaHashV15="$v15_hash" SchemaHashV14="$v14_hash" "${sql[@]}" -d SmartCampusTourV11 -h -1 -W \
    -i /database/smart-campus-tour-bootstrap-check.sql | tr -d '\r\n ') || structure=INCOMPLETE
  [[ "$structure" == UPGRADE_REQUIRED ]] || { echo 'Schema version marker reports 1.13 but the required structure is incomplete; refusing upgrade.' >&2; exit 1; }
  echo 'Schema version marker reports 1.13; applying additive v1.13-to-v1.14 robot commands patch.'
  apply patches/upgrade-v1.13-to-v1.14-robot-commands.sql
  apply patches/upgrade-v1.14-to-v1.15-command-outcome.sql
  apply patches/upgrade-v1.15-to-v1.16-schedule-blocks.sql
  apply patches/upgrade-v1.16-to-v1.17-system-reservation-release.sql
  apply patches/upgrade-v1.17-to-v1.18-capacity-and-expiry.sql
  apply patches/upgrade-v1.18-to-v1.19-short-notice-tour.sql
  apply patches/upgrade-v1.19-to-v1.20-poi-discard.sql
  apply patches/upgrade-v1.20-to-v1.21-map-retirement.sql
  apply patches/upgrade-v1.21-to-v1.22-poi-narration-approval.sql
  apply patches/upgrade-v1.22-to-v1.23-poi-retirement.sql
  apply patches/upgrade-v1.23-to-v1.24-user-avatar.sql
  apply patches/upgrade-v1.24-to-v1.25-viewer-vote.sql
  apply patches/upgrade-v1.25-to-v1.26-operator-presence.sql
  apply patches/upgrade-v1.26-to-v1.27-technical-evidence-photos.sql
  apply patches/upgrade-v1.27-to-v1.28-robot-self-load-map.sql
  apply patches/upgrade-v1.28-to-v1.29-robot-map-scan.sql
  apply patches/upgrade-v1.29-to-v1.30-robot-host-identity.sql
  apply patches/upgrade-v1.30-to-v1.31-mapping-first-preview.sql
  apply patches/upgrade-v1.31-to-v1.32-nav-and-poi-check.sql
  apply patches/upgrade-v1.32-to-v1.33-bridge-version.sql
  apply patches/upgrade-v1.33-to-v1.34-route-robot-test.sql
  apply patches/upgrade-v1.34-to-v1.35-map-area-restore-version.sql
  apply patches/upgrade-v1.35-to-v1.36-maps-flow-initial-pose.sql
  apply patches/upgrade-v1.36-to-v1.37-map-version-models.sql
  apply patches/upgrade-v1.37-to-v1.38-initial-pose-timestamp.sql
  apply patches/upgrade-v1.38-to-v1.39-route-return-delete.sql
  apply patches/upgrade-v1.39-to-v1.40-last-saved-pose.sql
  apply patches/upgrade-v1.40-to-v1.41-route-test-continue.sql
  apply patches/upgrade-v1.41-to-v1.42-robot-config-version.sql
  apply patches/upgrade-v1.42-to-v1.43-map-model-z-offset.sql
  apply_runtime_grants
  exec /bin/bash /deployment/init-db.sh --check-only
fi

if [[ "$schema_version" == 1.12 ]]; then
  [[ "$bootstrap_hash" == "$v112_hash" || "$recognized_snapshot" == true ]] || {
    echo 'Schema version marker reports 1.12 but the snapshot marker is unknown or absent; refusing to complete grants.' >&2
    exit 1
  }
  structure=$(SchemaHash="$v143_hash" SchemaHashV142="$v142_hash" SchemaHashV141="$v141_hash" SchemaHashV140="$v140_hash" SchemaHashV139="$v139_hash" SchemaHashV138="$v138_hash" SchemaHashV137="$v137_hash" SchemaHashV136="$v136_hash" SchemaHashV135="$v135_hash" SchemaHashV134="$v134_hash" SchemaHashV133="$v133_hash" SchemaHashV132="$v132_hash" SchemaHashV131="$v131_hash" SchemaHashV130="$v130_hash" SchemaHashV129="$v129_hash" SchemaHashV128="$v128_hash" SchemaHashV127="$v127_hash" SchemaHashV126="$v126_hash" SchemaHashV125="$v125_hash" SchemaHashV124="$v124_hash" SchemaHashV123="$v123_hash" SchemaHashV122="$v122_hash" SchemaHashV121="$v121_hash" SchemaHashV120="$v120_hash" SchemaHashV119="$v119_hash" SchemaHashV118="$v118_hash" SchemaHashV117="$v117_hash" SchemaHashV116="$v116_hash" SchemaHashV115="$v115_hash" SchemaHashV114="$v114_hash" SchemaHashV113="$v113_hash" SchemaHashV112="$v112_hash" SchemaHashV111="$v111_hash" SchemaHashV110="$v110_hash" SchemaHashV19="$v19_hash" SchemaHashV18="$v18_hash" SchemaHashV17="$v17_hash" SchemaHashV16="$v16_hash" SchemaHashV15="$v15_hash" SchemaHashV14="$v14_hash" "${sql[@]}" -d SmartCampusTourV11 -h -1 -W \
    -i /database/smart-campus-tour-bootstrap-check.sql | tr -d '\r\n ') || structure=INCOMPLETE
  [[ "$structure" == UPGRADE_REQUIRED ]] || { echo 'Schema version marker reports 1.12 but the required structure is incomplete; refusing upgrade.' >&2; exit 1; }
  echo 'Schema version marker reports 1.12; applying additive v1.12-to-v1.13 map package uniqueness patch.'
  apply patches/upgrade-v1.12-to-v1.13-map-package-uniqueness.sql
  apply patches/upgrade-v1.13-to-v1.14-robot-commands.sql
  apply patches/upgrade-v1.14-to-v1.15-command-outcome.sql
  apply patches/upgrade-v1.15-to-v1.16-schedule-blocks.sql
  apply patches/upgrade-v1.16-to-v1.17-system-reservation-release.sql
  apply patches/upgrade-v1.17-to-v1.18-capacity-and-expiry.sql
  apply patches/upgrade-v1.18-to-v1.19-short-notice-tour.sql
  apply patches/upgrade-v1.19-to-v1.20-poi-discard.sql
  apply patches/upgrade-v1.20-to-v1.21-map-retirement.sql
  apply patches/upgrade-v1.21-to-v1.22-poi-narration-approval.sql
  apply patches/upgrade-v1.22-to-v1.23-poi-retirement.sql
  apply patches/upgrade-v1.23-to-v1.24-user-avatar.sql
  apply patches/upgrade-v1.24-to-v1.25-viewer-vote.sql
  apply patches/upgrade-v1.25-to-v1.26-operator-presence.sql
  apply patches/upgrade-v1.26-to-v1.27-technical-evidence-photos.sql
  apply patches/upgrade-v1.27-to-v1.28-robot-self-load-map.sql
  apply patches/upgrade-v1.28-to-v1.29-robot-map-scan.sql
  apply patches/upgrade-v1.29-to-v1.30-robot-host-identity.sql
  apply patches/upgrade-v1.30-to-v1.31-mapping-first-preview.sql
  apply patches/upgrade-v1.31-to-v1.32-nav-and-poi-check.sql
  apply patches/upgrade-v1.32-to-v1.33-bridge-version.sql
  apply patches/upgrade-v1.33-to-v1.34-route-robot-test.sql
  apply patches/upgrade-v1.34-to-v1.35-map-area-restore-version.sql
  apply patches/upgrade-v1.35-to-v1.36-maps-flow-initial-pose.sql
  apply patches/upgrade-v1.36-to-v1.37-map-version-models.sql
  apply patches/upgrade-v1.37-to-v1.38-initial-pose-timestamp.sql
  apply patches/upgrade-v1.38-to-v1.39-route-return-delete.sql
  apply patches/upgrade-v1.39-to-v1.40-last-saved-pose.sql
  apply patches/upgrade-v1.40-to-v1.41-route-test-continue.sql
  apply patches/upgrade-v1.41-to-v1.42-robot-config-version.sql
  apply patches/upgrade-v1.42-to-v1.43-map-model-z-offset.sql
  apply_runtime_grants
  exec /bin/bash /deployment/init-db.sh --check-only
fi

if [[ "$schema_version" == 1.11 ]]; then
  [[ "$bootstrap_hash" == "$v111_hash" || "$recognized_snapshot" == true ]] || {
    echo 'Schema version marker reports 1.11 but the snapshot marker is unknown or absent; refusing to complete grants.' >&2
    exit 1
  }
  structure=$(SchemaHash="$v143_hash" SchemaHashV142="$v142_hash" SchemaHashV141="$v141_hash" SchemaHashV140="$v140_hash" SchemaHashV139="$v139_hash" SchemaHashV138="$v138_hash" SchemaHashV137="$v137_hash" SchemaHashV136="$v136_hash" SchemaHashV135="$v135_hash" SchemaHashV134="$v134_hash" SchemaHashV133="$v133_hash" SchemaHashV132="$v132_hash" SchemaHashV131="$v131_hash" SchemaHashV130="$v130_hash" SchemaHashV129="$v129_hash" SchemaHashV128="$v128_hash" SchemaHashV127="$v127_hash" SchemaHashV126="$v126_hash" SchemaHashV125="$v125_hash" SchemaHashV124="$v124_hash" SchemaHashV123="$v123_hash" SchemaHashV122="$v122_hash" SchemaHashV121="$v121_hash" SchemaHashV120="$v120_hash" SchemaHashV119="$v119_hash" SchemaHashV118="$v118_hash" SchemaHashV117="$v117_hash" SchemaHashV116="$v116_hash" SchemaHashV115="$v115_hash" SchemaHashV114="$v114_hash" SchemaHashV113="$v113_hash" SchemaHashV112="$v112_hash" SchemaHashV111="$v111_hash" SchemaHashV110="$v110_hash" SchemaHashV19="$v19_hash" SchemaHashV18="$v18_hash" SchemaHashV17="$v17_hash" SchemaHashV16="$v16_hash" SchemaHashV15="$v15_hash" SchemaHashV14="$v14_hash" "${sql[@]}" -d SmartCampusTourV11 -h -1 -W \
    -i /database/smart-campus-tour-bootstrap-check.sql | tr -d '\r\n ') || structure=INCOMPLETE
  [[ "$structure" == UPGRADE_REQUIRED ]] || { echo 'Schema version marker reports 1.11 but the required structure is incomplete; refusing upgrade.' >&2; exit 1; }
  echo 'Schema version marker reports 1.11; applying additive v1.11-to-v1.12 robot lifecycle patch.'
  apply patches/upgrade-v1.11-to-v1.12-robot-lifecycle.sql
  apply patches/upgrade-v1.12-to-v1.13-map-package-uniqueness.sql
  apply patches/upgrade-v1.13-to-v1.14-robot-commands.sql
  apply patches/upgrade-v1.14-to-v1.15-command-outcome.sql
  apply patches/upgrade-v1.15-to-v1.16-schedule-blocks.sql
  apply patches/upgrade-v1.16-to-v1.17-system-reservation-release.sql
  apply patches/upgrade-v1.17-to-v1.18-capacity-and-expiry.sql
  apply patches/upgrade-v1.18-to-v1.19-short-notice-tour.sql
  apply patches/upgrade-v1.19-to-v1.20-poi-discard.sql
  apply patches/upgrade-v1.20-to-v1.21-map-retirement.sql
  apply patches/upgrade-v1.21-to-v1.22-poi-narration-approval.sql
  apply patches/upgrade-v1.22-to-v1.23-poi-retirement.sql
  apply patches/upgrade-v1.23-to-v1.24-user-avatar.sql
  apply patches/upgrade-v1.24-to-v1.25-viewer-vote.sql
  apply patches/upgrade-v1.25-to-v1.26-operator-presence.sql
  apply patches/upgrade-v1.26-to-v1.27-technical-evidence-photos.sql
  apply patches/upgrade-v1.27-to-v1.28-robot-self-load-map.sql
  apply patches/upgrade-v1.28-to-v1.29-robot-map-scan.sql
  apply patches/upgrade-v1.29-to-v1.30-robot-host-identity.sql
  apply patches/upgrade-v1.30-to-v1.31-mapping-first-preview.sql
  apply patches/upgrade-v1.31-to-v1.32-nav-and-poi-check.sql
  apply patches/upgrade-v1.32-to-v1.33-bridge-version.sql
  apply patches/upgrade-v1.33-to-v1.34-route-robot-test.sql
  apply patches/upgrade-v1.34-to-v1.35-map-area-restore-version.sql
  apply patches/upgrade-v1.35-to-v1.36-maps-flow-initial-pose.sql
  apply patches/upgrade-v1.36-to-v1.37-map-version-models.sql
  apply patches/upgrade-v1.37-to-v1.38-initial-pose-timestamp.sql
  apply patches/upgrade-v1.38-to-v1.39-route-return-delete.sql
  apply patches/upgrade-v1.39-to-v1.40-last-saved-pose.sql
  apply patches/upgrade-v1.40-to-v1.41-route-test-continue.sql
  apply patches/upgrade-v1.41-to-v1.42-robot-config-version.sql
  apply patches/upgrade-v1.42-to-v1.43-map-model-z-offset.sql
  apply_runtime_grants
  exec /bin/bash /deployment/init-db.sh --check-only
fi

if [[ "$schema_version" == 1.10 ]]; then
  [[ "$bootstrap_hash" == "$v110_hash" || "$recognized_snapshot" == true ]] || {
    echo 'Schema version marker reports 1.10 but the snapshot marker is unknown or absent; refusing to complete grants.' >&2
    exit 1
  }
  structure=$(SchemaHash="$v143_hash" SchemaHashV142="$v142_hash" SchemaHashV141="$v141_hash" SchemaHashV140="$v140_hash" SchemaHashV139="$v139_hash" SchemaHashV138="$v138_hash" SchemaHashV137="$v137_hash" SchemaHashV136="$v136_hash" SchemaHashV135="$v135_hash" SchemaHashV134="$v134_hash" SchemaHashV133="$v133_hash" SchemaHashV132="$v132_hash" SchemaHashV131="$v131_hash" SchemaHashV130="$v130_hash" SchemaHashV129="$v129_hash" SchemaHashV128="$v128_hash" SchemaHashV127="$v127_hash" SchemaHashV126="$v126_hash" SchemaHashV125="$v125_hash" SchemaHashV124="$v124_hash" SchemaHashV123="$v123_hash" SchemaHashV122="$v122_hash" SchemaHashV121="$v121_hash" SchemaHashV120="$v120_hash" SchemaHashV119="$v119_hash" SchemaHashV118="$v118_hash" SchemaHashV117="$v117_hash" SchemaHashV116="$v116_hash" SchemaHashV115="$v115_hash" SchemaHashV114="$v114_hash" SchemaHashV113="$v113_hash" SchemaHashV112="$v112_hash" SchemaHashV111="$v111_hash" SchemaHashV110="$v110_hash" SchemaHashV19="$v19_hash" SchemaHashV18="$v18_hash" SchemaHashV17="$v17_hash" SchemaHashV16="$v16_hash" SchemaHashV15="$v15_hash" SchemaHashV14="$v14_hash" "${sql[@]}" -d SmartCampusTourV11 -h -1 -W \
    -i /database/smart-campus-tour-bootstrap-check.sql | tr -d '\r\n ') || structure=INCOMPLETE
  [[ "$structure" == UPGRADE_REQUIRED ]] || { echo 'Schema version marker reports 1.10 but the required structure is incomplete; refusing upgrade.' >&2; exit 1; }
  echo 'Schema version marker reports 1.10; applying additive v1.10-to-v1.11 POI pose-import patch.'
  apply patches/upgrade-v1.10-to-v1.11-poi-pose-import.sql
  apply patches/upgrade-v1.11-to-v1.12-robot-lifecycle.sql
  apply patches/upgrade-v1.12-to-v1.13-map-package-uniqueness.sql
  apply patches/upgrade-v1.13-to-v1.14-robot-commands.sql
  apply patches/upgrade-v1.14-to-v1.15-command-outcome.sql
  apply patches/upgrade-v1.15-to-v1.16-schedule-blocks.sql
  apply patches/upgrade-v1.16-to-v1.17-system-reservation-release.sql
  apply patches/upgrade-v1.17-to-v1.18-capacity-and-expiry.sql
  apply patches/upgrade-v1.18-to-v1.19-short-notice-tour.sql
  apply patches/upgrade-v1.19-to-v1.20-poi-discard.sql
  apply patches/upgrade-v1.20-to-v1.21-map-retirement.sql
  apply patches/upgrade-v1.21-to-v1.22-poi-narration-approval.sql
  apply patches/upgrade-v1.22-to-v1.23-poi-retirement.sql
  apply patches/upgrade-v1.23-to-v1.24-user-avatar.sql
  apply patches/upgrade-v1.24-to-v1.25-viewer-vote.sql
  apply patches/upgrade-v1.25-to-v1.26-operator-presence.sql
  apply patches/upgrade-v1.26-to-v1.27-technical-evidence-photos.sql
  apply patches/upgrade-v1.27-to-v1.28-robot-self-load-map.sql
  apply patches/upgrade-v1.28-to-v1.29-robot-map-scan.sql
  apply patches/upgrade-v1.29-to-v1.30-robot-host-identity.sql
  apply patches/upgrade-v1.30-to-v1.31-mapping-first-preview.sql
  apply patches/upgrade-v1.31-to-v1.32-nav-and-poi-check.sql
  apply patches/upgrade-v1.32-to-v1.33-bridge-version.sql
  apply patches/upgrade-v1.33-to-v1.34-route-robot-test.sql
  apply patches/upgrade-v1.34-to-v1.35-map-area-restore-version.sql
  apply patches/upgrade-v1.35-to-v1.36-maps-flow-initial-pose.sql
  apply patches/upgrade-v1.36-to-v1.37-map-version-models.sql
  apply patches/upgrade-v1.37-to-v1.38-initial-pose-timestamp.sql
  apply patches/upgrade-v1.38-to-v1.39-route-return-delete.sql
  apply patches/upgrade-v1.39-to-v1.40-last-saved-pose.sql
  apply patches/upgrade-v1.40-to-v1.41-route-test-continue.sql
  apply patches/upgrade-v1.41-to-v1.42-robot-config-version.sql
  apply patches/upgrade-v1.42-to-v1.43-map-model-z-offset.sql
  apply_runtime_grants
  exec /bin/bash /deployment/init-db.sh --check-only
fi

if [[ "$schema_version" == 1.9 ]]; then
  [[ "$bootstrap_hash" == "$v19_hash" || "$recognized_snapshot" == true ]] || {
    echo 'Schema version marker reports 1.9 but the snapshot marker is unknown or absent; refusing to complete grants.' >&2
    exit 1
  }
  structure=$(SchemaHash="$v143_hash" SchemaHashV142="$v142_hash" SchemaHashV141="$v141_hash" SchemaHashV140="$v140_hash" SchemaHashV139="$v139_hash" SchemaHashV138="$v138_hash" SchemaHashV137="$v137_hash" SchemaHashV136="$v136_hash" SchemaHashV135="$v135_hash" SchemaHashV134="$v134_hash" SchemaHashV133="$v133_hash" SchemaHashV132="$v132_hash" SchemaHashV131="$v131_hash" SchemaHashV130="$v130_hash" SchemaHashV129="$v129_hash" SchemaHashV128="$v128_hash" SchemaHashV127="$v127_hash" SchemaHashV126="$v126_hash" SchemaHashV125="$v125_hash" SchemaHashV124="$v124_hash" SchemaHashV123="$v123_hash" SchemaHashV122="$v122_hash" SchemaHashV121="$v121_hash" SchemaHashV120="$v120_hash" SchemaHashV119="$v119_hash" SchemaHashV118="$v118_hash" SchemaHashV117="$v117_hash" SchemaHashV116="$v116_hash" SchemaHashV115="$v115_hash" SchemaHashV114="$v114_hash" SchemaHashV113="$v113_hash" SchemaHashV112="$v112_hash" SchemaHashV111="$v111_hash" SchemaHashV110="$v110_hash" SchemaHashV19="$v19_hash" SchemaHashV18="$v18_hash" SchemaHashV17="$v17_hash" SchemaHashV16="$v16_hash" SchemaHashV15="$v15_hash" SchemaHashV14="$v14_hash" "${sql[@]}" -d SmartCampusTourV11 -h -1 -W \
    -i /database/smart-campus-tour-bootstrap-check.sql | tr -d '\r\n ') || structure=INCOMPLETE
  [[ "$structure" == UPGRADE_REQUIRED ]] || { echo 'Schema version marker reports 1.9 but the required structure is incomplete; refusing upgrade.' >&2; exit 1; }
  echo 'Schema version marker reports 1.9; applying additive v1.9-to-v1.10 Tour scheduling patch.'
  apply patches/upgrade-v1.9-to-v1.10-tour-scheduling.sql
  apply patches/upgrade-v1.10-to-v1.11-poi-pose-import.sql
  apply patches/upgrade-v1.11-to-v1.12-robot-lifecycle.sql
  apply patches/upgrade-v1.12-to-v1.13-map-package-uniqueness.sql
  apply patches/upgrade-v1.13-to-v1.14-robot-commands.sql
  apply patches/upgrade-v1.14-to-v1.15-command-outcome.sql
  apply patches/upgrade-v1.15-to-v1.16-schedule-blocks.sql
  apply patches/upgrade-v1.16-to-v1.17-system-reservation-release.sql
  apply patches/upgrade-v1.17-to-v1.18-capacity-and-expiry.sql
  apply patches/upgrade-v1.18-to-v1.19-short-notice-tour.sql
  apply patches/upgrade-v1.19-to-v1.20-poi-discard.sql
  apply patches/upgrade-v1.20-to-v1.21-map-retirement.sql
  apply patches/upgrade-v1.21-to-v1.22-poi-narration-approval.sql
  apply patches/upgrade-v1.22-to-v1.23-poi-retirement.sql
  apply patches/upgrade-v1.23-to-v1.24-user-avatar.sql
  apply patches/upgrade-v1.24-to-v1.25-viewer-vote.sql
  apply patches/upgrade-v1.25-to-v1.26-operator-presence.sql
  apply patches/upgrade-v1.26-to-v1.27-technical-evidence-photos.sql
  apply patches/upgrade-v1.27-to-v1.28-robot-self-load-map.sql
  apply patches/upgrade-v1.28-to-v1.29-robot-map-scan.sql
  apply patches/upgrade-v1.29-to-v1.30-robot-host-identity.sql
  apply patches/upgrade-v1.30-to-v1.31-mapping-first-preview.sql
  apply patches/upgrade-v1.31-to-v1.32-nav-and-poi-check.sql
  apply patches/upgrade-v1.32-to-v1.33-bridge-version.sql
  apply patches/upgrade-v1.33-to-v1.34-route-robot-test.sql
  apply patches/upgrade-v1.34-to-v1.35-map-area-restore-version.sql
  apply patches/upgrade-v1.35-to-v1.36-maps-flow-initial-pose.sql
  apply patches/upgrade-v1.36-to-v1.37-map-version-models.sql
  apply patches/upgrade-v1.37-to-v1.38-initial-pose-timestamp.sql
  apply patches/upgrade-v1.38-to-v1.39-route-return-delete.sql
  apply patches/upgrade-v1.39-to-v1.40-last-saved-pose.sql
  apply patches/upgrade-v1.40-to-v1.41-route-test-continue.sql
  apply patches/upgrade-v1.41-to-v1.42-robot-config-version.sql
  apply patches/upgrade-v1.42-to-v1.43-map-model-z-offset.sql
  apply_runtime_grants
  exec /bin/bash /deployment/init-db.sh --check-only
fi

if [[ "$schema_version" == 1.8 ]]; then
  [[ "$bootstrap_hash" == "$v18_hash" || "$recognized_snapshot" == true ]] || {
    echo 'Schema version marker reports 1.8 but the snapshot marker is unknown or absent; refusing to complete grants.' >&2
    exit 1
  }
  structure=$(SchemaHash="$v143_hash" SchemaHashV142="$v142_hash" SchemaHashV141="$v141_hash" SchemaHashV140="$v140_hash" SchemaHashV139="$v139_hash" SchemaHashV138="$v138_hash" SchemaHashV137="$v137_hash" SchemaHashV136="$v136_hash" SchemaHashV135="$v135_hash" SchemaHashV134="$v134_hash" SchemaHashV133="$v133_hash" SchemaHashV132="$v132_hash" SchemaHashV131="$v131_hash" SchemaHashV130="$v130_hash" SchemaHashV129="$v129_hash" SchemaHashV128="$v128_hash" SchemaHashV127="$v127_hash" SchemaHashV126="$v126_hash" SchemaHashV125="$v125_hash" SchemaHashV124="$v124_hash" SchemaHashV123="$v123_hash" SchemaHashV122="$v122_hash" SchemaHashV121="$v121_hash" SchemaHashV120="$v120_hash" SchemaHashV119="$v119_hash" SchemaHashV118="$v118_hash" SchemaHashV117="$v117_hash" SchemaHashV116="$v116_hash" SchemaHashV115="$v115_hash" SchemaHashV114="$v114_hash" SchemaHashV113="$v113_hash" SchemaHashV112="$v112_hash" SchemaHashV111="$v111_hash" SchemaHashV110="$v110_hash" SchemaHashV19="$v19_hash" SchemaHashV18="$v18_hash" SchemaHashV17="$v17_hash" SchemaHashV16="$v16_hash" SchemaHashV15="$v15_hash" SchemaHashV14="$v14_hash" "${sql[@]}" -d SmartCampusTourV11 -h -1 -W \
    -i /database/smart-campus-tour-bootstrap-check.sql | tr -d '\r\n ') || structure=INCOMPLETE
  [[ "$structure" == UPGRADE_REQUIRED ]] || { echo 'Schema version marker reports 1.8 but the required structure is incomplete; refusing upgrade.' >&2; exit 1; }
  echo 'Schema version marker reports 1.8; applying additive v1.8-to-v1.9 Tour route revision patch.'
  apply patches/upgrade-v1.8-to-v1.9-tour-route-revision.sql
  apply patches/upgrade-v1.9-to-v1.10-tour-scheduling.sql
  apply patches/upgrade-v1.10-to-v1.11-poi-pose-import.sql
  apply patches/upgrade-v1.11-to-v1.12-robot-lifecycle.sql
  apply patches/upgrade-v1.12-to-v1.13-map-package-uniqueness.sql
  apply patches/upgrade-v1.13-to-v1.14-robot-commands.sql
  apply patches/upgrade-v1.14-to-v1.15-command-outcome.sql
  apply patches/upgrade-v1.15-to-v1.16-schedule-blocks.sql
  apply patches/upgrade-v1.16-to-v1.17-system-reservation-release.sql
  apply patches/upgrade-v1.17-to-v1.18-capacity-and-expiry.sql
  apply patches/upgrade-v1.18-to-v1.19-short-notice-tour.sql
  apply patches/upgrade-v1.19-to-v1.20-poi-discard.sql
  apply patches/upgrade-v1.20-to-v1.21-map-retirement.sql
  apply patches/upgrade-v1.21-to-v1.22-poi-narration-approval.sql
  apply patches/upgrade-v1.22-to-v1.23-poi-retirement.sql
  apply patches/upgrade-v1.23-to-v1.24-user-avatar.sql
  apply patches/upgrade-v1.24-to-v1.25-viewer-vote.sql
  apply patches/upgrade-v1.25-to-v1.26-operator-presence.sql
  apply patches/upgrade-v1.26-to-v1.27-technical-evidence-photos.sql
  apply patches/upgrade-v1.27-to-v1.28-robot-self-load-map.sql
  apply patches/upgrade-v1.28-to-v1.29-robot-map-scan.sql
  apply patches/upgrade-v1.29-to-v1.30-robot-host-identity.sql
  apply patches/upgrade-v1.30-to-v1.31-mapping-first-preview.sql
  apply patches/upgrade-v1.31-to-v1.32-nav-and-poi-check.sql
  apply patches/upgrade-v1.32-to-v1.33-bridge-version.sql
  apply patches/upgrade-v1.33-to-v1.34-route-robot-test.sql
  apply patches/upgrade-v1.34-to-v1.35-map-area-restore-version.sql
  apply patches/upgrade-v1.35-to-v1.36-maps-flow-initial-pose.sql
  apply patches/upgrade-v1.36-to-v1.37-map-version-models.sql
  apply patches/upgrade-v1.37-to-v1.38-initial-pose-timestamp.sql
  apply patches/upgrade-v1.38-to-v1.39-route-return-delete.sql
  apply patches/upgrade-v1.39-to-v1.40-last-saved-pose.sql
  apply patches/upgrade-v1.40-to-v1.41-route-test-continue.sql
  apply patches/upgrade-v1.41-to-v1.42-robot-config-version.sql
  apply patches/upgrade-v1.42-to-v1.43-map-model-z-offset.sql
  apply_runtime_grants
  exec /bin/bash /deployment/init-db.sh --check-only
fi

if [[ "$schema_version" == 1.7 ]]; then
  [[ "$bootstrap_hash" == "$v17_hash" || "$recognized_snapshot" == true ]] || {
    echo 'Schema version marker reports 1.7 but the snapshot marker is unknown or absent; refusing to complete grants.' >&2
    exit 1
  }
  structure=$(SchemaHash="$v143_hash" SchemaHashV142="$v142_hash" SchemaHashV141="$v141_hash" SchemaHashV140="$v140_hash" SchemaHashV139="$v139_hash" SchemaHashV138="$v138_hash" SchemaHashV137="$v137_hash" SchemaHashV136="$v136_hash" SchemaHashV135="$v135_hash" SchemaHashV134="$v134_hash" SchemaHashV133="$v133_hash" SchemaHashV132="$v132_hash" SchemaHashV131="$v131_hash" SchemaHashV130="$v130_hash" SchemaHashV129="$v129_hash" SchemaHashV128="$v128_hash" SchemaHashV127="$v127_hash" SchemaHashV126="$v126_hash" SchemaHashV125="$v125_hash" SchemaHashV124="$v124_hash" SchemaHashV123="$v123_hash" SchemaHashV122="$v122_hash" SchemaHashV121="$v121_hash" SchemaHashV120="$v120_hash" SchemaHashV119="$v119_hash" SchemaHashV118="$v118_hash" SchemaHashV117="$v117_hash" SchemaHashV116="$v116_hash" SchemaHashV115="$v115_hash" SchemaHashV114="$v114_hash" SchemaHashV113="$v113_hash" SchemaHashV112="$v112_hash" SchemaHashV111="$v111_hash" SchemaHashV110="$v110_hash" SchemaHashV19="$v19_hash" SchemaHashV18="$v18_hash" SchemaHashV17="$v17_hash" SchemaHashV16="$v16_hash" SchemaHashV15="$v15_hash" SchemaHashV14="$v14_hash" "${sql[@]}" -d SmartCampusTourV11 -h -1 -W \
    -i /database/smart-campus-tour-bootstrap-check.sql | tr -d '\r\n ') || structure=INCOMPLETE
  [[ "$structure" == UPGRADE_REQUIRED ]] || { echo 'Schema version marker reports 1.7 but the required structure is incomplete; refusing upgrade.' >&2; exit 1; }
  echo 'Schema version marker reports 1.7; applying additive v1.7-to-v1.8 robot map assignment patch.'
  apply patches/upgrade-v1.7-to-v1.8-robot-map-assignment.sql
  apply patches/upgrade-v1.8-to-v1.9-tour-route-revision.sql
  apply patches/upgrade-v1.9-to-v1.10-tour-scheduling.sql
  apply patches/upgrade-v1.10-to-v1.11-poi-pose-import.sql
  apply patches/upgrade-v1.11-to-v1.12-robot-lifecycle.sql
  apply patches/upgrade-v1.12-to-v1.13-map-package-uniqueness.sql
  apply patches/upgrade-v1.13-to-v1.14-robot-commands.sql
  apply patches/upgrade-v1.14-to-v1.15-command-outcome.sql
  apply patches/upgrade-v1.15-to-v1.16-schedule-blocks.sql
  apply patches/upgrade-v1.16-to-v1.17-system-reservation-release.sql
  apply patches/upgrade-v1.17-to-v1.18-capacity-and-expiry.sql
  apply patches/upgrade-v1.18-to-v1.19-short-notice-tour.sql
  apply patches/upgrade-v1.19-to-v1.20-poi-discard.sql
  apply patches/upgrade-v1.20-to-v1.21-map-retirement.sql
  apply patches/upgrade-v1.21-to-v1.22-poi-narration-approval.sql
  apply patches/upgrade-v1.22-to-v1.23-poi-retirement.sql
  apply patches/upgrade-v1.23-to-v1.24-user-avatar.sql
  apply patches/upgrade-v1.24-to-v1.25-viewer-vote.sql
  apply patches/upgrade-v1.25-to-v1.26-operator-presence.sql
  apply patches/upgrade-v1.26-to-v1.27-technical-evidence-photos.sql
  apply patches/upgrade-v1.27-to-v1.28-robot-self-load-map.sql
  apply patches/upgrade-v1.28-to-v1.29-robot-map-scan.sql
  apply patches/upgrade-v1.29-to-v1.30-robot-host-identity.sql
  apply patches/upgrade-v1.30-to-v1.31-mapping-first-preview.sql
  apply patches/upgrade-v1.31-to-v1.32-nav-and-poi-check.sql
  apply patches/upgrade-v1.32-to-v1.33-bridge-version.sql
  apply patches/upgrade-v1.33-to-v1.34-route-robot-test.sql
  apply patches/upgrade-v1.34-to-v1.35-map-area-restore-version.sql
  apply patches/upgrade-v1.35-to-v1.36-maps-flow-initial-pose.sql
  apply patches/upgrade-v1.36-to-v1.37-map-version-models.sql
  apply patches/upgrade-v1.37-to-v1.38-initial-pose-timestamp.sql
  apply patches/upgrade-v1.38-to-v1.39-route-return-delete.sql
  apply patches/upgrade-v1.39-to-v1.40-last-saved-pose.sql
  apply patches/upgrade-v1.40-to-v1.41-route-test-continue.sql
  apply patches/upgrade-v1.41-to-v1.42-robot-config-version.sql
  apply patches/upgrade-v1.42-to-v1.43-map-model-z-offset.sql
  apply_runtime_grants
  exec /bin/bash /deployment/init-db.sh --check-only
fi

if [[ "$schema_version" == 1.6 ]]; then
  [[ "$bootstrap_hash" == "$v16_hash" || "$recognized_snapshot" == true ]] || {
    echo 'Schema version marker reports 1.6 but the snapshot marker is unknown or absent; refusing upgrade.' >&2
    exit 1
  }
  structure=$(SchemaHash="$v143_hash" SchemaHashV142="$v142_hash" SchemaHashV141="$v141_hash" SchemaHashV140="$v140_hash" SchemaHashV139="$v139_hash" SchemaHashV138="$v138_hash" SchemaHashV137="$v137_hash" SchemaHashV136="$v136_hash" SchemaHashV135="$v135_hash" SchemaHashV134="$v134_hash" SchemaHashV133="$v133_hash" SchemaHashV132="$v132_hash" SchemaHashV131="$v131_hash" SchemaHashV130="$v130_hash" SchemaHashV129="$v129_hash" SchemaHashV128="$v128_hash" SchemaHashV127="$v127_hash" SchemaHashV126="$v126_hash" SchemaHashV125="$v125_hash" SchemaHashV124="$v124_hash" SchemaHashV123="$v123_hash" SchemaHashV122="$v122_hash" SchemaHashV121="$v121_hash" SchemaHashV120="$v120_hash" SchemaHashV119="$v119_hash" SchemaHashV118="$v118_hash" SchemaHashV117="$v117_hash" SchemaHashV116="$v116_hash" SchemaHashV115="$v115_hash" SchemaHashV114="$v114_hash" SchemaHashV113="$v113_hash" SchemaHashV112="$v112_hash" SchemaHashV111="$v111_hash" SchemaHashV110="$v110_hash" SchemaHashV19="$v19_hash" SchemaHashV18="$v18_hash" SchemaHashV17="$v17_hash" SchemaHashV16="$v16_hash" SchemaHashV15="$v15_hash" SchemaHashV14="$v14_hash" "${sql[@]}" -d SmartCampusTourV11 -h -1 -W \
    -i /database/smart-campus-tour-bootstrap-check.sql | tr -d '\r\n ') || structure=INCOMPLETE
  [[ "$structure" == UPGRADE_REQUIRED ]] || { echo 'Schema version marker reports 1.6 but the required structure is incomplete; refusing upgrade.' >&2; exit 1; }
  echo 'Schema version marker reports 1.6; applying additive v1.6-to-v1.7 POI narration patch.'
  apply patches/upgrade-v1.6-to-v1.7-poi-narration.sql
  apply patches/upgrade-v1.7-to-v1.8-robot-map-assignment.sql
  apply patches/upgrade-v1.8-to-v1.9-tour-route-revision.sql
  apply patches/upgrade-v1.9-to-v1.10-tour-scheduling.sql
  apply patches/upgrade-v1.10-to-v1.11-poi-pose-import.sql
  apply patches/upgrade-v1.11-to-v1.12-robot-lifecycle.sql
  apply patches/upgrade-v1.12-to-v1.13-map-package-uniqueness.sql
  apply patches/upgrade-v1.13-to-v1.14-robot-commands.sql
  apply patches/upgrade-v1.14-to-v1.15-command-outcome.sql
  apply patches/upgrade-v1.15-to-v1.16-schedule-blocks.sql
  apply patches/upgrade-v1.16-to-v1.17-system-reservation-release.sql
  apply patches/upgrade-v1.17-to-v1.18-capacity-and-expiry.sql
  apply patches/upgrade-v1.18-to-v1.19-short-notice-tour.sql
  apply patches/upgrade-v1.19-to-v1.20-poi-discard.sql
  apply patches/upgrade-v1.20-to-v1.21-map-retirement.sql
  apply patches/upgrade-v1.21-to-v1.22-poi-narration-approval.sql
  apply patches/upgrade-v1.22-to-v1.23-poi-retirement.sql
  apply patches/upgrade-v1.23-to-v1.24-user-avatar.sql
  apply patches/upgrade-v1.24-to-v1.25-viewer-vote.sql
  apply patches/upgrade-v1.25-to-v1.26-operator-presence.sql
  apply patches/upgrade-v1.26-to-v1.27-technical-evidence-photos.sql
  apply patches/upgrade-v1.27-to-v1.28-robot-self-load-map.sql
  apply patches/upgrade-v1.28-to-v1.29-robot-map-scan.sql
  apply patches/upgrade-v1.29-to-v1.30-robot-host-identity.sql
  apply patches/upgrade-v1.30-to-v1.31-mapping-first-preview.sql
  apply patches/upgrade-v1.31-to-v1.32-nav-and-poi-check.sql
  apply patches/upgrade-v1.32-to-v1.33-bridge-version.sql
  apply patches/upgrade-v1.33-to-v1.34-route-robot-test.sql
  apply patches/upgrade-v1.34-to-v1.35-map-area-restore-version.sql
  apply patches/upgrade-v1.35-to-v1.36-maps-flow-initial-pose.sql
  apply patches/upgrade-v1.36-to-v1.37-map-version-models.sql
  apply patches/upgrade-v1.37-to-v1.38-initial-pose-timestamp.sql
  apply patches/upgrade-v1.38-to-v1.39-route-return-delete.sql
  apply patches/upgrade-v1.39-to-v1.40-last-saved-pose.sql
  apply patches/upgrade-v1.40-to-v1.41-route-test-continue.sql
  apply patches/upgrade-v1.41-to-v1.42-robot-config-version.sql
  apply patches/upgrade-v1.42-to-v1.43-map-model-z-offset.sql
  apply_runtime_grants
  exec /bin/bash /deployment/init-db.sh --check-only
fi

if [[ "$schema_version" == 1.5 ]]; then
  [[ "$bootstrap_hash" == "$v15_hash" || "$recognized_snapshot" == true ]] || {
    echo 'Schema version marker reports 1.5 but the snapshot marker is unknown or absent; refusing to complete grants.' >&2
    exit 1
  }
  structure=$(SchemaHash="$v143_hash" SchemaHashV142="$v142_hash" SchemaHashV141="$v141_hash" SchemaHashV140="$v140_hash" SchemaHashV139="$v139_hash" SchemaHashV138="$v138_hash" SchemaHashV137="$v137_hash" SchemaHashV136="$v136_hash" SchemaHashV135="$v135_hash" SchemaHashV134="$v134_hash" SchemaHashV133="$v133_hash" SchemaHashV132="$v132_hash" SchemaHashV131="$v131_hash" SchemaHashV130="$v130_hash" SchemaHashV129="$v129_hash" SchemaHashV128="$v128_hash" SchemaHashV127="$v127_hash" SchemaHashV126="$v126_hash" SchemaHashV125="$v125_hash" SchemaHashV124="$v124_hash" SchemaHashV123="$v123_hash" SchemaHashV122="$v122_hash" SchemaHashV121="$v121_hash" SchemaHashV120="$v120_hash" SchemaHashV119="$v119_hash" SchemaHashV118="$v118_hash" SchemaHashV117="$v117_hash" SchemaHashV116="$v116_hash" SchemaHashV115="$v115_hash" SchemaHashV114="$v114_hash" SchemaHashV113="$v113_hash" SchemaHashV112="$v112_hash" SchemaHashV111="$v111_hash" SchemaHashV110="$v110_hash" SchemaHashV19="$v19_hash" SchemaHashV18="$v18_hash" SchemaHashV17="$v17_hash" SchemaHashV16="$v16_hash" SchemaHashV15="$v15_hash" SchemaHashV14="$v14_hash" "${sql[@]}" -d SmartCampusTourV11 -h -1 -W \
    -i /database/smart-campus-tour-bootstrap-check.sql | tr -d '\r\n ') || structure=INCOMPLETE
  [[ "$structure" == UPGRADE_REQUIRED ]] || {
    echo 'Schema version marker reports 1.5 but the required v1.5 structure is incomplete; refusing upgrade. Inspect and repair from a verified backup.' >&2
    exit 1
  }
  echo 'Schema version marker reports 1.5 and the v1.5 structure is present; applying the additive v1.5-to-v1.6 credential lifecycle patch.'
  apply patches/upgrade-v1.5-to-v1.6-robot-credential-lifecycle.sql
  apply patches/upgrade-v1.6-to-v1.7-poi-narration.sql
  apply patches/upgrade-v1.7-to-v1.8-robot-map-assignment.sql
  apply patches/upgrade-v1.8-to-v1.9-tour-route-revision.sql
  apply patches/upgrade-v1.9-to-v1.10-tour-scheduling.sql
  apply patches/upgrade-v1.10-to-v1.11-poi-pose-import.sql
  apply patches/upgrade-v1.11-to-v1.12-robot-lifecycle.sql
  apply patches/upgrade-v1.12-to-v1.13-map-package-uniqueness.sql
  apply patches/upgrade-v1.13-to-v1.14-robot-commands.sql
  apply patches/upgrade-v1.14-to-v1.15-command-outcome.sql
  apply patches/upgrade-v1.15-to-v1.16-schedule-blocks.sql
  apply patches/upgrade-v1.16-to-v1.17-system-reservation-release.sql
  apply patches/upgrade-v1.17-to-v1.18-capacity-and-expiry.sql
  apply patches/upgrade-v1.18-to-v1.19-short-notice-tour.sql
  apply patches/upgrade-v1.19-to-v1.20-poi-discard.sql
  apply patches/upgrade-v1.20-to-v1.21-map-retirement.sql
  apply patches/upgrade-v1.21-to-v1.22-poi-narration-approval.sql
  apply patches/upgrade-v1.22-to-v1.23-poi-retirement.sql
  apply patches/upgrade-v1.23-to-v1.24-user-avatar.sql
  apply patches/upgrade-v1.24-to-v1.25-viewer-vote.sql
  apply patches/upgrade-v1.25-to-v1.26-operator-presence.sql
  apply patches/upgrade-v1.26-to-v1.27-technical-evidence-photos.sql
  apply patches/upgrade-v1.27-to-v1.28-robot-self-load-map.sql
  apply patches/upgrade-v1.28-to-v1.29-robot-map-scan.sql
  apply patches/upgrade-v1.29-to-v1.30-robot-host-identity.sql
  apply patches/upgrade-v1.30-to-v1.31-mapping-first-preview.sql
  apply patches/upgrade-v1.31-to-v1.32-nav-and-poi-check.sql
  apply patches/upgrade-v1.32-to-v1.33-bridge-version.sql
  apply patches/upgrade-v1.33-to-v1.34-route-robot-test.sql
  apply patches/upgrade-v1.34-to-v1.35-map-area-restore-version.sql
  apply patches/upgrade-v1.35-to-v1.36-maps-flow-initial-pose.sql
  apply patches/upgrade-v1.36-to-v1.37-map-version-models.sql
  apply patches/upgrade-v1.37-to-v1.38-initial-pose-timestamp.sql
  apply patches/upgrade-v1.38-to-v1.39-route-return-delete.sql
  apply patches/upgrade-v1.39-to-v1.40-last-saved-pose.sql
  apply patches/upgrade-v1.40-to-v1.41-route-test-continue.sql
  apply patches/upgrade-v1.41-to-v1.42-robot-config-version.sql
  apply patches/upgrade-v1.42-to-v1.43-map-model-z-offset.sql
  apply_runtime_grants
  exec /bin/bash /deployment/init-db.sh --check-only
fi

if [[ "$schema_version" == 1.4 ]]; then
  [[ "$recognized_snapshot" == true ]] || {
    echo 'Schema version marker reports 1.4 but the snapshot marker is unknown or absent; refusing upgrade.' >&2
    exit 1
  }
  structure=$(SchemaHash="$v143_hash" SchemaHashV142="$v142_hash" SchemaHashV141="$v141_hash" SchemaHashV140="$v140_hash" SchemaHashV139="$v139_hash" SchemaHashV138="$v138_hash" SchemaHashV137="$v137_hash" SchemaHashV136="$v136_hash" SchemaHashV135="$v135_hash" SchemaHashV134="$v134_hash" SchemaHashV133="$v133_hash" SchemaHashV132="$v132_hash" SchemaHashV131="$v131_hash" SchemaHashV130="$v130_hash" SchemaHashV129="$v129_hash" SchemaHashV128="$v128_hash" SchemaHashV127="$v127_hash" SchemaHashV126="$v126_hash" SchemaHashV125="$v125_hash" SchemaHashV124="$v124_hash" SchemaHashV123="$v123_hash" SchemaHashV122="$v122_hash" SchemaHashV121="$v121_hash" SchemaHashV120="$v120_hash" SchemaHashV119="$v119_hash" SchemaHashV118="$v118_hash" SchemaHashV117="$v117_hash" SchemaHashV116="$v116_hash" SchemaHashV115="$v115_hash" SchemaHashV114="$v114_hash" SchemaHashV113="$v113_hash" SchemaHashV112="$v112_hash" SchemaHashV111="$v111_hash" SchemaHashV110="$v110_hash" SchemaHashV19="$v19_hash" SchemaHashV18="$v18_hash" SchemaHashV17="$v17_hash" SchemaHashV16="$v16_hash" SchemaHashV15="$v15_hash" SchemaHashV14="$v14_hash" "${sql[@]}" -d SmartCampusTourV11 -h -1 -W \
    -i /database/smart-campus-tour-bootstrap-check.sql | tr -d '\r\n ') || structure=INCOMPLETE
  [[ "$structure" == UPGRADE_REQUIRED ]] || {
    echo 'Schema version marker reports 1.4 but the required v1.4 structure is incomplete; refusing upgrade. Inspect and repair from a verified backup.' >&2
    exit 1
  }
  echo 'Schema version marker reports 1.4 and the prior structure is present; applying the additive v1.4-to-v1.5 robot confirmation patch.'
  apply patches/upgrade-v1.4-to-v1.5-robot-connection-confirmation.sql
  apply patches/upgrade-v1.5-to-v1.6-robot-credential-lifecycle.sql
  apply patches/upgrade-v1.6-to-v1.7-poi-narration.sql
  apply patches/upgrade-v1.7-to-v1.8-robot-map-assignment.sql
  apply patches/upgrade-v1.8-to-v1.9-tour-route-revision.sql
  apply patches/upgrade-v1.9-to-v1.10-tour-scheduling.sql
  apply patches/upgrade-v1.10-to-v1.11-poi-pose-import.sql
  apply patches/upgrade-v1.11-to-v1.12-robot-lifecycle.sql
  apply patches/upgrade-v1.12-to-v1.13-map-package-uniqueness.sql
  apply patches/upgrade-v1.13-to-v1.14-robot-commands.sql
  apply patches/upgrade-v1.14-to-v1.15-command-outcome.sql
  apply patches/upgrade-v1.15-to-v1.16-schedule-blocks.sql
  apply patches/upgrade-v1.16-to-v1.17-system-reservation-release.sql
  apply patches/upgrade-v1.17-to-v1.18-capacity-and-expiry.sql
  apply patches/upgrade-v1.18-to-v1.19-short-notice-tour.sql
  apply patches/upgrade-v1.19-to-v1.20-poi-discard.sql
  apply patches/upgrade-v1.20-to-v1.21-map-retirement.sql
  apply patches/upgrade-v1.21-to-v1.22-poi-narration-approval.sql
  apply patches/upgrade-v1.22-to-v1.23-poi-retirement.sql
  apply patches/upgrade-v1.23-to-v1.24-user-avatar.sql
  apply patches/upgrade-v1.24-to-v1.25-viewer-vote.sql
  apply patches/upgrade-v1.25-to-v1.26-operator-presence.sql
  apply patches/upgrade-v1.26-to-v1.27-technical-evidence-photos.sql
  apply patches/upgrade-v1.27-to-v1.28-robot-self-load-map.sql
  apply patches/upgrade-v1.28-to-v1.29-robot-map-scan.sql
  apply patches/upgrade-v1.29-to-v1.30-robot-host-identity.sql
  apply patches/upgrade-v1.30-to-v1.31-mapping-first-preview.sql
  apply patches/upgrade-v1.31-to-v1.32-nav-and-poi-check.sql
  apply patches/upgrade-v1.32-to-v1.33-bridge-version.sql
  apply patches/upgrade-v1.33-to-v1.34-route-robot-test.sql
  apply patches/upgrade-v1.34-to-v1.35-map-area-restore-version.sql
  apply patches/upgrade-v1.35-to-v1.36-maps-flow-initial-pose.sql
  apply patches/upgrade-v1.36-to-v1.37-map-version-models.sql
  apply patches/upgrade-v1.37-to-v1.38-initial-pose-timestamp.sql
  apply patches/upgrade-v1.38-to-v1.39-route-return-delete.sql
  apply patches/upgrade-v1.39-to-v1.40-last-saved-pose.sql
  apply patches/upgrade-v1.40-to-v1.41-route-test-continue.sql
  apply patches/upgrade-v1.41-to-v1.42-robot-config-version.sql
  apply patches/upgrade-v1.42-to-v1.43-map-model-z-offset.sql
  apply_runtime_grants
  exec /bin/bash /deployment/init-db.sh --check-only
fi

[[ "$recognized_snapshot" == true ]] || { echo 'Database snapshot marker is unknown or absent; refusing automatic upgrade.' >&2; exit 1; }

# Each patch is idempotent; each patch advances its marker after verifying its own structure.
apply patches/add-poi-rowversion-v1.1.sql
apply patches/upgrade-v1.1-to-v1.2-map-poi.sql
apply smart-campus-tour-permissions.sql
apply smart-campus-tour-map-poi-permissions.sql
apply patches/upgrade-v1.2-to-v1.3-route-revisions.sql
apply smart-campus-tour-route-revision-permissions.sql
apply patches/upgrade-v1.3-to-v1.4-row-registration.sql
apply patches/upgrade-v1.4-to-v1.5-robot-connection-confirmation.sql
apply patches/upgrade-v1.5-to-v1.6-robot-credential-lifecycle.sql
apply patches/upgrade-v1.6-to-v1.7-poi-narration.sql
apply patches/upgrade-v1.7-to-v1.8-robot-map-assignment.sql
apply patches/upgrade-v1.8-to-v1.9-tour-route-revision.sql
apply patches/upgrade-v1.9-to-v1.10-tour-scheduling.sql
apply patches/upgrade-v1.10-to-v1.11-poi-pose-import.sql
apply patches/upgrade-v1.11-to-v1.12-robot-lifecycle.sql
apply patches/upgrade-v1.12-to-v1.13-map-package-uniqueness.sql
apply patches/upgrade-v1.13-to-v1.14-robot-commands.sql
apply patches/upgrade-v1.14-to-v1.15-command-outcome.sql
apply patches/upgrade-v1.15-to-v1.16-schedule-blocks.sql
apply patches/upgrade-v1.16-to-v1.17-system-reservation-release.sql
apply patches/upgrade-v1.17-to-v1.18-capacity-and-expiry.sql
apply patches/upgrade-v1.18-to-v1.19-short-notice-tour.sql
apply patches/upgrade-v1.19-to-v1.20-poi-discard.sql
apply patches/upgrade-v1.20-to-v1.21-map-retirement.sql
apply patches/upgrade-v1.21-to-v1.22-poi-narration-approval.sql
apply patches/upgrade-v1.22-to-v1.23-poi-retirement.sql
apply patches/upgrade-v1.23-to-v1.24-user-avatar.sql
apply patches/upgrade-v1.24-to-v1.25-viewer-vote.sql
apply patches/upgrade-v1.25-to-v1.26-operator-presence.sql
apply patches/upgrade-v1.26-to-v1.27-technical-evidence-photos.sql
apply patches/upgrade-v1.27-to-v1.28-robot-self-load-map.sql
apply patches/upgrade-v1.28-to-v1.29-robot-map-scan.sql
apply patches/upgrade-v1.29-to-v1.30-robot-host-identity.sql
apply patches/upgrade-v1.30-to-v1.31-mapping-first-preview.sql
apply patches/upgrade-v1.31-to-v1.32-nav-and-poi-check.sql
apply patches/upgrade-v1.32-to-v1.33-bridge-version.sql
apply patches/upgrade-v1.33-to-v1.34-route-robot-test.sql
apply patches/upgrade-v1.34-to-v1.35-map-area-restore-version.sql
apply patches/upgrade-v1.35-to-v1.36-maps-flow-initial-pose.sql
apply patches/upgrade-v1.36-to-v1.37-map-version-models.sql
apply patches/upgrade-v1.37-to-v1.38-initial-pose-timestamp.sql
apply patches/upgrade-v1.38-to-v1.39-route-return-delete.sql
apply patches/upgrade-v1.39-to-v1.40-last-saved-pose.sql
apply patches/upgrade-v1.40-to-v1.41-route-test-continue.sql
apply patches/upgrade-v1.41-to-v1.42-robot-config-version.sql
apply patches/upgrade-v1.42-to-v1.43-map-model-z-offset.sql
apply_runtime_grants
exec /bin/bash /deployment/init-db.sh --check-only
