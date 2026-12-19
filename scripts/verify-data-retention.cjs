const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const read = (relativePath) => fs.readFileSync(path.join(root, relativePath), "utf8");
const failures = [];
const checks = [];

function check(name, condition) {
  checks.push(name);
  if (!condition) failures.push(name);
}

function section(source, startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start + startMarker.length);
  if (start < 0 || end < 0) throw new Error(`Unable to inspect source section: ${startMarker}`);
  return source.slice(start, end);
}

const erp = read("src/shared/services/erpStore.ts");
const constructor = section(erp, "  constructor() {", "  saveToIDB(data) {");
const indexedDb = section(erp, "  initIndexedDB() {", "  loadState() {");
const loadState = section(erp, "  loadState() {", "  wipeAllFinancialTransactionsToZero(");
const wipe = section(erp, "  wipeAllFinancialTransactionsToZero(", "  clearAllJournalEntries()");
const journalClear = section(erp, "  clearAllJournalEntries()", "  applyProductionGoLiveReset(");
const productionReset = section(erp, "  applyProductionGoLiveReset(", "  purgeOperationsBeforeDate(");
const deleteAll = section(erp, "  deleteAllSystemData()", "  getDefaultState()");

check("ERP constructor never invokes a one-time reset or financial wipe",
  !constructor.includes("wipeAllFinancialTransactionsToZero(") &&
  !constructor.includes("applyProductionGoLiveReset("));
check("legacy flags do not trigger user, POS, order, balance, or financial history deletion",
  loadState.includes("const isGoLiveClean = true;") &&
  loadState.includes("const isFreshFinancialStart = true;") &&
  !loadState.includes("parsed.users = []") &&
  !loadState.includes('localStorage.removeItem("pos_local_orders")') &&
  !loadState.includes("if (!isFreshFinancialStart)") &&
  !loadState.includes('t.id !== "tr-300"') &&
  !loadState.includes("t.balance = 0;"));
check("IndexedDB migration does not replace a stored snapshot because old flags are missing",
  !indexedDb.includes("!idbState.production_golive_reset_2026_12_06") &&
  !indexedDb.includes("this.saveToIDB(this.state);\n                return;"));
check("full financial reset refuses to run after production Go-Live",
  wipe.includes("if (this.state.production_golive_reset_2026_12_06 === true)") &&
  wipe.includes("return false;"));
check("destructive financial reset APIs are test-only",
  wipe.includes("if (import.meta.env.MODE !== \"test\")") &&
  productionReset.includes("if (import.meta.env.MODE !== \"test\")"));
check("second production reset exits before clearing business data",
  productionReset.indexOf("if (this.state.production_golive_reset_2026_12_06 === true)") >= 0 &&
  productionReset.indexOf("if (this.state.production_golive_reset_2026_12_06 === true)") <
    productionReset.indexOf("this.wipeAllFinancialTransactionsToZero(false)"));
check("journal bulk clear is a harmless blocked compatibility method",
  journalClear.includes("return false;") &&
  !journalClear.includes("this.state.journalEntries = []"));
check("full system delete is disabled",
  deleteAll.includes("return false;") &&
  !deleteAll.includes("applyProductionGoLiveReset("));

const sync = read("src/shared/services/appSync.ts");
const goLiveCloud = section(sync, "export async function executeCloudGoLiveReset(", "/**\n * The historical pre-Dec-04 purge");
const preDecPurge = section(sync, "export async function executeCloudPreDec4Cleanup(", "/**\n * Performs an immediate full bidirectional synchronization");
check("cloud Go-Live compatibility endpoint cannot reset or delete production tables",
  !goLiveCloud.includes(".delete(") &&
  !goLiveCloud.includes("applyProductionGoLiveReset(") &&
  goLiveCloud.includes("executed: false"));
check("pre-Dec-04 background cleanup is retired and cannot issue DELETEs",
  !preDecPurge.includes(".delete(") &&
  !preDecPurge.includes("purgeOperationsBeforeDate(") &&
  preDecPurge.includes("cloudPurged: false"));

const systemUi = read("src/routes/admin/system-update.tsx");
const ledgerUi = read("src/routes/admin/ledger.tsx");
check("system update page has no full database wipe action",
  !systemUi.includes("showConfirmWipeSystem") &&
  !systemUi.includes("deleteAllSystemData()") &&
  !systemUi.includes("executeCloudGoLiveReset({ force: true })"));
check("ledger UI has no bulk journal-clear action",
  !ledgerUi.includes("handleClearAllJournals") &&
  !ledgerUi.includes("مسح القيود"));
check("database maintenance service and UI are read-only",
  !read("src/shared/services/databaseMaintenanceService.ts").includes(".delete(") &&
  !read("src/shared/services/databaseMaintenanceService.ts").includes("DELETE FROM") &&
  !read("src/components/admin/DatabaseStorageCleanupCard.tsx").includes("executeDatabaseMaintenanceCleanup") &&
  !read("src/components/admin/DatabaseStorageCleanupCard.tsx").includes("حذف البيانات القديمة"));
check("legacy database purge RPC is permanently read-only",
  !read("supabase/migrations/20261219114000_disable_all_database_purge_rpcs.sql").includes("DELETE FROM") &&
  read("supabase/migrations/20261219114000_disable_all_database_purge_rpcs.sql").includes("'cleanup_disabled', true"));
check("ERP state hard-delete guard is installed in migrations",
  read("supabase/migrations/20261219113500_protect_erp_store_state_from_deletion.sql").includes("BEFORE DELETE ON public.erp_store_state"));

for (const name of checks) console.log(`PASS: ${name}`);
for (const name of failures) console.error(`FAIL: ${name}`);
if (failures.length) {
  throw new Error(`${failures.length} data-retention invariant(s) failed.`);
}
console.log(`All ${checks.length} data-retention invariants passed.`);
