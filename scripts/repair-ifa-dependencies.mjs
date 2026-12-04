// Generate a reviewable, registry-resolved security patch. No audit exceptions or forced upgrades.
import {readFileSync,writeFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
const before=JSON.parse(readFileSync('package-lock.json','utf8'));
const pkg=JSON.parse(readFileSync('package.json','utf8'));
pkg.dependencies.ws='^8.23.0';
pkg.overrides={...pkg.overrides,dompurify:'3.5.1',tar:'8.1.0'};
writeFileSync('package.json',JSON.stringify(pkg,null,2)+'\n');
execFileSync('npm',['install','--package-lock-only','--ignore-scripts','--no-audit','--no-fund'],{stdio:'inherit'});
const after=JSON.parse(readFileSync('package-lock.json','utf8'));
// Emit exact changed public npm metadata for review and reproducible lock application.
for(const path of [...new Set([...Object.keys(before.packages),...Object.keys(after.packages)])].sort()){
 if(JSON.stringify(before.packages[path])!==JSON.stringify(after.packages[path])){
  console.log('IFA_LOCK_DELTA '+JSON.stringify([path,after.packages[path]??null]));
 }
}
console.log('IFA_PACKAGE_JSON '+JSON.stringify(pkg));
console.log('IFA_LOCK_HEADER '+JSON.stringify(Object.fromEntries(Object.entries(after).filter(([k])=>k!=='packages'))));
