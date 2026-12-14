-- v5.4 되돌리기: 함수만 지운다. 데이터는 건드리지 않는다.
BEGIN;
DROP FUNCTION IF EXISTS allways_private.delete_participant_records(bigint, uuid);
COMMIT;
