-- PROPOSED 0027 (owner approval needed; runs after 0021): sync Stock In receipts, Stock Out records and Stock Adjustments.
-- Inventory › Products & Stock keeps receipts (stockReceipts), stock-outs (stockOuts) and adjustments (stockAdjustments) as three ERP collections (src/lib/stock-docs.ts).
-- Until this is applied the app keeps them on the device only (STOCK_DOCS in src/lib/outbox.ts); the stock movements they make sync
-- as usual, so stock and the server's copy always agree and nothing is ever refused.
-- What changes: only shopbook_sync_collections(), with the three names added. apply_shopbook_operation_for (0021) reads its allow-list from
-- that function, so no other function changes. The documents carry no stock or money of their own (their movements, purchases and
-- supplier balances are separate records, already validated), so they need no extra checks.
-- Once the app sees the three names it sends the receipts, stock-outs and adjustments only this device has (additions only), then syncs them normally.
-- Rollback: drizzle/proposed/rollback/0027_sync_stock_documents.down.sql (0021's list again).

CREATE OR REPLACE FUNCTION public.shopbook_sync_collections()
RETURNS text[] LANGUAGE sql IMMUTABLE AS $$
 SELECT ARRAY['products','categories','brands','units','attributes','locations','movements','transfers','audit','customers','sales','payments','returns','cash','employees','commissions','payrolls','payrollPayments','suppliers','purchases','purchaseReturns','expenses','expenseCategories','otherContacts','contactCategories','payrollDrafts','purchaseOrders','supplierInvoices','moneyAccounts','businesses','laybys','quotations','prescriptions','stockReceipts','stockOuts','stockAdjustments']
$$;
GRANT EXECUTE ON FUNCTION public.shopbook_sync_collections() TO authenticated, service_role;
