-- Rollback of proposed 0027: shopbook_sync_collections() lists what 0021 listed. Receipts and stock-outs already stored stay in the
-- payload untouched; the app goes back to keeping new ones on the device.

CREATE OR REPLACE FUNCTION public.shopbook_sync_collections()
RETURNS text[] LANGUAGE sql IMMUTABLE AS $$
 SELECT ARRAY['products','categories','brands','units','attributes','locations','movements','transfers','audit','customers','sales','payments','returns','cash','employees','commissions','payrolls','payrollPayments','suppliers','purchases','purchaseReturns','expenses','expenseCategories','otherContacts','contactCategories','payrollDrafts','purchaseOrders','supplierInvoices','moneyAccounts','businesses','laybys','quotations','prescriptions']
$$;
GRANT EXECUTE ON FUNCTION public.shopbook_sync_collections() TO authenticated, service_role;
