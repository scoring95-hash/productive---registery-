import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read=(p:string)=>readFileSync(new URL(`../${p}`,import.meta.url),'utf8');
test('error states are announced and linked to inputs',()=>{
 const lock=read('src/components/AppLockGate.tsx');
 assert.match(lock,/aria-invalid=\{Boolean\(error\)\}/);
 assert.match(lock,/aria-describedby=\{error \? 'pr-unlock-error'/);
 assert.match(lock,/id="pr-unlock-error" role="alert"/);
 const monthly=read('src/components/MonthlyFilesPanel.tsx');
 assert.match(monthly,/<p role="alert" className="rounded-xl bg-alert-soft/);
 assert.match(monthly,/role="status" aria-busy="true"[^>]*>Loading saved months/);
 const imp=read('src/components/AiPlanImportModal.tsx');
 assert.match(imp,/id="ai-import-error"/);
 assert.match(imp,/aria-label="Plan text to import"/);
 assert.match(imp,/aria-describedby=\{error \? 'ai-import-error'/);
});
