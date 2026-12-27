SELECT 'post' AS snap, NOW(3) AS captured_at;
SELECT account_id, mobile, role, real_name_status, wallet_status, real_name, id_no, mobile_hash, created_at, closed_at, close_reason FROM acc.account ORDER BY account_id;
SELECT * FROM prod.supplier_binding ORDER BY account_id;
SELECT * FROM cred.merchant ORDER BY merchant_id;
